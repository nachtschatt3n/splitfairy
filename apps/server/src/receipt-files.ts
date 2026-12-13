import {linkSync,statSync,unlinkSync} from 'node:fs';
import {mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {basename,join} from 'node:path';
import type {Trip} from '../../../packages/domain/src/model.js';
import {receiptPage} from './receipt.js';
import {ConflictError,type Store} from './store.js';

const staging=(root:string)=>join(root,'.receipt-work');
const sameFile=(a:string,b:string)=>{
 const left=statSync(a,{throwIfNoEntry:false}),right=statSync(b,{throwIfNoEntry:false});
 return !!left&&!!right&&left.dev===right.dev&&left.ino===right.ino;
};

// Stage and verify the bytes asynchronously. No other request in the single writer can
// run between linking the first page, committing SQLite and rolling back failed links.
export async function publishPages<T>(root:string,tripId:string,id:string,first:number,pages:Buffer[],commit:()=>T){
 await mkdir(join(root,'receipts',tripId),{recursive:true});
 await mkdir(staging(root),{recursive:true,mode:0o700});
 const dir=await mkdtemp(join(staging(root),tripId+'.'));
 const files=pages.map((bytes,i)=>{
  const dest=receiptPage(root,tripId,id,first+i);
  return {bytes,dest,temp:join(dir,basename(dest))};
 });
 let clean=true;
 try{
  for(const {bytes,temp} of files){
   if(!bytes.length)throw new Error('Empty receipt page');
   await writeFile(temp,bytes,{flag:'wx',mode:0o600,flush:true});
   if(!bytes.equals(await readFile(temp)))throw new Error('Page verification failed');
  }
  try{
   for(const {temp,dest} of files)linkSync(temp,dest);
   return commit();
  }catch(error){
   clean=false;
   for(const {temp,dest} of files)if(sameFile(temp,dest))unlinkSync(dest);
   clean=true;
   if((error as NodeJS.ErrnoException).code==='EEXIST')throw new ConflictError('Receipt pages already exist');
   throw error;
  }
 }finally{
  if(clean)await rm(dir,{recursive:true,force:true}).catch(()=>{/* startup recovery */});
 }
}

// Delete only the specific links this process installed. An interrupted write or a
// different upload with the same name must never cause a committed page to disappear.
export async function recoverPages(store:Store,root:string){
 const dirs=await readdir(staging(root),{withFileTypes:true}).catch(error=>{
  if(error.code==='ENOENT')return [];
  throw error;
 });
 for(const entry of dirs){
  if(!entry.isDirectory()||!/^[-\da-f]{36}\.[a-z0-9]{6}$/i.test(entry.name))continue;
  const dir=join(staging(root),entry.name),tripId=entry.name.slice(0,36);
  const row=store.db.prepare('SELECT data FROM trips WHERE id=?').get(tripId);
  let trip:Trip|undefined;
  if(row){
   try{trip=JSON.parse(String(row.data));}catch{continue;}
   if(trip?.id!==tripId||!Array.isArray(trip.receipts))continue;
  }
  for(const name of await readdir(dir)){
   const page=name.match(/^([-\da-f]{36})(?:\.p([2-8]))?\.jpg$/i);
   if(!page||trip?.receipts.some(r=>r.id===page[1]&&(r.pages??1)>=Number(page[2]??1)))continue;
   const dest=join(root,'receipts',tripId,name);
   if(sameFile(join(dir,name),dest))unlinkSync(dest);
  }
  await rm(dir,{recursive:true,force:true});
 }
 await retireSources(store,root);
}

export async function retireSources(store:Store,root:string,tripId?:string){
 const rows=store.db.prepare('SELECT * FROM receipt_sources WHERE pending=1 AND (? IS NULL OR trip_id=?)').all(tripId??null,tripId??null);
 for(const row of rows){
  const trip=String(row.trip_id),id=String(row.source_id),target=String(row.target_id);
  const count=JSON.parse(String(row.source)).pages??1;
  for(let i=0;i<count;i++){
   const path=receiptPage(root,trip,id,i+1);
   const bytes=await readFile(path).catch(error=>{if(error.code!=='ENOENT')throw error;});
   if(!bytes)continue;
   const copy=await readFile(receiptPage(root,trip,target,Number(row.first_page)+i));
   if(!bytes.equals(copy))throw new Error('Merged pages differ');
   await rm(path,{force:true});
  }
  store.db.prepare('UPDATE receipt_sources SET pending=0 WHERE trip_id=? AND source_id=?').run(trip,id);
 }
}
