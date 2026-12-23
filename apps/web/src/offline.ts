import Dexie,{type Table} from 'dexie';
import type {Command,TripView} from '../../../packages/domain/src/model.js';
import {api,ApiError,bindAccount} from './api.js';
import {overlay,touched} from './overlay.js';
import {LocalError,notKept,storedError} from './i18n/errors.js';
import {ERRORS,type ErrorParams} from '../../../packages/domain/src/errors.js';
import {relink} from './restored.js';
import type {ReceiptReviewState} from './receipt-draft.js';

type ReceiptDraftKey=[tripId:string,receiptId:string,version:number];
type ReceiptDraftRecord={tripId:string;receiptId:string;version:number;state:ReceiptReviewState};
/** conflict: someone changed the item first, or this change builds on a refused one. It needs a comparison. rejected: the server refused the change (e.g. it depends on a change that was itself refused). */
export type Pending={id:string;tripId:string;command:Command;state:'pending'|'conflict'|'rejected';/** English, with the code and values to show it in another language (errorText). */error?:string;code?:string;params?:ErrorParams;seq?:number;/** A change of trip settings: what they were on the screen it was made on (`touched`). */base?:string};
class OfflineDb extends Dexie{
 /** refused: changes the server refused that have since left the outbox. A form may still be open on one of them. */
 snapshots!:Table<{id:string;view:TripView;refused?:string[]},string>;
 outbox!:Table<Pending,string>;
 photos!:Table<{id:string;tripId:string;file:File;more?:File[];/** Whether it may have reached the server without an answer. Missing on photos queued before v0.24.1, where nobody knows. */tried?:boolean;/** Why the server did not take it this time. It is sent again. */held?:{error?:string;code?:string;params?:ErrorParams};error?:string;code?:string;params?:ErrorParams},string>;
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
  rejectedPhotos.clear();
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

export class SessionExpired extends LocalError{constructor(){super('SESSION_EXPIRED');}}
let lastSeq=0;const rejectedPhotos=new Map<string,number>();
const rejected=(tripId:string,n:number)=>rejectedPhotos.set(tripId,(rejectedPhotos.get(tripId)??0)+n);
/** Photos of this trip parked because the server refused them since the last call; lets the UI tell the user once. */
export function takeRejectedPhotos(tripId:string){const n=rejectedPhotos.get(tripId)??0;rejectedPhotos.delete(tripId);return n;}
/** Everything still only on this device, across all trips. */
export async function unsyncedCount(includeReceiptDrafts=false){const db=localDb;if(!db?.owner)return 0;return (await db.outbox.count())+(await db.photos.count())+(includeReceiptDrafts?await db.receiptDrafts.count():0);}
/** Not sent yet: waiting for its turn, or refused and waiting for a decision (changes, and receipt photos). */
export type Unsent={waiting:number;refused:number;photos:number};
/** Work that waits for its turn, and work that waits for a decision. */
export const waitingCount=(...trips:(Unsent|undefined)[])=>trips.reduce((n,x)=>n+(x?.waiting??0),0);
export const unsentCount=(...trips:(Unsent|undefined)[])=>trips.reduce((n,x)=>n+(x?x.waiting+x.refused+x.photos:0),0);
/**
 * What this account has not sent, by trip. Only numbers, and also while offline access is off: after a session expired the
 * work is still here, and nothing may claim then that everything is saved.
 */
export async function unsentByTrip():Promise<Record<string,Unsent>>{
 const db=localDb,found:Record<string,Unsent>={};if(!db?.owner)return found;
 const add=(tripId:string,state:keyof Unsent)=>{found[tripId]??={waiting:0,refused:0,photos:0};found[tripId][state]++;};
 await db.transaction('r',db.outbox,db.photos,async()=>{
  await db.outbox.each(entry=>add(entry.tripId,entry.state==='pending'?'waiting':'refused'));
  await db.photos.each(photo=>add(photo.tripId,photo.error?'photos':'waiting'));
 });
 return found;
}
/** Every trip this account has something of on this device, whether it is still listed or not. */
export async function localTrips():Promise<string[]>{
 const db=localDb;if(!db?.owner)return [];
 const [snapshots,outbox,photos,drafts]=await Promise.all([db.snapshots.toCollection().primaryKeys(),db.outbox.orderBy('tripId').uniqueKeys(),db.photos.orderBy('tripId').uniqueKeys(),db.receiptDrafts.orderBy('tripId').uniqueKeys()]);
 return [...new Set([...snapshots,...outbox,...photos,...drafts] as string[])];
}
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
/** For work that exists only here so far: says so when a full device could not keep it. */
const orNotKept=(error:unknown):never=>{throw notKept(error);};
/** Decide what a failed replay means for the queue: keep for later, park for review, or stop because the session ended. */
export function classifyFailure(error:unknown):'retry-later'|'conflict'|'rejected'|'signed-out'{
 // The photo itself is the trouble, so it can never be sent.
 if(error instanceof LocalError&&error.code==='FILE_UNREADABLE')return 'rejected';
 if(!(error instanceof ApiError))return 'retry-later';
 if(error.status===401)return 'signed-out';
 if(error.status===409)return 'conflict';
 if(error.status===408||error.status===429||error.status>=500)return 'retry-later';
 return 'rejected';
}
/** The trips that can be opened without a connection, for the list. Nothing on a shared device. */
export async function savedTrips(){
 const db=localDb,rows:Pick<TripView['trip'],'id'|'name'|'start'|'end'|'archived'|'theme'|'currency'>[]=[];if(!trusted())return rows;
 await db.snapshots.each(({view:{trip:{id,name,start,end,archived,theme,currency}}})=>{rows.push({id,name,start,end,archived,theme,currency});});
 return db===localDb&&trusted()?rows:[];
}
export async function cachedTrip(id:string){if(!trusted())return null;return (await localDb.snapshots.get(id))?.view??null;}
export async function saveTrip(view:TripView,enabling=false){
 const db=localDb,trip=view.trip;
 const versions=new Map(trip.archived||view.role==='viewer'?[]:trip.receipts.filter(r=>r.status==='review').map(r=>[r.id,r.version]));
 await db.transaction('rw',db.snapshots,db.receiptDrafts,async()=>{
  if(db!==localDb||(!enabling&&!trusted()))throw new SessionExpired();
  const refused=(await db.snapshots.get(trip.id))?.refused;
  await db.snapshots.put({id:trip.id,view,...(refused?{refused}:{})});
  await db.receiptDrafts.where('tripId').equals(trip.id).filter(r=>versions.get(r.receiptId)!==r.version).delete();
 }).catch(error=>{throw enabling?notKept(error):error;});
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
const NO_ERROR={error:undefined,code:undefined,params:undefined};
const BUILDS_ON=storedError(new LocalError('BUILDS_ON_REFUSED'));
/**
 * Adds a change to the outbox. `sources` are the queued changes it was made on top of. If one of them was
 * refused, its version number may by now be someone else's edit, so the change waits for review instead
 * of being sent. `base` goes with a change of trip settings (see `expected`). Returns whether it will be sent.
 */
export async function queue(tripId:string,command:Command,sources:string[]=[],base?:string):Promise<boolean>{
 if(!trusted())throw new LocalError('OFFLINE_PERSONAL_ONLY');
 const db=localDb;
 return db.transaction('rw',db.outbox,db.snapshots,async()=>{
  if(db!==localDb||!trusted())throw new SessionExpired();
  // IndexedDB serializes writers across tabs. Preserve retry order even if the device clock moved back.
  const prior=await db.outbox.get(command.mutationId);
  if(prior){
   if(prior.tripId!==tripId||JSON.stringify(prior.command)!==JSON.stringify(command))throw new LocalError('RETRY_MISMATCH');
   return prior.state==='pending';
  }
  const last=await db.outbox.orderBy('seq').last();
  const seq=Math.max(nextSeq(),(last?.seq??0)+1);
  if(!Number.isSafeInteger(seq))throw new LocalError('OFFLINE_SEQUENCE');
  const retired=sources.length?(await db.snapshots.get(tripId))?.refused??[]:[];
  // A source that is no longer queued and was not refused has been saved, so its version is the server's.
  const parked=(await db.outbox.bulkGet(sources)).some((source,i)=>source?source.state!=='pending':retired.includes(sources[i]));
  await db.outbox.add({id:command.mutationId,tripId,command,seq,...(base===undefined?{}:{base}),...(parked?{state:'conflict',...BUILDS_ON}:{state:'pending'})});
  return !parked;
 }).catch(orNotKept);
}
export async function pendingFor(tripId:string){if(!trusted())return [];return replayOrder(await localDb.outbox.where('tripId').equals(tripId).toArray());}
export async function queuePhoto(tripId:string,file:File,more:File[]=[]){if(!trusted())throw new LocalError('UPLOAD_SHARED_DEVICE');const db=localDb;await db.transaction('rw',db.photos,async()=>{if(db!==localDb||!trusted())throw new SessionExpired();await db.photos.put({id:crypto.randomUUID(),tripId,file,tried:false,...(more.length?{more}:{})});}).catch(orNotKept);}
/** One change to a refused entry. Whatever is not refused any more was handled elsewhere, e.g. in another tab. */
async function settleRefused(id:string,sending:boolean,work:(db:OfflineDb,entry:Pending)=>Promise<unknown>){
 const db=localDb;
 await db.transaction('rw',db.outbox,db.snapshots,async()=>{
  if(db!==localDb||!trusted())throw new SessionExpired();
  const entry=await db.outbox.get(id);
  if(!entry||entry.state==='pending')throw new LocalError('ALREADY_HANDLED');
  const view=(await db.snapshots.get(entry.tripId))?.view;
  if(sending&&(!view||view.role==='viewer'||view.trip.archived&&entry.command.entity!=='trip'))throw new LocalError('TRIP_READ_ONLY');
  await work(db,entry);
 }).catch(orNotKept);
}
/** Sends a refused change again as it was. Only for refusals that can pass later; a version conflict will not. */
export const retryRefused=(id:string)=>settleRefused(id,true,(db,entry)=>{
 if(entry.state==='conflict')throw new LocalError('COMPARE_FIRST');
 return db.outbox.update(id,{state:'pending',...NO_ERROR});
});
async function retire(db:OfflineDb,{id,tripId}:Pending){
 await db.outbox.delete(id);
 await db.snapshots.where('id').equals(tripId).modify(row=>{row.refused=[...row.refused??[],id].slice(-200);});
}
export const discardRefused=(id:string)=>settleRefused(id,false,retire);
/**
 * Swaps a refused change for a reviewed one under a new mutation ID, in its old place in the queue, all or
 * nothing. If the item comes back under a new ID, the other queued changes follow it: those to the item
 * itself wait for review, and those that only refer to it point at the new one.
 */
export const replaceRefused=(id:string,command:Command)=>settleRefused(id,true,async(db,entry)=>{
 const mutationId=crypto.randomUUID();
 await db.outbox.add({...entry,id:mutationId,state:'pending',base:undefined,...NO_ERROR,command:{...command,mutationId}});
 await retire(db,entry);
 const {entity,action}=command,from=(entry.command.value as {id?:string}|null)?.id,to=(command.value as {id?:string}|null)?.id;
 if(action!=='save'||!from||!to||from===to)return;
 for(const other of await db.outbox.where('tripId').equals(entry.tripId).toArray()){
  if(other.id===mutationId)continue;
  const value=other.command.value as {id?:string}|null;
  if(other.command.entity===entity&&value?.id===from){
   await db.outbox.update(other.id,{command:{...other.command,value:{...value,id:to}},state:'conflict',...BUILDS_ON});continue;
  }
  const linked=relink(other.command,entity,from,to);
  // An expense on a restored plan stays safe: the server refuses it unless the plan's participants are the ones it was split by.
  if(JSON.stringify(linked)!==JSON.stringify(other.command))await db.outbox.update(other.id,{command:linked});
 }
});
/** The records a command writes. A stay can carry its booking cost, which is an expense, and an answer is about two expenses. */
const writes=({entity,value,pair}:Command)=>{
 const v=value as {id?:string;bookingExpense?:{id:string}}|null;
 return [entity==='trip'?'trip':`${entity}:${v?.id}`,...(entity==='stay'&&v?.bookingExpense?['expense:'+v.bookingExpense.id]:[]),...(pair?['expense:'+pair.id]:[])];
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
/** The photo that is on its way, and when each was last tried, so that one that keeps failing goes behind the others. */
const sending=new Set<string>(),tried=new Map<string,number>();
export async function discardPhoto(id:string){
 const db=localDb;if(!trusted())throw new SessionExpired();
 // Once it has left, deleting it here would not take it back.
 if(sending.has(id))throw new LocalError('UPLOAD_RUNNING');
 await db.photos.delete(id);
}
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
/**
 * The version a queued change is sent against. Every change and every upload raises the version of the trip, so after another
 * one from this device the version a settings change was made on is out of date. Its settings are therefore looked up first:
 * if they are still what the user saw, nobody else has changed them and it goes out against the version just read. If not, it
 * keeps its own version, so it is refused and compared. The server takes only its exact current version, so a change that
 * somebody makes after that reading is refused too and never overwritten.
 */
async function expected({tripId,command,base}:Pending,check:()=>void):Promise<Command>{
 if(command.entity!=='trip'||base===undefined)return command;
 const latest=await api.trip(tripId);check();await saveTrip(latest);check();
 return touched(latest.trip,command.value)===base?{...command,expectedVersion:latest.trip.version}:command;
}
const READ_ONLY=storedError(new LocalError('TRIP_READ_ONLY'));
/** No photo can be sent to this trip any more, so they wait for review. The trip shows which ones had arrived before. */
async function parkPhotos({id:tripId,receipts}:TripView['trip'],db:OfflineDb,reason:ReturnType<typeof storedError>){
 const arrived=new Set(receipts.map(r=>r.id));
 await db.transaction('rw',db.photos,async()=>{
  const waiting=()=>db.photos.where('tripId').equals(tripId).filter(p=>!p.error);
  await waiting().filter(p=>arrived.has(p.id)).delete();
  rejected(tripId,await waiting().modify(reason));
 });
}
async function replay(tripId:string,db:OfflineDb):Promise<TripView>{
 const check=()=>{if(db!==localDb||!trusted())throw new SessionExpired();};
 try{
  let viewer=false;
  const photos=(await db.photos.where('tripId').equals(tripId).toArray()).sort((a,b)=>(tried.get(a.id)??0)-(tried.get(b.id)??0));
  if(photos.length||(!await db.snapshots.get(tripId)&&await db.outbox.where('tripId').equals(tripId).count())){
   check();
   // Only the authoritative trip read distinguishes revocation from a refused edit.
   const permitted=await api.trip(tripId);
   check();
   viewer=permitted.role==='viewer';
   if(viewer||permitted.trip.archived&&!(await pendingFor(tripId)).some(e=>e.command.entity==='trip')){
    await saveTrip(permitted);
    check();
    // The changes still go to the server: it recognises one it has saved already, and refuses the others.
    await parkPhotos(permitted.trip,db,viewer?READ_ONLY:{error:ERRORS.TRIP_ARCHIVED,code:'TRIP_ARCHIVED'});
    check();
   }
  }
  for(const {id} of photos){
   // Read again: it may have been discarded while an earlier one was sent.
   check();const photo=await db.photos.get(id);check();if(!photo||photo.error)continue;
   sending.add(id);
   // Before it leaves, because the app may be closed before the answer. A full device must not stop the upload.
   try{if(!photo.tried||photo.held)await db.photos.update(id,{tried:true,held:undefined}).catch(()=>{});check();await api.receipt(tripId,photo.file,id,photo.more??[],db.owner);check();await db.photos.delete(id);tried.delete(id);}
   // No photo may hold back the edits, whether the server refuses it or it does not get through this time.
   catch(error){
    const outcome=classifyFailure(error);if(outcome==='signed-out')throw error;
    check();
    if(outcome==='retry-later'){
     // Turned away before the server looked at it (too many, or no space): that is an answer, so it says why it waits.
     if(error instanceof ApiError&&error.code&&[429,507].includes(error.status))await db.photos.update(id,{held:storedError(error),tried:photo.tried}).catch(()=>{});
     tried.set(id,Date.now());break;
    }
    // Refused at the first attempt: the server does not have it.
    await db.photos.update(id,{...storedError(error),tried:photo.tried});rejected(tripId,1);
   }finally{sending.delete(id);}
  }
  check();for(const {id} of await pendingFor(tripId)){
   // Read again: an earlier refusal may have parked this one, or another tab may have handled it.
   check();const entry=await db.outbox.get(id);check();if(entry?.state!=='pending')continue;
   try{const view=await api.command(tripId,await expected(entry,check),db.owner);check();await saveTrip(view);await db.outbox.delete(entry.id);}
   catch(error){
    const outcome=classifyFailure(error);
    if(outcome==='conflict'||outcome==='rejected'){
     await db.transaction('rw',db.outbox,async()=>{
      const dependent=buildingOn(entry,await db.outbox.where('tripId').equals(tripId).toArray());
      await db.outbox.update(entry.id,{state:outcome,...NO_ERROR,...(viewer&&outcome==='rejected'?READ_ONLY:storedError(error))});
      for(const next of dependent)await db.outbox.update(next.id,{state:'conflict',...BUILDS_ON});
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
/** Turns offline access on. The trust mark comes last, so no other tab sees it before the open trip is saved. */
export async function enableOffline(view:TripView|null){
 const db=localDb,owner=localStorage.getItem(trustedKey);
 if(owner&&owner!==db.owner)throw new LocalError('OTHER_ACCOUNT');
 if(view)await saveTrip(view,true);
 if(db!==localDb||localStorage.getItem(trustedKey)!==owner)throw new LocalError('OTHER_ACCOUNT');
 localStorage.setItem(trustedKey,db.owner);
 if(view)localStorage.setItem(lastTripKey(),view.trip.id);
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
  if(disabling&&(await db.outbox.count()||await db.photos.count()))throw new LocalError('SYNC_BEFORE_DISABLING');
  if(db!==localDb||(disabling&&!trusted()))throw new SessionExpired();
  if(trusted())localStorage.removeItem(trustedKey);
  localStorage.removeItem(lastTripKey());
  clearPreferences(db.owner);
  await db.snapshots.clear();await db.outbox.clear();await db.photos.clear();await db.receiptDrafts.clear();
 });
}
