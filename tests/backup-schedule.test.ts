import {it,expect} from 'vitest';
import {backupDue} from '../apps/server/src/backup-schedule.js';
it('catches up missed backups and skips successful Berlin dates across clock changes',()=>{
 expect(backupDue(new Date('2026-03-28T23:59Z'),'')).toBeNull();
 expect(backupDue(new Date('2026-03-29T00:00Z'),'')).toBe('2026-03-29');
 expect(backupDue(new Date('2026-10-25T15:00Z'),'2026-10-24')).toBe('2026-10-25');
 expect(backupDue(new Date('2026-10-25T02:00Z'),'2026-10-25')).toBeNull();
});
