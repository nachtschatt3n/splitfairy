import {rememberLanguage} from './language.js';
import type {Preference} from './i18n.js';
import {t as tr,locale} from './i18n.js';
import {useEffect,useState} from 'react';
import {api,type Invitation} from './api.js';
import {clearOffline,localDb,saveTrip,trusted,trustedKey,lastTripKey} from './offline.js';
import type {TripView} from '../../../packages/domain/src/model.js';

export function Invitations({reload}:{reload:()=>Promise<void>}){
 const [invites,setInvites]=useState<Invitation[]>([]);
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{
  let active=true;
  api.invitations().then(rows=>{if(active&&Array.isArray(rows))setInvites(rows);})
   .catch(()=>{if(active)setError(tr("Could not load invitations. Reconnect and refresh."));});
  return()=>{active=false;};
 },[]);
 async function answer(id:string,action:'accept'|'decline'){
  setBusy(true);setError('');
  try{
   await api.respond(id,action);
   setInvites(rows=>rows.filter(i=>i.id!==id));
   await reload();
  }catch(e){setError(e instanceof Error?e.message:tr("Refresh and try again."));}
  finally{setBusy(false);}
 }
 if(!invites.length&&!error)return null;
 return <section className="card"><h2>{tr("Trip invitations")}</h2>{invites.map(i=><div key={i.id}>
  <strong>{i.tripName}</strong> · {tr(i.role)} {tr("· expires")} {new Date(i.expiresAt).toLocaleDateString(locale())}
  <div className="card-actions"><button className="text-button" disabled={busy} onClick={()=>answer(i.id,'accept')}>{tr("Accept invitation")}</button>
  <button className="text-button" disabled={busy} onClick={()=>answer(i.id,'decline')}>{tr("Decline")}</button></div>
 </div>)}{error&&<p role="alert">{error}</p>}</section>;
}

export function DeviceSettings({view,preference}:{view:TripView;preference:Preference}){
 const [enabled,setEnabled]=useState(trusted),[error,setError]=useState('');
 useEffect(()=>{
  const update=()=>setEnabled(trusted());
  window.addEventListener('storage',update);
  return()=>window.removeEventListener('storage',update);
 },[]);
 async function change(on:boolean){
  try{
   if(on){
    const owner=localStorage.getItem(trustedKey);
    if(owner&&owner!==localDb.owner)throw new Error(tr("The active account changed. Reload this page."));
    const db=localDb;
    await saveTrip(view,true);
    if(db!==localDb||localStorage.getItem(trustedKey)!==owner)throw new Error(tr("The active account changed. Reload this page."));
    localStorage.setItem(trustedKey,db.owner);
    rememberLanguage(db.owner,preference);
    localStorage.setItem(lastTripKey(),view.trip.id);
   }else{
    await clearOffline(true);
   }
   setEnabled(on);setError('');
  }catch(e){setError(e instanceof Error?e.message:tr("Could not update this device."));}
 }
 return <div className="settings-block"><h3>{tr("This device")}</h3>
  <label className="check-label"><input type="checkbox" checked={enabled} onChange={e=>void change(e.target.checked)}/>{tr("Allow offline access on this personal device")}</label>
  <p>{tr("Leave off on shared devices. Switching off deletes saved receipt drafts. After a session expires, sign back in and enable this setting again to recover pending work. Saved trips stay accessible offline until you sign out or reconnect after access is removed.")}</p>
  {error&&<p role="alert">{error}</p>}</div>;
}
