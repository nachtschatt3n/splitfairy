import type {DatabaseSync} from 'node:sqlite';

// A UTC day number and four counters are the only analytics data persisted.
export function pruneUsage(db:DatabaseSync){
 const day=Math.floor(Date.now()/86_400_000);
 db.prepare('DELETE FROM daily_usage WHERE day < ? OR day > ?').run(day-29,day);
 return day;
}

export function recordUsage(db:DatabaseSync,event:'trip'|'invitation'|'expense'|'receipt'){
 // Run after the application write. A counter failure must never prompt a retry of a committed action.
 try{
  const day=pruneUsage(db);
  db.prepare(`INSERT INTO daily_usage(day,trips,invitations,expenses,receipts) VALUES(?,?,?,?,?)
   ON CONFLICT(day) DO UPDATE SET trips=trips+excluded.trips,invitations=invitations+excluded.invitations,
    expenses=expenses+excluded.expenses,receipts=receipts+excluded.receipts`)
   .run(day,Number(event==='trip'),Number(event==='invitation'),Number(event==='expense'),Number(event==='receipt'));
 }catch{ /* Usage figures are best effort. */ }
}

export function usageTotals(db:DatabaseSync){
 const day=Math.floor(Date.now()/86_400_000);
 return db.prepare(`SELECT COALESCE(SUM(trips),0) trips,COALESCE(SUM(invitations),0) invitations,
  COALESCE(SUM(expenses),0) expenses,COALESCE(SUM(receipts),0) receipts FROM daily_usage WHERE day BETWEEN ? AND ?`).get(day-29,day);
}
