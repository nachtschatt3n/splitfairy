import type {Command,Expense,Currency,Member,PaidCurrency,Photo,StayFile,Trip,TripView,User} from '../../../packages/domain/src/model.js';
import type {ErrorParams} from '../../../packages/domain/src/errors.js';
import type {Language} from '../../../packages/domain/src/language.js';
import {LOCAL_ERRORS,LocalError,unreachable} from './i18n/errors.js';
import type {WiseLink,WiseLinkInput} from '../../../packages/domain/src/wise.js';
import type {FetchedRows} from '../../../packages/domain/src/wise-activity.js';
import {feedbackPaths,type FeedbackAnswer,type FeedbackInput,type Report,type ReportList} from '../../../packages/domain/src/reports.js';
import {monitoringPaths,type CrashList,type StatisticsList} from '../../../packages/domain/src/monitoring.js';
import {countFor} from './counting.js';
import {noteRequest,traceOwner} from './trace.js';
export type ExpenseRevision={expense:Expense;changedAt:string;changedBy:string};
export type AccessToken={id:string;name:string;prefix:string;createdAt:string;lastUsedAt:string|null};
/** `code` and `params` are what a refusal is translated by (i18n/errors.ts). */
export class ApiError extends Error{constructor(message:string,public status:number,public tripDenied=false,public code?:string,public params?:ErrorParams){super(message);}}
const unreadable=()=>new ApiError(LOCAL_ERRORS.SERVER_UNREADABLE,503,false,'SERVER_UNREADABLE');
/** `available`: this account may save a key. `savedOn`: the day it did. */
export type WiseKeyState={available:boolean;savedOn:string|null};
export type Invitation={id:string;tripId:string;tripName:string;role:string;expiresAt:string};
let account='';
export function bindAccount(id:string){account=id;traceOwner(id);countFor(id);}
async function request<T>(path:string,init:RequestInit={},timeoutMs=15_000):Promise<T>{
 const started=performance.now(),note=(status:number|null,id?:string|null)=>noteRequest(init.method,path,status,performance.now()-started,id);
 // A request must never hang the app (seen on iOS Safari): time out and let callers treat it as offline.
 const response=await fetch(`/api/v1${path}`,{credentials:'same-origin',signal:AbortSignal.timeout(timeoutMs),...init,headers:{...(init.body?{'Content-Type':'application/json'}:{}),...((account&&(path.startsWith('/trips')||path.startsWith('/invites')||path==='/auth/logout'))?{'X-Splitfairy-Account':account}:{}),...init.headers}}).catch(error=>{note(null);throw unreachable(error);});
 note(response.status,response.headers.get('X-Request-Id'));
 // A proxy in between (Cloudflare) can answer with its own HTML page instead of ours: say something useful.
 if(response.status===204)return undefined as T;
 // Sending it again cannot help, whoever refused it: the app keeps the change for review instead of retrying.
 if(response.status===413)throw new ApiError(LOCAL_ERRORS.REFUSED_AS_TOO_LARGE,413,false,'REFUSED_AS_TOO_LARGE');
 const result=await response.json().catch(()=>{throw unreadable();});
 if(!response.ok){
  const tripRead=(!init.method||init.method==='GET')&&/^\/trips\/[^/]+$/.test(path);
  const denied=tripRead&&response.status===403&&result?.code==='TRIP_ACCESS_DENIED';
  if(!result||typeof result.error!=='string')throw unreadable();
  throw new ApiError(result.error,response.status,denied,result.code,result.params);
 }
 return result as T;
}
export const base64=(file:Blob)=>new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(new LocalError('FILE_UNREADABLE'));reader.readAsDataURL(file);});
/** Download link for a stay document (served as an attachment). */
export const fileUrl=(tripId:string,fileId:string)=>`/api/v1/trips/${tripId}/files/${fileId}`;
/** Where a place photo is served; thumbnails are 480×360. */
export const photoUrl=(tripId:string,photoId:string,thumb=false)=>`/api/v1/trips/${tripId}/photos/${photoId}${thumb?'?size=thumb':''}`;
/** The picture of a report, for the administrator. */
export const reportPictureUrl=(number:string)=>`/api/v1${feedbackPaths.picture(number)}`;
export const api={
 me:()=>request<User|null>('/me'),
 createMagicLink:(email:string,valid:'1h'|'24h'|'7d')=>request<{url:string;email:string;expires:string}>('/admin/magic-links',{method:'POST',body:JSON.stringify({email,valid})}),
 peekMagic:(token:string)=>request<{email:string}>('/auth/magic/peek',{method:'POST',body:JSON.stringify({token})}),
 useMagic:(token:string)=>request<User&{isNew?:boolean}>('/auth/magic',{method:'POST',body:JSON.stringify({token})}),
 config:()=>request<{signupOpen:boolean}>('/config'),
 adminUsage:(id:string)=>request<{trips:number;invitations:number;expenses:number;receipts:number}>('/admin/usage',{headers:{'X-Splitfairy-Account':id},cache:'no-store'}),
 adminSettings:()=>request<{signupOpen:boolean}>('/admin/settings'),
 setAdminSettings:(settings:{signupOpen:boolean})=>request<{signupOpen:boolean}>('/admin/settings',{method:'PUT',body:JSON.stringify(settings)}),
 requestCode:(email:string)=>request<{ok:boolean}>('/auth/request',{method:'POST',body:JSON.stringify({email})}),
 verify:(email:string,code:string,name?:string)=>request<User&{isNew?:boolean}>('/auth/verify',{method:'POST',body:JSON.stringify({email,code,...(name?{name}:{})})}),
 /** Without `language` the account keeps the one it has; null goes back to following the device. */
 rename:(name:string,language?:Language|null)=>request<User>('/me',{method:'PUT',body:JSON.stringify({name,language})}),
 logout:()=>request('/auth/logout',{method:'POST'}),
 trips:()=>request<(Pick<Trip,'id'|'name'|'start'|'end'|'archived'|'theme'|'currency'>&{cover?:string|null})[]>('/trips'),
 createTrip:(name:string,start:string,end:string,theme?:string,currency?:Currency)=>request<Trip>('/trips',{method:'POST',body:JSON.stringify({name,start,end,theme,currency})}),
 trip:(id:string)=>request<TripView>(`/trips/${id}`),
 revisions:(tripId:string,expenseId:string)=>request<ExpenseRevision[]>(`/trips/${encodeURIComponent(tripId)}/expenses/${encodeURIComponent(expenseId)}/revisions`),
 command:(id:string,command:Command,owner=account)=>request<TripView>(`/trips/${id}/commands`,{method:'POST',headers:{'X-Splitfairy-Account':owner},body:JSON.stringify(command)}),
 invitations:()=>request<Invitation[]>('/invites'),
 respond:(id:string,action:'accept'|'decline')=>request<{ok:true}>(`/invites/${encodeURIComponent(id)}/${action}`,{method:'POST'}),
 invite:(id:string,email:string,role:'member'|'organizer'|'viewer')=>request<{ok:boolean}>(`/trips/${id}/invites`,{method:'POST',body:JSON.stringify({email,role})}),
 deleteTrip:(id:string)=>request<{ok:boolean}>(`/trips/${id}`,{method:'DELETE'}),
 removeMember:(id:string,email:string)=>request<{members:Member[]}>(`/trips/${id}/members/${encodeURIComponent(email)}`,{method:'DELETE'}),
 setRole:(id:string,email:string,role:'organizer'|'member'|'viewer')=>request<{members:Member[]}>(`/trips/${id}/members/${encodeURIComponent(email)}`,{method:'PUT',body:JSON.stringify({role})}),
 receiptAction:(id:string,receiptId:string,action:'retry'|'manual'|'dismiss')=>request<TripView>(`/trips/${id}/receipts/${receiptId}/${action}`,{method:'POST',body:'{}'}),
 rate:(from:PaidCurrency,to:PaidCurrency)=>request<{from:PaidCurrency;to:PaidCurrency;rate:number;at:string}>(`/rates?from=${from}&to=${to}`,{},10_000),
 places:(q:string)=>request<{name:string;address:string}[]>(`/places?q=${encodeURIComponent(q)}`,{},10_000),
 tokens:()=>request<AccessToken[]>('/me/tokens'),
 createToken:(name:string)=>request<AccessToken&{token:string}>('/me/tokens',{method:'POST',body:JSON.stringify({name})}),
 revokeToken:(id:string)=>request<{ok:boolean}>(`/me/tokens/${id}`,{method:'DELETE'}),
 wiseLinks:()=>request<WiseLink[]>('/me/wise-links',{headers:{'X-Splitfairy-Account':account},cache:'no-store'}),
 wiseKey:()=>request<WiseKeyState>('/me/wise-key',{headers:{'X-Splitfairy-Account':account},cache:'no-store'}),
 saveWiseKey:(key:string,readOnly:boolean)=>request<WiseKeyState>('/me/wise-key',{method:'PUT',headers:{'X-Splitfairy-Account':account},body:JSON.stringify({key,readOnly})},40_000),
 removeWiseKey:()=>request<WiseKeyState>('/me/wise-key',{method:'DELETE',headers:{'X-Splitfairy-Account':account}}),
 wiseRows:(tripId:string)=>request<FetchedRows>('/me/wise-rows',{method:'POST',headers:{'X-Splitfairy-Account':account},body:JSON.stringify({tripId})},40_000),
 linkWise:(link:WiseLinkInput)=>request<WiseLink>('/me/wise-links',{method:'POST',headers:{'X-Splitfairy-Account':account},body:JSON.stringify(link)}),
 unlinkWise:(id:string)=>request<{ok:boolean}>(`/me/wise-links/${encodeURIComponent(id)}`,{method:'DELETE',headers:{'X-Splitfairy-Account':account}}),
 /** `owner` wrote it: whoever is signed in by now must not become its sender. */
 sendFeedback:(input:FeedbackInput,owner:string)=>request<FeedbackAnswer>(feedbackPaths.send,{method:'POST',headers:{'X-Splitfairy-Account':owner},body:JSON.stringify(input)},60_000),
 takeBackFeedback:(submission:string,owner:string)=>request<{ok:boolean}>(feedbackPaths.takeBack(submission),{method:'DELETE',headers:{'X-Splitfairy-Account':owner}}),
 reports:()=>request<ReportList>(feedbackPaths.list,{headers:{'X-Splitfairy-Account':account},cache:'no-store'}),
 finishReport:(number:string,done:boolean)=>request<Report>(feedbackPaths.report(number),{method:'PATCH',headers:{'X-Splitfairy-Account':account},body:JSON.stringify({done})}),
 deleteReport:(number:string)=>request<{ok:boolean}>(feedbackPaths.report(number),{method:'DELETE',headers:{'X-Splitfairy-Account':account}}),
 /** Whether it may be counted how the app is used, for the account and so for all its devices. */
 answerStatistics:(statistics:boolean)=>request<User>(monitoringPaths.answer,{method:'PUT',headers:{'X-Splitfairy-Account':account},body:JSON.stringify({statistics})}),
 crashes:()=>request<CrashList>(monitoringPaths.crashes,{headers:{'X-Splitfairy-Account':account},cache:'no-store'}),
 deleteCrash:(id:string)=>request<{ok:boolean}>(monitoringPaths.crash(id),{method:'DELETE',headers:{'X-Splitfairy-Account':account}}),
 statistics:()=>request<StatisticsList>(monitoringPaths.statistics,{headers:{'X-Splitfairy-Account':account},cache:'no-store'}),
 file:async(id:string,stayId:string,file:File,uploadId:string)=>request<StayFile>(`/trips/${id}/files`,{method:'POST',body:JSON.stringify({stayId,name:file.name,data:await base64(file),uploadId})},90_000),
 deleteFile:(id:string,fileId:string)=>request<TripView>(`/trips/${id}/files/${fileId}`,{method:'DELETE'}),
 photo:async(id:string,target:{stayId?:string;eventId?:string},file:File,uploadId:string)=>request<Photo>(`/trips/${id}/photos`,{method:'POST',body:JSON.stringify({image:await base64(file),...target,uploadId})},90_000),
 deletePhoto:(id:string,photoId:string)=>request<TripView>(`/trips/${id}/photos/${photoId}`,{method:'DELETE'}),
 choosePicture:(id:string,photoId:string)=>request<TripView>(`/trips/${id}/picture`,{method:'PUT',body:JSON.stringify({photoId})}),
 /** One receipt; further photos of the same long receipt go in `more`, top to bottom. */
 receipt:async(id:string,file:File,uploadId?:string,more:File[]=[],owner=account)=>{const image=await base64(file),rest=[];for(const f of more)rest.push(await base64(f));return request<{id:string}>(`/trips/${id}/receipts`,{method:'POST',headers:{'X-Splitfairy-Account':owner},body:JSON.stringify({image,uploadId,...(rest.length?{more:rest}:{})})},180_000);},
 mergeReceipts:(id:string,ids:string[])=>request<TripView>(`/trips/${id}/receipts/merge`,{method:'POST',body:JSON.stringify({ids})},60_000),
};
