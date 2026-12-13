import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { chmod, cp, lstat, mkdir, mkdtemp, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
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

async function prune(backupRoot: string) {
  const entries = (await readdir(backupRoot, { withFileTypes: true }))
    .filter(entry => entry.isDirectory() && /^\d{4}-\d{2}-\d{2}(?:T\d{6}\.\d{3}Z-[a-f0-9-]{36})?$/.test(entry.name))
    .map(entry => entry.name).sort().reverse();
  const dates = [...new Set(entries.map(name => name.slice(0, 10)))];
  const expired = new Set(dates.slice(7));
  for (const name of entries) {
    if (expired.has(name.slice(0, 10))) await rm(join(backupRoot, name), { recursive: true, force: true });
  }
}

export async function createBackup(dataDir: string, backupRoot: string) {
  await mkdir(backupRoot, { recursive: true, mode: 0o700 });
  const source = await realpath(dataDir);
  const root = await realpath(backupRoot);
  if (attachmentFolders.some(folder => containsPath(join(source, folder), root))) {
    throw new Error('Backup root must be outside attachment directories');
  }
  const createdAt = new Date().toISOString();
  const destination = join(root, `${createdAt.replaceAll(':', '')}-${randomUUID()}`);
  const stage = await mkdtemp(join(root, '.incomplete-'));
  try {
    const sourcePath = join(source, databaseName);
    await assertRegularFile(sourcePath);
    const db = new DatabaseSync(sourcePath, { readOnly: true });
    const copiedDb = join(stage, databaseName);
    try { await backup(db, copiedDb); }
    finally { db.close(); }

    // Make the verified copy self-contained without WAL sidecar files.
    const copy = new DatabaseSync(copiedDb);
    try { copy.exec('PRAGMA journal_mode=DELETE'); }
    finally { copy.close(); }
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
    verifyDatabase(stage, files);
    await writeFile(join(stage, manifestName), JSON.stringify({format:2, createdAt, files}, null, 2) + '\n',
      { flag:'wx', mode:0o600 });
    await rename(stage, destination);
  } finally { await rm(stage, { recursive: true, force: true }); }

  await prune(root);
  return destination;
}

if (import.meta.main) {
  const data = resolve(process.env.DATA_DIR ?? 'data');
  const root = resolve(process.env.BACKUP_DIR ?? join(data, 'backups'));
  console.log(`Backup complete: ${await createBackup(data, root)}`);
}
