import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../apps/server/src/app.js';
import { Store } from '../apps/server/src/store.js';
import { balances } from '../packages/domain/src/accounting.js';
import { createBackup } from '../scripts/backup.js';
import { restoreBackup } from '../scripts/restore.js';
import { ensureFlock, missing } from './support/tools.js';

// createBackup spawns `flock`, which Homebrew keeps keg-only. See tests/support/tools.ts.
const noFlock = missing(ensureFlock(), 'flock (util-linux)');

const organizer = {id:'owner',email:'owner@example.invalid',name:'Owner',admin:true};
const outsider = {id:'outsider',email:'outsider@example.invalid',name:'Outsider',admin:false};
const sql = 'splitfairy.sqlite';
let work: string;
let data: string;
let backups: string;
let restored: string;

beforeEach(async () => {
  work = await mkdtemp(join(tmpdir(), 'splitfairy-restore-'));
  data = join(work, 'data');
  backups = join(work, 'backups');
  restored = join(work, 'restored');
  await mkdir(data);
});
afterEach(async () => { await rm(work, { recursive: true, force: true }); });

describe('verified backup and restore', () => {
  it.skipIf(noFlock)('preserves WAL-backed ledger records and enforces authorization on restored files', async () => {
    const source = new DatabaseSync(join(data, sql));
    const store = new Store(source);
    store.addUser(organizer);
    store.addUser(outsider);
    const ownerToken = store.createAccessToken(organizer, 'restore test').token;
    const outsiderToken = store.createAccessToken(outsider, 'restore test').token;
    const trip = store.createTrip(organizer, 'Recovery exercise', '2026-01-01', '2026-01-02');
    const expense = { status:'posted', total:101, payers:[{familyId:'A',amount:101}],
      allocations:[{familyId:'A',personId:'a',amount:50},{familyId:'B',personId:'b',amount:51}] };
    const attachments = new Map([
      [`receipts/${trip.id}/receipt.jpg`, 'synthetic receipt'],
      [`receipts/${trip.id}/receipt.p2.jpg`, 'synthetic page two'],
      [`photos/${trip.id}/photo.jpg`, 'synthetic photo'],
      [`photos/${trip.id}/photo-thumb.jpg`, 'synthetic thumbnail'],
      [`files/${trip.id}/document`, 'synthetic document'],
    ]);
    const tripData = { ...trip, expenses:[expense], payments:[{from:'B',to:'A',amount:11}],
      receipts:[{id:'receipt',pages:2}], photos:[{id:'photo'}],
      files:[{id:'document',mime:'text/plain',name:'fixture.txt',size:18}] };
    try {
      source.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(tripData), trip.id);
      for (const [file, contents] of attachments) {
        const path = join(data, file);
        await mkdir(dirname(path), {recursive:true});
        await writeFile(path, contents);
      }
      const backup = await createBackup(data, backups);
      const manifest = JSON.parse(await readFile(join(backup, 'manifest.json'), 'utf8'));
      expect(manifest).toMatchObject({ format:2, files:expect.arrayContaining([
        {path:sql,bytes:expect.any(Number),sha256:expect.stringMatching(/^[a-f0-9]{64}$/)},
      ]) });
      expect(manifest.files).toHaveLength(6);
      await restoreBackup(backup, restored, data);
    } finally { source.close(); }

    const restoredDb = new DatabaseSync(join(restored, sql));
    const restoredStore = new Store(restoredDb);
    const app = await createApp({store:restoredStore, dataDir:restored, adminEmail:organizer.email,
      secret:'synthetic recovery verification secret', sendMail:async()=>{ throw new Error('Unexpected mail'); },
      startWorker:false});
    try {
      expect(restoredDb.prepare('PRAGMA integrity_check').get()).toEqual({integrity_check:'ok'});
      expect((await app.inject({url:'/readyz'})).statusCode).toBe(200);
      const recovered = restoredStore.getTrip(organizer, trip.id);
      expect(recovered).toEqual(tripData);
      expect(balances(['A','B'], recovered.expenses, recovered.payments)).toEqual({A:40,B:-40});
      expect(restoredStore.role(organizer, trip.id)).toBe('organizer');
      for (const [file, contents] of attachments) expect(await readFile(join(restored, file), 'utf8')).toBe(contents);
      const url = `/api/v1/trips/${trip.id}/files/document`;
      const allowed = await app.inject({url,headers:{authorization:`Bearer ${ownerToken}`}});
      expect(allowed.statusCode).toBe(200);
      expect(allowed.body).toBe('synthetic document');
      expect((await app.inject({url,headers:{authorization:`Bearer ${outsiderToken}`}})).statusCode).toBe(403);
    } finally { await app.close(); restoredDb.close(); }
  });

  it.skipIf(noFlock)('fails closed on missing source, symlinks, extra files and changed bytes', async () => {
    await expect(createBackup(data, backups)).rejects.toThrow();
    expect(await readdir(data)).toEqual([]);
    expect(await readdir(backups)).toEqual([]);
    new Store(new DatabaseSync(join(data, sql))).db.close();
    await symlink(join(data, sql), join(data, 'files'));
    await expect(createBackup(data, backups)).rejects.toThrow();
    expect(await readdir(backups)).toEqual([]);
    await rm(join(data, 'files'));
    const snapshot = await createBackup(data, backups);
    const extra = join(snapshot, 'extra');
    await writeFile(extra, 'unlisted');
    await expect(restoreBackup(snapshot, restored, data)).rejects.toThrow();
    await rm(extra);
    const db = join(snapshot, sql);
    const bytes = await readFile(db);
    bytes[0] ^= 1;
    await writeFile(db, bytes);
    await expect(restoreBackup(snapshot, restored, data)).rejects.toThrow(/integrity/i);
    const manifestFile = join(snapshot, 'manifest.json');
    const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
    manifest.files[0].sha256 = createHash('sha256').update(bytes).digest('hex');
    await writeFile(manifestFile, JSON.stringify(manifest));
    await expect(restoreBackup(snapshot, restored, data)).rejects.toThrow(/database|SQLite/i);
    expect(await readdir(work)).toEqual(['backups','data']);
  });

  it.skipIf(noFlock)('refuses legacy archives, existing targets and paths inside active data', async () => {
    new Store(new DatabaseSync(join(data, sql))).db.close();
    const snapshot = await createBackup(data, backups);
    await expect(restoreBackup(snapshot, data, data)).rejects.toThrow();
    await expect(restoreBackup(snapshot, join(data, 'child'), data)).rejects.toThrow();
    await mkdir(restored);
    await writeFile(join(restored, 'keep'), 'unchanged');
    await expect(restoreBackup(snapshot, restored, data)).rejects.toThrow();
    expect(await readFile(join(restored, 'keep'), 'utf8')).toBe('unchanged');
    await writeFile(join(snapshot, 'manifest.json'), '{"format":1}');
    await expect(restoreBackup(snapshot, join(work, 'legacy'), data)).rejects.toThrow(/legacy/i);
  });

  it.skipIf(noFlock)('keeps published snapshots when a new copy lacks a referenced attachment', async () => {
    const source = new DatabaseSync(join(data, sql));
    try {
      const store = new Store(source);
      store.addUser(organizer);
      const trip = store.createTrip(organizer, 'Backup checkpoint', '2026-01-01', '2026-01-02');
      const first = await createBackup(data, backups);
      const second = await createBackup(data, backups);
      expect(first).not.toBe(second);
      source.prepare('UPDATE trips SET data=? WHERE id=?')
        .run(JSON.stringify({...trip, photos:[{id:'missing'}]}), trip.id);
      await expect(createBackup(data, backups)).rejects.toThrow(/missing.*attachment/i);
      expect(await readdir(backups)).toHaveLength(2);
      await restoreBackup(first, restored, data);
    } finally { source.close(); }
  });
});
