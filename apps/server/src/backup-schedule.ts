import {spawn} from 'node:child_process';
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
