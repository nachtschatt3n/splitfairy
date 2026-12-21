import Dexie,{type Table} from 'dexie';
import type {Command,TripView} from '../../../packages/domain/src/model.js';
import {api,ApiError,bindAccount} from './api.js';
import {overlay} from './overlay.js';
import type {ReceiptDraft} from './receipt-draft.js';
import type {SplitState} from './split.js';

export type ReceiptReviewState={draft:ReceiptDraft;splits:Record<string,SplitState>};
type ReceiptDraftKey=[tripId:string,receiptId:string,version:number];
type ReceiptDraftRecord={tripId:string;receiptId:string;version:number;state:ReceiptReviewState};
/** conflict: someone changed the item first, or this change builds on a refused one. It needs a comparison. rejected: the server refused the change (e.g. it depends on a change that was itself refused). */
export type Pending={id:string;tripId:string;command:Command;state:'pending'|'conflict'|'rejected';error?:string;seq?:number};
class OfflineDb extends Dexie{
 snapshots!:Table<{id:string;view:TripView},string>;
 outbox!:Table<Pending,string>;
 photos!:Table<{id:string;tripId:string;file:File;more?:File[];error?:string},string>;
 receiptDrafts!:Table<ReceiptDraftRecord,ReceiptDraftKey>;
 constructor(readonly owner:string){super('splitfairy-user-'+owner);this.version(1).stores({snapshots:'id',outbox:'id,tripId,state'});this.version(2).stores({snapshots:'id',outbox:'id,tripId,state',photos:'id,tripId'});this.version(3).stores({snapshots:'id',outbox:'id,tripId,state,seq',photos:'id,tripId'});this.version(4).stores({receiptDrafts:'[tripId+receiptId+version],tripId'});}
}
// The legacy unowned database is deliberately never opened or replayed.
export let localDb:OfflineDb;
export const trustedKey='splitfairy-personal-device';
export const lastTripKey=()=> 'splitfairy-last-trip:'+localDb.owner;
export const trusted=()=>!!localDb?.owner && localStorage.getItem(trustedKey)===localDb.owner;
export function openAccount(owner:string){
 if(localDb?.owner!==owner){
  localDb?.close();
  localDb=new OfflineDb(owner);
  running.clear();
  rejectedPhotos=0;
 }
 bindAccount(owner);
}
export function preferenceKey(kind:'pack'|'shop',tripId:string,owner=localDb.owner){
 return 'splitfairy-pref:'+encodeURIComponent(owner)+':'+kind+':'+tripId;
}
function clearPreferences(owner:string){
 const prefix='splitfairy-pref:'+encodeURIComponent(owner)+':';
 for(const key of Object.keys(localStorage))if(key.startsWith(prefix))localStorage.removeItem(key);
}
export async function forgetTrip(id:string){
 localStorage.removeItem(preferenceKey('pack',id));
 localStorage.removeItem(preferenceKey('shop',id));
 if(localStorage.getItem(lastTripKey())===id)localStorage.removeItem(lastTripKey());
 const db=localDb;
 await db.transaction('rw',db.snapshots,db.outbox,db.photos,db.receiptDrafts,async()=>{
  await db.snapshots.delete(id);
  await db.outbox.where('tripId').equals(id).delete();
  await db.photos.where('tripId').equals(id).delete();
  await db.receiptDrafts.where('tripId').equals(id).delete();
 });
}

