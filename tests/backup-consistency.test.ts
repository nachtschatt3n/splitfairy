import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createBackup, databaseName, manifestName } from '../scripts/backup.js';
import { ensureFlock, missing } from './support/tools.js';

// createBackup takes an advisory lock by spawning `flock`, which Homebrew keeps keg-only and off the
// default PATH. Without it every test here fails as `spawnSync flock ENOENT` — a tooling gap wearing
// the costume of a backup defect. See tests/support/tools.ts.
const noFlock = missing(ensureFlock(), 'flock (util-linux)');

const hooks = vi.hoisted(() => ({
  copied: async () => {},
  refuseRemoval: '',
}));
vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...fs,
    async cp(...args: Parameters<typeof fs.cp>) {
      await fs.cp(...args);
      await hooks.copied();
    },
    async rm(...args: Parameters<typeof fs.rm>) {
      if (args[0] === hooks.refuseRemoval) throw new Error('injected retention failure');
      await fs.rm(...args);
    },
  };
});

let work: string, data: string, root: string, file: string;
let db: DatabaseSync;
beforeEach(async () => {
  // createBackup canonicalises both of its directories with realpath, so paths it reports back (and
  // the paths the fs mocks below match on) are canonical. On macOS tmpdir() is /var/..., a symlink to
  // /private/var/..., so a raw mkdtemp path never equals the one the product uses and every
  // path-identity assertion silently misses. On Linux tmpdir() is /tmp and the two happen to agree.
  work = await realpath(await mkdtemp(join(tmpdir(), 'sf-checkpoint-')));
  data = join(work, 'data');
  root = join(work, 'backups');
  file = join(data, 'files/trip/item');
  await mkdir(join(data, 'files/trip'), {recursive:true});
  await mkdir(root);
  await writeFile(file, 'abcd');
  db = new DatabaseSync(join(data, databaseName));
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE trips(id TEXT PRIMARY KEY, data TEXT)');
  db.prepare('INSERT INTO trips VALUES(?,?)').run('trip',JSON.stringify({id:'trip',files:[{id:'item',size:4}]}));
});
afterEach(async () => {
  hooks.copied = async () => {};
  hooks.refuseRemoval = '';
  vi.restoreAllMocks();
  db.close();
  await rm(work,{recursive:true,force:true});
});

it.skipIf(noFlock)('refuses changed same-size attachment bytes and allows a clean retry',async () => {
  hooks.copied = async () => writeFile(file,'efgh');
  await expect(createBackup(data,root)).rejects.toThrow(/changed/i);
  expect(await readdir(root)).toEqual([]);
  hooks.copied = async () => {};
  const snapshot = await createBackup(data,root);
  expect(await readFile(join(snapshot,'files/trip/item'),'utf8')).toBe('efgh');
});

it.skipIf(noFlock)('refuses an active migration and detects a commit during the attachment copy',async () => {
  db.exec('BEGIN IMMEDIATE');
  try { await expect(createBackup(data,root)).rejects.toThrow(/locked|busy/i); }
  finally { db.exec('ROLLBACK'); }
  hooks.copied = async () => db.exec('CREATE TABLE migration_marker(id INTEGER)');
  await expect(createBackup(data,root)).rejects.toThrow(/changed/i);
  expect(await readdir(root)).toEqual([]);
});

it.skipIf(noFlock)('excludes overlapping backups and only clears abandoned staging directories in its namespace',async () => {
  const abandoned = '.incomplete-splitfairy-3b106eae-3033-4f2c-9e45-3fd48b054cad';
  const link = '.incomplete-splitfairy-3b106eae-3033-4f2c-9e45-3fd48b054cae';
  await mkdir(join(root,abandoned));
  await mkdir(join(root,'.incomplete-unrelated'));
  await symlink(data,join(root,link));
  hooks.copied = async () => {
    hooks.copied = async () => {};
    await expect(createBackup(data,root)).rejects.toThrow(/busy/i);
    await expect(createBackup(data,join(work,'other'))).rejects.toThrow(/busy/i);
  };
  await createBackup(data,root);
  const names = await readdir(root);
  expect(names).not.toContain(abandoned);
  expect(names).toContain('.incomplete-unrelated');
  expect(names).toContain(link);
  expect(await readFile(file,'utf8')).toBe('abcd');
});

it.skipIf(noFlock)('reports a retention error separately after successful publication',async () => {
  for(let day=1;day<=7;day++) await mkdir(join(root,'2000-01-0'+day));
  hooks.refuseRemoval = join(root,'2000-01-01');
  const log = vi.spyOn(console,'warn').mockImplementation(()=>{});
  const snapshot = await createBackup(data,root);
  expect(JSON.parse(await readFile(join(snapshot,manifestName),'utf8')).format).toBe(2);
  expect(log).toHaveBeenCalledWith(expect.stringMatching(/retention/i));
});

it.skipIf(noFlock)('preserves the newly published snapshot if the clock moves backwards',async () => {
  for (let day=1;day<=7;day++) await mkdir(join(root,'2999-01-0'+day));
  const warning = vi.spyOn(console,'warn').mockImplementation(()=>{});
  const snapshot = await createBackup(data,root);
  expect(await readFile(join(snapshot,'files/trip/item'),'utf8')).toBe('abcd');
  expect(warning).toHaveBeenCalledWith(expect.stringMatching(/retention/i));
});

it.skipIf(noFlock)('publishes a standalone rollback-journal database', async () => {
  db.exec('PRAGMA journal_mode=DELETE');
  const snapshot = await createBackup(data,root);
  const copy = new DatabaseSync(join(snapshot,databaseName),{readOnly:true});
  try { expect(copy.prepare('SELECT id FROM trips').get()).toEqual({id:'trip'}); }
  finally { copy.close(); }
});

it.skipIf(noFlock)('fails the whole backup and leaves nothing behind when the database cannot be read',async () => {
  const earlier = await createBackup(data,root);
  db.exec('CREATE TABLE filler(value TEXT); PRAGMA wal_checkpoint(TRUNCATE)');
  const insert = db.prepare('INSERT INTO filler VALUES(?)');
  for (let i=0;i<200;i++) insert.run('x'.repeat(1000));
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  db.close();
  const path = join(data,databaseName);
  const bytes = await readFile(path);
  bytes.fill(0xff,40*4096,41*4096);
  await writeFile(path,bytes);
  try {
    const run = spawnSync(process.execPath,[resolve('node_modules/tsx/dist/cli.mjs'),'scripts/backup.ts'],
      {encoding:'utf8',env:{...process.env,DATA_DIR:data,BACKUP_DIR:root}});
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('malformed');
    expect(run.stdout).not.toContain('Backup complete');
    expect([join(root,(await readdir(root))[0]),(await readdir(root)).length]).toEqual([earlier,1]);
  } finally { db = new DatabaseSync(':memory:'); }
});
