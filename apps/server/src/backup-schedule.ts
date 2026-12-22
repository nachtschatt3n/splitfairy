import {spawn} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {readdir} from 'node:fs/promises';
import {join} from 'node:path';
import type {DatabaseSync} from 'node:sqlite';
const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'});
const hour=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',hour:'2-digit',hourCycle:'h23'});

// Berlin's 01:00 exists on both daylight saving transition days.
export function backupDue(now:Date,lastSuccess:string){
 const today=date.format(now);
 return Number(hour.format(now))>=1 && lastSuccess!==today ? today : null;
}

export function startBackup(args=['dist/server/scripts/backup.js'],timeout=30*60_000){
 const child=spawn(process.execPath,args,{stdio:'inherit',timeout,killSignal:'SIGKILL'});
 const done=new Promise<void>((resolve,reject)=>{
  child.once('error',reject);
  child.once('close',(code,signal)=>{
   if(code===0)resolve();
   else reject(new Error(`Backup terminated with ${signal??code}`));
  });
 });
 return {done,stop:()=>child.kill('SIGKILL')};
}

/** Short reason for a log line. Mail and file errors name addresses and trips in their messages, so those are left out. */
export function errorCode(error:unknown){
 const {message,code}=(error??{}) as {message?:unknown;code?:unknown};
 if(typeof message==='string'&&/^Backup terminated with \w+$/.test(message))return message;
 return typeof code==='string'&&/^[A-Z][A-Z0-9_]*$/.test(code)?code:'Other';
}

/** Start time of the newest published snapshot, from the names scripts/backup.ts gives them; dates ahead of the clock do not count. */
export async function lastBackup(root:string,now:number){
 const entries=await readdir(root,{withFileTypes:true}).catch(()=>[]);
 const times=entries.filter(entry=>entry.isDirectory()).map(({name})=>{
  const part=name.match(/^(\d{4}-\d{2}-\d{2})(?:T(\d{2})(\d{2})(\d{2}\.\d{3}Z)-[a-f0-9-]{36})?$/);
  return part?Date.parse(part[2]?`${part[1]}T${part[2]}:${part[3]}:${part[4]}`:part[1]):NaN;
 }).filter(time=>time<=now);
 return times.length?Math.max(...times):null;
}

// 24 hours between backups, plus the longer autumn day and the 30-minute job limit.
const OVERDUE=26*3_600_000,REPEAT=24*3_600_000;
type Watch={/** First check of this installation, the reference while no snapshot exists. */since:number;reportedAt?:number};

/** Reports an overdue backup when it crosses the limit and daily after that. The state file carries this across restarts. */
export function backupWatch(dataDir:string,root:string,log:{error(fields:object,message:string):void}){
 const file=join(dataDir,'.backup-watch.json');
 let state:Watch|undefined,unsaved=false;
 try{const saved=JSON.parse(readFileSync(file,'utf8'));if(typeof saved?.since==='number')state=saved;}catch{/* first start or damaged */}
 const save=(next:Watch)=>{
  state=next;
  try{writeFileSync(file,JSON.stringify(next));unsaved=false;}
  catch(error){if(!unsaved)log.error({event:'backup_state_failed',reason:errorCode(error)},'backup state not saved');unsaved=true;}
 };
 return async(now:number)=>{
  const last=await lastBackup(root,now);
  if(!state||state.since>now)save({...state,since:now});
  const {since,reportedAt}=state!,age=now-(last??since);
  if(age<=OVERDUE)return;
  if(reportedAt!==undefined&&Math.abs(now-reportedAt)<REPEAT)return;
  log.error({event:'backup_overdue',lastBackup:last===null?null:new Date(last).toISOString(),ageHours:Math.floor(age/3_600_000)},'last successful backup is too old');
  save({since,reportedAt:now});
 };
}

/** Counts receipts whose reading failed since the previous call. The worker records a failure only on the receipt itself. */
export function failedReceipts(db:DatabaseSync){
 const query=db.prepare(`SELECT trips.id||'/'||json_extract(r.value,'$.id')||'/'||json_extract(r.value,'$.version') key
  FROM trips,json_each(trips.data,'$.receipts') r WHERE json_extract(r.value,'$.status')='failed'`);
 const read=()=>new Set(query.all().map(row=>String(row.key)));
 let known=read();
 return ()=>{
  const current=read(),count=[...current].filter(key=>!known.has(key)).length;
  known=current;
  return count;
 };
}
