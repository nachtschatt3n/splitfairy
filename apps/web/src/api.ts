import {language,t,type Language} from './i18n.js';
import messages from './de-errors.js';
import type {Command,Expense,Currency,Member,Photo,StayFile,Trip,TripView,User} from '../../../packages/domain/src/model.js';
export type ExpenseRevision={expense:Expense;changedAt:string;changedBy:string};
export type AccessToken={id:string;name:string;prefix:string;createdAt:string;lastUsedAt:string|null};
/** Old API responses and saved offline errors use English as their identifier. */
export function errorMessage(source='',status?:number,code?:string):string{
 if(language()==='en')return source;
 if(status===429)return t('Too many requests');
 if(code==='INVALID_INPUT')return t('Check the values and try again.');
 if(Object.hasOwn(messages,source))return t(source);
 // Only replace the number in a known template. Unknown messages pass through unchanged.
 const count=source.match(/\d+/)?.[0];
 if(count){
  const key=source.replace(count,'{count}');
  if(Object.hasOwn(messages,key))return t(key,{count});
 }
 return source;
}
export class ApiError extends Error{
 constructor(public source:string,public status:number,public tripDenied=false,public code?:string){
  super(errorMessage(source,status,code));
 }
}
export type Invitation={id:string;tripId:string;tripName:string;role:string;expiresAt:string};
let account='';
export function bindAccount(id:string){account=id;}
async function request<T>(path:string,init:RequestInit={},timeoutMs=15_000):Promise<T>{
 // A request must never hang the app (seen on iOS Safari): time out and let callers treat it as offline.
 const response=await fetch(`/api/v1${path}`,{credentials:'same-origin',signal:AbortSignal.timeout(timeoutMs),...init,headers:{...(init.body?{'Content-Type':'application/json'}:{}),...((account&&(path.startsWith('/trips')||path.startsWith('/invites')||path==='/auth/logout'))?{'X-Splitfairy-Account':account}:{}),...init.headers}});
 // A proxy in between (Cloudflare) can answer with its own HTML page instead of ours: say something useful.
 if(response.status===204)return undefined as T;
 const result=await response.json().catch(()=>{throw new ApiError('Unexpected server response. Reconnect and try again.',503);});
 if(!response.ok){
  const tripRead=(!init.method||init.method==='GET')&&/^\/trips\/[^/]+$/.test(path);
  const denied=tripRead&&response.status===403&&result?.code==='TRIP_ACCESS_DENIED';
  if(!result||typeof result.error!=='string')throw new ApiError('Unexpected server response. Reconnect and try again.',503);
  throw new ApiError(result.error,response.status,denied,result.code);
 }
 return result as T;
}
const base64=(file:File)=>new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(file);});
/** Where a place photo is served; thumbnails are 480×360. */
/** Download link for a stay document (served as an attachment). */
export const fileUrl=(tripId:string,fileId:string)=>`/api/v1/trips/${tripId}/files/${fileId}`;
export const photoUrl=(tripId:string,photoId:string,thumb=false)=>`/api/v1/trips/${tripId}/photos/${photoId}${thumb?'?size=thumb':''}`;
export const api={
 me:()=>request<User|null>('/me'),
 createMagicLink:(email:string,valid:'1h'|'24h'|'7d')=>request<{url:string;email:string;expires:string}>('/admin/magic-links',{method:'POST',body:JSON.stringify({email,valid})}),
 peekMagic:(token:string)=>request<{email:string}>('/auth/magic/peek',{method:'POST',body:JSON.stringify({token})}),
 useMagic:(token:string)=>request<User&{isNew?:boolean}>('/auth/magic',{method:'POST',body:JSON.stringify({token})}),
 config:()=>request<{signupOpen:boolean}>('/config'),
 adminUsage:(id:string)=>request<{trips:number;invitations:number;expenses:number;receipts:number}>('/admin/usage',{headers:{'X-Splitfairy-Account':id},cache:'no-store'}),
 adminSettings:()=>request<{signupOpen:boolean}>('/admin/settings'),
 setAdminSettings:(settings:{signupOpen:boolean})=>request<{signupOpen:boolean}>('/admin/settings',{method:'PUT',body:JSON.stringify(settings)}),
 requestCode:(email:string)=>request<{ok:boolean}>('/auth/request',{method:'POST',body:JSON.stringify({email,language:language()})}),
 verify:(email:string,code:string,name?:string)=>request<User&{isNew?:boolean}>('/auth/verify',{method:'POST',body:JSON.stringify({email,code,...(name?{name}:{})})}),
 setLanguage:(id:string,language:User['language']|null)=>request<User>('/me',{method:'PUT',headers:{'X-Splitfairy-Account':id},body:JSON.stringify({language})}),
 rename:(name:string)=>request<User>('/me',{method:'PUT',body:JSON.stringify({name})}),
 logout:()=>request('/auth/logout',{method:'POST'}),
 trips:()=>request<(Pick<Trip,'id'|'name'|'start'|'end'|'archived'|'theme'|'currency'>&{cover?:string|null})[]>('/trips'),
 createTrip:(name:string,start:string,end:string,theme?:string,currency?:Currency)=>request<Trip>('/trips',{method:'POST',body:JSON.stringify({name,start,end,theme,currency})}),
 trip:(id:string)=>request<TripView>(`/trips/${id}`),
 revisions:(tripId:string,expenseId:string)=>request<ExpenseRevision[]>(`/trips/${encodeURIComponent(tripId)}/expenses/${encodeURIComponent(expenseId)}/revisions`),
 command:(id:string,command:Command,owner=account)=>request<TripView>(`/trips/${id}/commands`,{method:'POST',headers:{'X-Splitfairy-Account':owner},body:JSON.stringify(command)}),
 invitations:()=>request<Invitation[]>('/invites'),
 respond:(id:string,action:'accept'|'decline')=>request<{ok:true}>(`/invites/${encodeURIComponent(id)}/${action}`,{method:'POST'}),
 invite:(id:string,email:string,role:'member'|'organizer'|'viewer',inviteLanguage:Language='en')=>request<{ok:boolean}>(`/trips/${id}/invites`,{method:'POST',body:JSON.stringify({email,role,language:inviteLanguage})}),
 deleteTrip:(id:string)=>request<{ok:boolean}>(`/trips/${id}`,{method:'DELETE'}),
 removeMember:(id:string,email:string)=>request<{members:Member[]}>(`/trips/${id}/members/${encodeURIComponent(email)}`,{method:'DELETE'}),
 setRole:(id:string,email:string,role:'organizer'|'member'|'viewer')=>request<{members:Member[]}>(`/trips/${id}/members/${encodeURIComponent(email)}`,{method:'PUT',body:JSON.stringify({role})}),
 receiptAction:(id:string,receiptId:string,action:'retry'|'manual'|'dismiss')=>request<TripView>(`/trips/${id}/receipts/${receiptId}/${action}`,{method:'POST',body:'{}'}),
 places:(q:string)=>request<{name:string;address:string}[]>(`/places?q=${encodeURIComponent(q)}&language=${language()}`,{},10_000),
 tokens:()=>request<AccessToken[]>('/me/tokens'),
 createToken:(name:string)=>request<AccessToken&{token:string}>('/me/tokens',{method:'POST',body:JSON.stringify({name})}),
 revokeToken:(id:string)=>request<{ok:boolean}>(`/me/tokens/${id}`,{method:'DELETE'}),
 file:async(id:string,stayId:string,file:File)=>request<StayFile>(`/trips/${id}/files`,{method:'POST',body:JSON.stringify({stayId,name:file.name,data:await base64(file)})},90_000),
 deleteFile:(id:string,fileId:string)=>request<TripView>(`/trips/${id}/files/${fileId}`,{method:'DELETE'}),
 photo:async(id:string,target:{stayId?:string;eventId?:string},file:File,uploadId:string)=>request<Photo>(`/trips/${id}/photos`,{method:'POST',body:JSON.stringify({image:await base64(file),...target,uploadId})},90_000),
 deletePhoto:(id:string,photoId:string)=>request<TripView>(`/trips/${id}/photos/${photoId}`,{method:'DELETE'}),
 /** One receipt; further photos of the same long receipt go in `more`, top to bottom. */
 receipt:async(id:string,file:File,uploadId?:string,more:File[]=[],owner=account)=>{const encode=(f:File)=>new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(f);});const image=await encode(file),rest=[];for(const f of more)rest.push(await encode(f));return request<{id:string}>(`/trips/${id}/receipts`,{method:'POST',headers:{'X-Splitfairy-Account':owner},body:JSON.stringify({image,uploadId,...(rest.length?{more:rest}:{})})},180_000);},
 mergeReceipts:(id:string,ids:string[])=>request<TripView>(`/trips/${id}/receipts/merge`,{method:'POST',body:JSON.stringify({ids})},60_000),
};
