import {lstat,readdir,stat,statfs} from 'node:fs/promises';
import {join} from 'node:path';

/** Kept free beyond the next backup, so that SQLite can go on writing: plans, expenses and balances need little. */
const RESERVE=200_000_000;
/** How long a measurement of the stored data counts. A refusal never rests on an old one. */
const FRESH_MS=60_000;
const ATTACHMENTS=['receipts','photos','files'],DATABASE=['splitfairy.sqlite','splitfairy.sqlite-wal'];
/** Bytes of a file, or of all files in a folder. What is gone by the time it is looked at counts nothing. */
async function bytes(path:string):Promise<number>{
 const item=await lstat(path).catch(()=>null);
 if(!item?.isDirectory())return item?.size??0;
 let sum=0;for(const name of await readdir(path).catch(()=>[] as string[]))sum+=await bytes(join(path,name));
 return sum;
}
const total=async(paths:string[])=>{let sum=0;for(const path of paths)sum+=await bytes(path);return sum;};
const freeOn=async(path:string)=>{const disk=await statfs(path);return disk.bavail*disk.bsize;};

/**
 * Whether an upload still leaves room for the next backup, which holds a second copy of everything, and for the
 * reserve. A backup folder on another volume needs no room on this one.
 */
export function storageRoom(dataDir:string,backupDir:string,free:(path:string)=>Promise<number>=freeOn){
 let stored=0,measured=0;
 return async(size:number)=>{
  const folder=await stat(dataDir).catch(error=>{if(error.code!=='ENOENT')throw error;});
  // The first upload makes the folder. The server itself does so at its start.
  if(!folder)return true;
  const {dev}=folder,shared=await stat(backupDir).then(backups=>backups.dev===dev,()=>true);
  const enough=(available:number)=>available-size>=RESERVE+(shared?stored+size:0);
  let available=await free(dataDir);
  if(!shared)return enough(available);
  if(Date.now()-measured<FRESH_MS&&enough(available)){stored+=size;return true;}
  stored=await total([...ATTACHMENTS,...DATABASE].map(name=>join(dataDir,name)));measured=Date.now();
  if(!enough(available)){
   // A backup being written now has part of the next one's room already.
   const stages=(await readdir(backupDir).catch(()=>[] as string[])).filter(name=>name.startsWith('.incomplete-splitfairy-'));
   available+=await total(stages.map(name=>join(backupDir,name)));
  }
  if(!enough(available))return false;
  stored+=size;return true;
 };
}
