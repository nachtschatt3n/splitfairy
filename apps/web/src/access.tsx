import {t} from './i18n/access.js';
import {errorText} from './i18n/errors.js';
import {deviceDate} from './format.js';
import {countFunction} from './counting.js';
import {useEffect,useState} from 'react';
import {api,type Invitation} from './api.js';
import {clearOffline,enableOffline,trusted} from './offline.js';
import type {TripView} from '../../../packages/domain/src/model.js';

export function Invitations({reload}:{reload:()=>Promise<void>}){
 const [invites,setInvites]=useState<Invitation[]>([]);
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{
  let active=true;
  api.invitations().then(rows=>{if(active&&Array.isArray(rows))setInvites(rows);})
   .catch(()=>{if(active)setError(t.couldNotLoad);});
  return()=>{active=false;};
 },[]);
 async function answer(id:string,action:'accept'|'decline'){
  setBusy(true);setError('');
  try{
   await api.respond(id,action);if(action==='accept')countFunction('invitationAccepted');
   setInvites(rows=>rows.filter(i=>i.id!==id));
   await reload();
  }catch(e){setError(errorText(e,t.tryAgain));}
  finally{setBusy(false);}
 }
 if(!invites.length&&!error)return null;
 return <section className="card"><h2>{t.title}</h2>{invites.map(i=><div key={i.id}>
  <strong data-private="">{i.tripName}</strong> · {t.roles[i.role]??i.role} · {t.expires(deviceDate(i.expiresAt))}
  <div className="card-actions"><button className="text-button" disabled={busy} onClick={()=>answer(i.id,'accept')}>{t.accept}</button>
  <button className="text-button" disabled={busy} onClick={()=>answer(i.id,'decline')}>{t.decline}</button></div>
 </div>)}{error&&<p role="alert">{error}</p>}</section>;
}

/** Personal or shared device. An open trip is saved right away; without one the first trip opened is. */
export function DeviceSettings({view,onEnabled}:{view:TripView|null;onEnabled:()=>void}){
 const [enabled,setEnabled]=useState(trusted),[error,setError]=useState('');
 // Also turned on by the notice about unsent changes, on this same page.
 const now=trusted();useEffect(()=>setEnabled(now),[now]);
 useEffect(()=>{
  const update=()=>setEnabled(trusted());
  window.addEventListener('storage',update);
  return()=>window.removeEventListener('storage',update);
 },[]);
 async function change(on:boolean){
  try{
   if(on)await enableOffline(view);
   else await clearOffline(true);
   setEnabled(on);setError('');if(on)onEnabled();
  }catch(e){setError(errorText(e,t.couldNotUpdate));}
 }
 return <div className="settings-block first">
  <p id="device-kind">{enabled?t.personal:t.shared}</p>
  <label className="check-label"><input type="checkbox" aria-describedby="device-kind" checked={enabled} onChange={e=>void change(e.target.checked)}/>{t.allowOffline}</label>
  <p>{t.offlineHint}</p>
  {error&&<p role="alert">{error}</p>}</div>;
}