export class SessionExpired extends Error{constructor(){super('Please sign in again to sync your changes.');}}
let lastSeq=0,rejectedPhotos=0;
/** Photos parked because the server refused them since the last call; lets the UI tell the user once. */
export function takeRejectedPhotos(){const n=rejectedPhotos;rejectedPhotos=0;return n;}
/** Everything still only on this device, across all trips. */
export async function unsyncedCount(includeReceiptDrafts=false){const db=localDb;if(!db?.owner)return 0;return (await db.outbox.count())+(await db.photos.count())+(includeReceiptDrafts?await db.receiptDrafts.count():0);}
/** Shrinks camera photos before storing or sending them: receipts stay legible at 2000px. */
export async function shrinkPhoto(file:File):Promise<File>{
 try{
  const bitmap=await createImageBitmap(file);const scale=Math.min(1,2000/Math.max(bitmap.width,bitmap.height));
  const canvas=new OffscreenCanvas(Math.round(bitmap.width*scale),Math.round(bitmap.height*scale));
  canvas.getContext('2d')!.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
  const blob=await canvas.convertToBlob({type:'image/jpeg',quality:.85});
  return new File([blob],file.name.replace(/\.\w+$/,'')+'.jpg',{type:'image/jpeg'});
 }catch{return file;}
}
/** Monotonic ordering key so offline edits replay in the order they were made (IDs are random UUIDs). */
export function nextSeq(now=Date.now()){lastSeq=Math.max(now*1000,lastSeq+1);return lastSeq;}
export function replayOrder<T extends {seq?:number}>(entries:T[]):T[]{return [...entries].sort((a,b)=>(a.seq??0)-(b.seq??0));}
/** Decide what a failed replay means for the queue: keep for later, park for review, or stop because the session ended. */
export function classifyFailure(error:unknown):'retry-later'|'conflict'|'rejected'|'signed-out'{
 if(!(error instanceof ApiError))return 'retry-later';
 if(error.status===401)return 'signed-out';
 if(error.status===409)return 'conflict';
 if(error.status===408||error.status===429||error.status>=500)return 'retry-later';
 return 'rejected';
}
export async function cachedTrip(id:string){if(!trusted())return null;return (await localDb.snapshots.get(id))?.view??null;}
export async function saveTrip(view:TripView,enabling=false){
 const db=localDb,trip=view.trip;
 const versions=new Map(trip.archived||view.role==='viewer'?[]:trip.receipts.filter(r=>r.status==='review').map(r=>[r.id,r.version]));
 await db.transaction('rw',db.snapshots,db.receiptDrafts,async()=>{
  if(db!==localDb||(!enabling&&!trusted()))throw new SessionExpired();
  await db.snapshots.put({id:trip.id,view});
  await db.receiptDrafts.where('tripId').equals(trip.id).filter(r=>versions.get(r.receiptId)!==r.version).delete();
 });
}

