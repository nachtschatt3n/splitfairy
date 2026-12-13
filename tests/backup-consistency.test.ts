import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createBackup, databaseName, manifestName } from '../scripts/backup.js';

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
  work = await mkdtemp(join(tmpdir(), 'sf-checkpoint-'));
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

it('refuses changed same-size attachment bytes and allows a clean retry',async () => {
  hooks.copied = async () => writeFile(file,'efgh');
  await expect(createBackup(data,root)).rejects.toThrow(/changed/i);
  expect(await readdir(root)).toEqual([]);
  hooks.copied = async () => {};
  const snapshot = await createBackup(data,root);
  expect(await readFile(join(snapshot,'files/trip/item'),'utf8')).toBe('efgh');
});

it('refuses an active migration and detects a commit during the attachment copy',async () => {
  db.exec('BEGIN IMMEDIATE');
  try { await expect(createBackup(data,root)).rejects.toThrow(/locked|busy/i); }
  finally { db.exec('ROLLBACK'); }
  hooks.copied = async () => db.exec('CREATE TABLE migration_marker(id INTEGER)');
  await expect(createBackup(data,root)).rejects.toThrow(/changed/i);
  expect(await readdir(root)).toEqual([]);
});

it('excludes overlapping backups and only clears abandoned staging directories in its namespace',async () => {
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

it('reports a retention error separately after successful publication',async () => {
  for(let day=1;day<=7;day++) await mkdir(join(root,'2000-01-0'+day));
  hooks.refuseRemoval = join(root,'2000-01-01');
  const log = vi.spyOn(console,'warn').mockImplementation(()=>{});
  const snapshot = await createBackup(data,root);
  expect(JSON.parse(await readFile(join(snapshot,manifestName),'utf8')).format).toBe(2);
  expect(log).toHaveBeenCalledWith(expect.stringMatching(/retention/i));
});

it('preserves the newly published snapshot if the clock moves backwards',async () => {
  for (let day=1;day<=7;day++) await mkdir(join(root,'2999-01-0'+day));
  const warning = vi.spyOn(console,'warn').mockImplementation(()=>{});
  const snapshot = await createBackup(data,root);
  expect(await readFile(join(snapshot,'files/trip/item'),'utf8')).toBe('abcd');
  expect(warning).toHaveBeenCalledWith(expect.stringMatching(/retention/i));
});

it('publishes a standalone rollback-journal database', async () => {
  db.exec('PRAGMA journal_mode=DELETE');
  const snapshot = await createBackup(data,root);
  const copy = new DatabaseSync(join(snapshot,databaseName),{readOnly:true});
  try { expect(copy.prepare('SELECT id FROM trips').get()).toEqual({id:'trip'}); }
  finally { copy.close(); }
});
