import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { chmod, cp, lstat, mkdir, open, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import type { Trip } from '../packages/domain/src/model.js';

export const databaseName = 'splitfairy.sqlite';
export const manifestName = 'manifest.json';
export const attachmentFolders = ['receipts', 'photos', 'files'];

const fileSchema = z.strictObject({
  path: z.string().min(1),
  bytes: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});

export const manifestSchema = z.strictObject({
  format: z.literal(2),
  createdAt: z.iso.datetime(),
  files: z.array(fileSchema).min(1),
});
type BackupFile = z.infer<typeof fileSchema>;

export function containsPath(root: string, candidate: string) {
  const part = relative(root, candidate);
  return part === '' || (part !== '..' && !part.startsWith(`..${sep}`) && !isAbsolute(part));
}

export function missing(error: unknown) {
  return (error as NodeJS.ErrnoException).code === 'ENOENT';
}

export async function assertRegularFile(path: string) {
  const stat = await lstat(path);
  if (!stat.isFile()) throw new Error('Expected a regular backup file');
  return stat;
}

async function hashFile(directory: string, file: string): Promise<BackupFile> {
  const path = join(directory, file);
  await assertRegularFile(path);
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
    bytes += chunk.length;
  }
  return { path: file, bytes, sha256: hash.digest('hex') };
}

export async function inventory(directory: string): Promise<BackupFile[]> {
  const files = [await hashFile(directory, databaseName)];
  async function visit(folder: string, root: boolean) {
    for (const entry of await readdir(join(directory, folder), { withFileTypes: true })) {
      if (root && [manifestName, databaseName].includes(entry.name)) continue;
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      if (root && (!attachmentFolders.includes(entry.name) || !entry.isDirectory())) {
        throw new Error('Unexpected contents in backup directory');
      }
      if (entry.isDirectory()) await visit(path, false);
      else if (entry.isFile()) files.push(await hashFile(directory, path));
      else throw new Error('Backup contains a link or unsupported file type');
    }
  }
  await visit('', true);
  return files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

export function verifyDatabase(directory: string, files: BackupFile[]) {
  const present = new Map(files.map(file => [file.path, file.bytes]));
  const db = new DatabaseSync(join(directory, databaseName), { readOnly: true });
  function checkAttachment(path: string, size?: number) {
    const actual = present.get(path);
    if (actual === undefined || (size !== undefined && actual !== size)) {
      throw new Error('SQLite references a missing or incomplete attachment');
    }
  }
  try {
    const integrity = db.prepare('PRAGMA integrity_check').all();
    if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok') {
      throw new Error('SQLite integrity check failed');
    }
    for (const row of db.prepare('SELECT id,data FROM trips').iterate()) {
      const trip = JSON.parse(String(row.data)) as Trip;
      if (trip.id !== row.id) throw new Error('SQLite contains an invalid trip record');
      for (const receipt of trip.receipts ?? []) {
        const pages = receipt.pages ?? 1;
        if (!Number.isSafeInteger(pages) || pages < 1 || pages > files.length) {
          throw new Error('SQLite references a missing or incomplete receipt');
        }
        checkAttachment(`receipts/${trip.id}/${receipt.id}.jpg`);
        for (let page = 2; page <= pages; page++) {
          checkAttachment(`receipts/${trip.id}/${receipt.id}.p${page}.jpg`);
        }
      }
      for (const photo of trip.photos ?? []) {
        checkAttachment(`photos/${trip.id}/${photo.id}.jpg`);
        checkAttachment(`photos/${trip.id}/${photo.id}-thumb.jpg`);
      }
      for (const file of trip.files ?? []) checkAttachment(`files/${trip.id}/${file.id}`, file.size);
    }
  } finally { db.close(); }
}

async function prune(backupRoot: string, createdAt: string) {
  const entries = (await readdir(backupRoot, { withFileTypes: true }))
    .filter(entry => entry.isDirectory() && /^\d{4}-\d{2}-\d{2}(?:T\d{6}\.\d{3}Z-[a-f0-9-]{36})?$/.test(entry.name))
    .map(entry => entry.name).sort().reverse();
  const dates = [...new Set(entries.map(name => name.slice(0, 10)))];
  if (dates.some(date => date > createdAt.slice(0,10))) {
    throw new Error('Backup dates ahead of the current clock');
  }
  const expired = new Set(dates.slice(7));
  for (const name of entries) {
    if (expired.has(name.slice(0, 10))) await rm(join(backupRoot, name), { recursive: true, force: true });
  }
}

// Hold an advisory directory lock on each open descriptor until close. A
// killed child leaves no stale lock, even if it leaves a staging directory.
async function lockDirectory(directory: string) {
  const handle = await open(directory,'r');
  try {
    const result = spawnSync('flock',['-n','3'],{stdio:['ignore','ignore','ignore',handle.fd]});
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error('Backup directory busy or locking unavailable');
    return handle;
  } catch (error) {
    await handle.close();
    throw error;
  }
}