/** A draft session remains bound to the account that opened the review. */
export function receiptDraftStorage(tripId:string,receiptId:string,version:number){
 const db=localDb;
 const enabled=()=>!!db&&db===localDb&&trusted();
 const key:ReceiptDraftKey=[tripId,receiptId,version];
 const access=async()=>{
  if(!enabled())return false;
  const view=(await db.snapshots.get(tripId))?.view;
  return enabled()&&view?.role!=='viewer'&&!view?.trip.archived&&!!view?.trip.receipts.some(r=>r.id===receiptId&&r.version===version&&r.status==='review');
 };
 return {
  load:async()=>{
   if(!enabled())return undefined;
   return db.transaction('r',db.snapshots,db.receiptDrafts,async()=>{
    if(!await access())return undefined;
    const record=await db.receiptDrafts.get(key);
    return enabled()?record?.state:undefined;
   });
  },
  save:async(state:ReceiptReviewState)=>{
   if(!enabled())return;
   await db.transaction('rw',db.snapshots,db.receiptDrafts,async()=>{
    if(await access())await db.receiptDrafts.put({tripId,receiptId,version,state});
   });
  },
 };
}
export async function queue(tripId:string,command:Command){
 if(!trusted())throw new Error('Offline saving requires a personal device.');
 const db=localDb;
 await db.transaction('rw',db.outbox,async()=>{
  if(db!==localDb||!trusted())throw new SessionExpired();
  // IndexedDB serializes writers across tabs. Preserve retry order even if the device clock moved back.
  const prior=await db.outbox.get(command.mutationId);
  if(prior){
   if(prior.tripId!==tripId||JSON.stringify(prior.command)!==JSON.stringify(command))throw new Error('Retry does not match the queued change.');
   return;
  }
  const last=await db.outbox.orderBy('seq').last();
  const seq=Math.max(nextSeq(),(last?.seq??0)+1);
  if(!Number.isSafeInteger(seq))throw new Error('Invalid offline sequence.');
  await db.outbox.add({id:command.mutationId,tripId,command,state:'pending',seq});
 });
}
export async function pendingFor(tripId:string){if(!trusted())return [];return replayOrder(await localDb.outbox.where('tripId').equals(tripId).toArray());}
export async function queuePhoto(tripId:string,file:File,more:File[]=[]){if(!trusted())throw new Error('Reconnect to upload on a shared device.');const db=localDb;await db.transaction('rw',db.photos,async()=>{if(db!==localDb||!trusted())throw new SessionExpired();await db.photos.put({id:crypto.randomUUID(),tripId,file,...(more.length?{more}:{})});});}
/** One change to a refused entry. Whatever is not refused any more was handled elsewhere, e.g. in another tab. */
async function settleRefused(id:string,sending:boolean,work:(db:OfflineDb,entry:Pending)=>Promise<unknown>){
 const db=localDb;
 await db.transaction('rw',db.outbox,db.snapshots,async()=>{
  if(db!==localDb||!trusted())throw new SessionExpired();
  const entry=await db.outbox.get(id);
  if(!entry||entry.state==='pending')throw new Error('Already handled. Refresh to see the latest change.');
  const view=(await db.snapshots.get(entry.tripId))?.view;
  if(sending&&(!view||view.role==='viewer'||view.trip.archived&&entry.command.entity!=='trip'))throw new Error('This trip is read-only.');
  await work(db,entry);
 });
}
/** Sends a refused change again as it was. Only for refusals that can pass later; a version conflict never can. */
export const retryRefused=(id:string)=>settleRefused(id,true,(db,entry)=>{
 if(entry.state==='conflict')throw new Error('This item changed. Compare it with the server first.');
 return db.outbox.update(id,{state:'pending',error:undefined});
});
export const discardRefused=(id:string)=>settleRefused(id,false,db=>db.outbox.delete(id));
/** Swaps a refused change for a reviewed one under a new mutation ID, in its old place in the queue, all or nothing. */
export const replaceRefused=(id:string,command:Command)=>settleRefused(id,true,async(db,entry)=>{
 const mutationId=crypto.randomUUID();
 await db.outbox.add({...entry,id:mutationId,state:'pending',error:undefined,command:{...command,mutationId}});
 await db.outbox.delete(id);
});
/** The records a command writes. A stay can carry its booking cost, which is an expense. */
const writes=({entity,value}:Command)=>{
 const v=value as {id?:string;bookingExpense?:{id:string}}|null;
 return [entity==='trip'?'trip':`${entity}:${v?.id}`,...(entity==='stay'&&v?.bookingExpense?['expense:'+v.bookingExpense.id]:[])];
};
/**
 * The later queued changes that build on a refused one. Each expects the version the refused change
 * would have produced. If someone else's edit produced that version instead, sending them would
 * overwrite it without anyone noticing, so they wait for review too.
 */
