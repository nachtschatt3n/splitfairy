import { chmod, copyFile, mkdir, readFile, realpath, rm } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import {
  assertRegularFile, containsPath, inventory, manifestName, manifestSchema, missing, verifyDatabase,
} from './backup.js';

export async function restoreBackup(backupDir: string, targetDir: string, activeDataDir: string) {
  const source = await realpath(backupDir);
  const targetPath = resolve(targetDir);
  const parent = await realpath(dirname(targetPath));
  const destination = join(parent, basename(targetPath));
  const active = await realpath(activeDataDir).catch(error => {
    if (!missing(error)) throw error;
    return resolve(activeDataDir);
  });
  if (containsPath(active, destination) || containsPath(source, destination)) {
    throw new Error('Restore requires an isolated destination outside active data and backup directories');
  }

  const manifestPath = join(source, manifestName);
  await assertRegularFile(manifestPath);
  const manifest = manifestSchema.safeParse(JSON.parse(await readFile(manifestPath, 'utf8')));
  if (!manifest.success) throw new Error('Invalid integrity manifest or unsupported legacy backup');
  const { createdAt, files: recordedFiles } = manifest.data;
  const expected = new Map(recordedFiles.map(file => [file.path, file]));
  function verifyFiles(files: Awaited<ReturnType<typeof inventory>>) {
    if (expected.size !== recordedFiles.length || files.length !== expected.size || files.some(file => {
      const recorded = expected.get(file.path);
      return recorded?.bytes !== file.bytes || recorded.sha256 !== file.sha256;
    })) throw new Error('Backup file inventory or SHA-256 integrity verification failed');
  }

  const original = await inventory(source);
  verifyFiles(original);
  await mkdir(destination, { mode: 0o700 });
  try {
    for (const file of original) {
      const target = join(destination, file.path);
      await mkdir(dirname(target), { recursive: true, mode: 0o700 });
      await copyFile(join(source, file.path), target);
      await chmod(target, 0o600);
    }
    const files = await inventory(destination);
    verifyFiles(files);
    verifyDatabase(destination, files);
  } catch (error) {
    await rm(destination, { recursive: true, force: true });
    throw error;
  }
  return { createdAt, verifiedFiles: original.length };
}

if (import.meta.main) {
  const [backup, target, ...rest] = process.argv.slice(2);
  if (!backup || !target || rest.length) {
    console.error('Usage: restore <backup-directory> <new-isolated-data-directory>');
    process.exitCode = 1;
  } else {
    try {
      const result = await restoreBackup(backup, target, process.env.DATA_DIR ?? 'data');
      console.log(`Restore verified: ${result.verifiedFiles} files from ${result.createdAt}`);
    } catch (error) {
      console.error(error instanceof Error ? error.message : 'Restore failed');
      process.exitCode = 1;
    }
  }
}