const abandonedStage = /^\.incomplete-splitfairy-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
async function clearAbandonedStages(root: string) {
  for (const entry of await readdir(root,{withFileTypes:true})) {
    if (entry.isDirectory() && abandonedStage.test(entry.name)) {
      await rm(join(root,entry.name),{recursive:true,force:true});
    }
  }
}

// Capture the source inode and change time on both sides of the SQLite
// snapshot. Content hashes also bind the staged bytes to the first pass.
async function attachments(source: string) {
  const versions: string[] = [];
  const files: BackupFile[] = [];
  async function visit(path: string, optional=false) {
    const fullPath = join(source,path);
    const stat = await lstat(fullPath,{bigint:true}).catch(error => {
      if (!optional || !missing(error)) throw error;
    });
    if (!stat) return;
    versions.push(JSON.stringify([path, ...[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].map(String)]));
    if (stat.isDirectory()) {
      for (const name of (await readdir(fullPath)).sort()) await visit(path+'/'+name);
    } else if (!optional && stat.isFile()) {
      files.push(await hashFile(source,path));
    } else throw new Error('Unsupported attachment entry');
  }
  for (const folder of attachmentFolders) await visit(folder,true);
  files.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  return {versions:JSON.stringify(versions),files:JSON.stringify(files)};
}

async function prepareSnapshot(source: string, stage: string) {
  const sourcePath = join(source,databaseName);
  const original = await assertRegularFile(sourcePath);
  const guard = new DatabaseSync(sourcePath);
  const copiedDb = join(stage,databaseName);
  try {
    // Refuse an in-progress migration, and detect intervening commits without
    // holding the writer slot while copying or hashing potentially large files.
    const version = () => guard.prepare('PRAGMA data_version').get()!.data_version;
    guard.exec('BEGIN IMMEDIATE');
    const initial = version();
    guard.exec('ROLLBACK');
    const before = await attachments(source);
    guard.exec('BEGIN IMMEDIATE');
    const reader = new DatabaseSync(sourcePath,{readOnly:true});
    // Write the rows into a new file instead of copying pages: free space, and with it anything
    // deleted, stays behind. Unlike VACUUM on a copy this needs no temporary files, keeps row IDs
    // and leaves a self-contained file without WAL sidecars.
    try { reader.prepare('VACUUM INTO ?').run(copiedDb); }
    finally { reader.close(); }
    guard.exec('ROLLBACK');
    await chmod(copiedDb, 0o600);

    for (const folder of attachmentFolders) {
      const path = join(source, folder);
      const stat = await lstat(path).catch(error => {
        if (!missing(error)) throw error;
      });
      if (!stat) continue;
      if (!stat.isDirectory()) throw new Error('Expected a regular attachment directory');
      await cp(path, join(stage, folder), { recursive: true, filter: async entry => {
        const item = await lstat(entry);
        if (!item.isFile() && !item.isDirectory()) throw new Error('Unsupported attachment entry');
        return true;
      } });
    }
    const files = await inventory(stage);
    const after = await attachments(source);
    const current = await assertRegularFile(sourcePath);
    guard.exec('BEGIN IMMEDIATE');
    const final = version();
    guard.exec('ROLLBACK');
    if (final !== initial || original.dev !== current.dev || original.ino !== current.ino ||
        before.versions !== after.versions || before.files !== after.files ||
        before.files !== JSON.stringify(files.filter(file=>file.path!==databaseName))) {
      throw new Error('Database or attachment changed during backup');
    }
    return files;
  } finally { guard.close(); }
}

export async function createBackup(dataDir: string, backupRoot: string) {
  await mkdir(backupRoot, { recursive: true, mode: 0o700 });
  const source = await realpath(dataDir);
  const root = await realpath(backupRoot);
  if (containsPath(root,source) || attachmentFolders.some(folder => containsPath(join(source, folder), root))) {
    throw new Error('Use a dedicated backup root outside attachment directories');
  }
  const sourceLock = await lockDirectory(source);
  try {
    const rootLock = await lockDirectory(root);
    try {
      await clearAbandonedStages(root);
      return await publishSnapshot(source,root);
    } finally { await rootLock.close(); }
  } finally { await sourceLock.close(); }
}

async function publishSnapshot(source: string, root: string) {
  const createdAt = new Date().toISOString();
  const destination = join(root, `${createdAt.replaceAll(':', '')}-${randomUUID()}`);
  const stage = join(root,'.incomplete-splitfairy-'+randomUUID());
  await mkdir(stage,{mode:0o700});
  try {
    const files = await prepareSnapshot(source,stage);
    verifyDatabase(stage, files);
    await writeFile(join(stage, manifestName), JSON.stringify({format:2, createdAt, files}, null, 2) + '\n',
      { flag:'wx', mode:0o600 });
    await rename(stage, destination);
  } catch (error) {
    await rm(stage, { recursive: true, force: true });
    throw error;
  }

  try { await prune(root,createdAt); }
  catch { console.warn('Backup published, but retention failed. Check backup storage and clock.'); }
  return destination;
}

if (import.meta.main) {
  const data = resolve(process.env.DATA_DIR ?? 'data');
  const root = resolve(process.env.BACKUP_DIR ?? join(data, 'backups'));
  console.log(`Backup complete: ${await createBackup(data, root)}`);
}