export function buildingOn(refused:Pending,queued:Pending[]):Pending[]{
 const touched=new Set(writes(refused.command)),later=replayOrder(queued);
 return later.slice(later.findIndex(e=>e.id===refused.id)+1).filter(e=>{
  if(e.state!=='pending'||!writes(e.command).some(key=>touched.has(key)))return false;
  for(const key of writes(e.command))touched.add(key);
  return true;
 });
}
export async function photoCount(tripId:string){if(!trusted())return 0;return localDb.photos.where('tripId').equals(tripId).count();}
const running=new Map<string,Promise<TripView>>();
/** Replays queued photos and edits, then returns the server state with anything still unsynced laid over it. */
export function syncTrip(tripId:string):Promise<TripView>{
 // Edits queued while a sync runs are sent by a follow-up sync instead of waiting for the next poll.
 if(!trusted())return api.trip(tripId);
 const db=localDb;
 const active=running.get(tripId);if(active)return active.catch(error=>{
  // A concurrent refresh cannot retry after the session or trip grant ended.
  if(error instanceof SessionExpired||error instanceof ApiError&&error.tripDenied)throw error;
 }).then(()=>{
  if(db!==localDb||!trusted())throw new SessionExpired();
  return syncTrip(tripId);
 });
 const work=replay(tripId,db).finally(()=>{if(running.get(tripId)===work)running.delete(tripId);});running.set(tripId,work);return work;
}
async function replay(tripId:string,db:OfflineDb):Promise<TripView>{
 const check=()=>{if(db!==localDb||!trusted())throw new SessionExpired();};
 try{
  const photos=await db.photos.where('tripId').equals(tripId).toArray();
  if(photos.length||(!await db.snapshots.get(tripId)&&await db.outbox.where('tripId').equals(tripId).count())){
   check();
   // Only the authoritative trip read distinguishes revocation from a refused edit.
   const permitted=await api.trip(tripId);
   check();
   if(permitted.role==='viewer'||permitted.trip.archived&&!(await pendingFor(tripId)).some(e=>e.command.entity==='trip')){
    await saveTrip(permitted);
    check();
    return permitted;
   }
  }
  for(const photo of photos){check();if(photo.error)continue;
   try{await api.receipt(tripId,photo.file,photo.id,photo.more??[],db.owner);check();await db.photos.delete(photo.id);}
   // A photo the server refuses (unreadable, too large) must not hold back every later edit.
   catch(error){if(!['conflict','rejected'].includes(classifyFailure(error)))throw error;check();await db.photos.update(photo.id,{error:(error as Error).message});rejectedPhotos++;}
  }
  check();for(const {id} of await pendingFor(tripId)){
   // Read again: an earlier refusal may have parked this one, or another tab may have handled it.
   check();const entry=await db.outbox.get(id);check();if(entry?.state!=='pending')continue;
   try{const view=await api.command(tripId,entry.command,db.owner);check();await saveTrip(view);await db.outbox.delete(entry.id);}
   catch(error){
    const outcome=classifyFailure(error);
    if(outcome==='conflict'||outcome==='rejected'){
     await db.transaction('rw',db.outbox,async()=>{
      const dependent=buildingOn(entry,await db.outbox.where('tripId').equals(tripId).toArray());
      await db.outbox.update(entry.id,{state:outcome,error:(error as Error).message});
      for(const next of dependent)await db.outbox.update(next.id,{state:'conflict',error:'It builds on an earlier change to the same item that was not saved.'});
     });
     continue;
    }
    throw error;
   }
  }
  check();const latest=await api.trip(tripId);check();await saveTrip(latest);
  check();
  const remaining=replayOrder(await db.outbox.where('tripId').equals(tripId).toArray());
  check();
  return {...latest,trip:overlay(latest.trip,remaining.filter(e=>e.state==='pending').map(e=>e.command))};
 }catch(error){if(classifyFailure(error)==='signed-out')throw new SessionExpired();throw error;}
}
// Expiry locks the account. Keep only unfinished work until the owner returns.
export async function lockDevice(owner:string){
 if(!owner||localStorage.getItem(trustedKey)!==owner)return;
 localStorage.removeItem(trustedKey);
 localStorage.removeItem('splitfairy-last-trip:'+owner);
 clearPreferences(owner);
 const db=localDb?.owner===owner?localDb:new OfflineDb(owner);
 try{await db.snapshots.clear();}finally{if(db!==localDb)db.close();}
}
export async function clearOffline(disabling=false){
 const db=localDb;
 await db.transaction('rw',db.snapshots,db.outbox,db.photos,db.receiptDrafts,async()=>{
  if(disabling&&(await db.outbox.count()||await db.photos.count()))throw new Error('Sync all changes before switching off offline access.');
  if(db!==localDb||(disabling&&!trusted()))throw new SessionExpired();
  if(trusted())localStorage.removeItem(trustedKey);
  localStorage.removeItem(lastTripKey());
  clearPreferences(db.owner);
  await db.snapshots.clear();await db.outbox.clear();await db.photos.clear();await db.receiptDrafts.clear();
 });
}
