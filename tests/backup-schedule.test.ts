import {it,expect} from 'vitest';
import {backupDue} from '../apps/server/src/backup-schedule.js';
it('catches up missed backups and skips successful Berlin dates across clock changes',()=>{
 expect(backupDue(new Date('2026-03-28T23:59Z'),'')).toBeNull();
 expect(backupDue(new Date('2026-03-29T00:00Z'),'')).toBe('2026-03-29');
 expect(backupDue(new Date('2026-10-25T15:00Z'),'2026-10-24')).toBe('2026-10-25');
 expect(backupDue(new Date('2026-10-25T02:00Z'),'2026-10-25')).toBeNull();
});

import {startBackup} from '../apps/server/src/backup-schedule.js';
it('F08 reaps a stuck child, reports failure and permits a later backup',async()=>{
 const hung=startBackup(['-e','setInterval(()=>{},1000)'],80);
 await expect(hung.done).rejects.toThrow(/SIGKILL/);
 await expect(startBackup(['-e','process.exit(3)']).done).rejects.toThrow(/3/);
 await expect(startBackup(['-e','process.exit(0)']).done).resolves.toBeUndefined();
});
it('F08 waits for the running child to close on shutdown',async()=>{
 const job=startBackup(['-e','setInterval(()=>{},1000)']);
 job.stop();
 await expect(job.done).rejects.toThrow(/SIGKILL/);
});
