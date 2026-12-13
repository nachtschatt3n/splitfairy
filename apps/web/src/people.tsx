import {t,locale} from './i18n.js';
import {ReviewExpense} from './conflicts.js';
import {AccessTokens} from './tokens.js';
import {settleStatus} from '../../../packages/domain/src/settle-status.js';
import {useEffect,useState,type FormEvent} from 'react';
import {ArrowRight,Copy,Link2,Mail,Pencil,Plus,Settings2,UserRound,Users} from 'lucide-react';
import {api,errorMessage} from './api.js';
import type {Command,Family,Member,Person,Trip,TripView,User} from '../../../packages/domain/src/model.js';
import {Button,Empty,Sheet,ThemePicker,WEIGHTS,fmt,uid,weightLabel,type Remove,type Save,getDisplay,type DisplaySettings,today} from './common.js';
import {DeviceSettings} from './access.js';
import {localDb,pendingFor,trusted} from './offline.js';

const NEW_FAMILY='__new',ON_OWN='__solo';
type PersonDraft={person?:Person;familyId:string};

function AccountBadge({person,members}:{person:Person;members:Member[]}){
 if(!members.length)return null;
 if(!person.email)return <span className="badge muted">{t('No account')}</span>;
 const member=members.find(m=>m.email===person.email);
 if(!member)return <span className="badge muted">{t('No access')}</span>;
 return member.joined?<span className="badge ok">{t('Member')}</span>:<span className="badge">{t('Invited')}</span>;
}

function PersonRow({person,members,canEdit,onEdit}:{person:Person;members:Member[];canEdit:boolean;onEdit:()=>void}){
 const body=<><span className="person-name"><strong>{person.name}</strong><small>{weightLabel(person.weight)}{person.email?` · ${person.email}`:''}</small></span><AccountBadge person={person} members={members}/>{canEdit&&<Pencil size={16} aria-hidden="true"/>}</>;
 return canEdit?<button type="button" className="person-row" onClick={onEdit} aria-label={t('Edit {name}',{name:person.name})}>{body}</button>:<div className="person-row">{body}</div>;
}

function PersonSheet({trip,draft,save,remove,busy,onClose}:{trip:Trip;draft:PersonDraft;save:Save;remove:Remove;busy:boolean;onClose:()=>void}){
 const editing=draft.person,oldFamily=trip.families.find(f=>f.id===editing?.familyId);
 const [name,setName]=useState(editing?.name??''),[weight,setWeight]=useState(String(editing?.weight??1)),[email,setEmail]=useState(editing?.email??'');
 const [target,setTarget]=useState(oldFamily?.solo?ON_OWN:draft.familyId||(trip.families.some(f=>!f.solo)?trip.families.find(f=>!f.solo)!.id:NEW_FAMILY));
 const [familyName,setFamilyName]=useState(''),[error,setError]=useState('');
 const groups=trip.families.filter(f=>!f.solo);
 const submit=async(e:FormEvent)=>{
  e.preventDefault();setError('');
  const clean=name.trim();if(!clean){setError(t('Give the person a name.'));return;}
  let familyId=target;
  // Commands replay in order, so the new wallet exists before the person who joins it.
  if(target===NEW_FAMILY){if(!familyName.trim()){setError(t('Name the new family.'));return;}familyId=uid();if(!await save('family',{id:familyId,name:familyName.trim(),solo:false,version:0}))return;}
  else if(target===ON_OWN){
   if(oldFamily?.solo){familyId=oldFamily.id;if(oldFamily.name!==clean)if(!await save('family',{...oldFamily,name:clean},oldFamily))return;}
   else{familyId=uid();if(!await save('family',{id:familyId,name:clean,solo:true,version:0}))return;}
  }
  if(!await save('person',{id:editing?.id??uid(),name:clean,familyId,weight:Number(weight),email:email.trim(),version:editing?.version??0},editing))return;
  // Someone who leaves their own wallet does not leave an empty one behind.
  if(oldFamily?.solo&&familyId!==oldFamily.id)await remove('family',oldFamily);
  onClose();
 };
 const inExpenses=editing?trip.expenses.filter(x=>!x.allocations||x.allocations.some(a=>a.personId===editing.id)).length:0;
 const del=async()=>{
  if(!editing)return;
  if(trip.legs?.some(leg=>leg.people.includes(editing.id))||trip.stays?.some(stay=>stay.guests?.some(p=>p.id===editing.id))){
   setError(t('Remove this person from travel and stays before removing them from the trip.'));return;
  }
  if(!window.confirm(t('Remove {name} from the trip? They are also taken off planned meals and activities.',{name:editing.name})))return;
  // Take them off every plan first; the queue replays these before the removal.
  try{
   for(const ev of trip.events.filter(x=>x.participants.some(p=>p.id===editing.id)))await save('event',{...ev,participants:ev.participants.filter(p=>p.id!==editing.id)},ev,{requireSuccess:true});
  }catch(error){setError(error instanceof Error?error.message:t('Could not update the plans.'));return;}
  if(!await remove('person',editing))return;if(oldFamily?.solo)await remove('family',oldFamily);onClose();
 };
 const weightOptions=WEIGHTS.some(([v])=>v===weight)?WEIGHTS:[...WEIGHTS,[weight,t('Custom · {weight}',{weight})] as [string,string]];
 return <Sheet title={editing?t('Edit {name}',{name:editing.name}):t('Add a person')} eyebrow={t('People')} onClose={onClose}>
  <form className="form-stack" onSubmit={submit}>
   <label>{t('Name')}<input value={name} onChange={e=>setName(e.target.value)} placeholder={t('First name')} autoFocus required/></label>
   <label>{t('Share of costs')}<select value={weight} onChange={e=>setWeight(e.target.value)}>{weightOptions.map(([v,l])=><option key={v} value={v}>{t(l)}</option>)}</select></label>
   <label>{t('Belongs to')}<select value={target} onChange={e=>setTarget(e.target.value)}>
    {groups.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
    <option value={NEW_FAMILY}>{t('A new family…')}</option>
    <option value={ON_OWN}>{t('On their own')}</option>
   </select></label>
   {target===NEW_FAMILY&&<label>{t('Family name')}<input value={familyName} onChange={e=>setFamilyName(e.target.value)} placeholder={t('The Millers')}/></label>}
   <p className="helper">{target===ON_OWN?t('They settle up on their own, like a family of one.'):t('A family shares one wallet: its members’ costs are settled together.')}</p>
   <label>{t('Email (optional)')}<input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder={t('name@example.com')} autoComplete="off"/></label>
   <p className="helper">{t('Adding an email does not invite anyone. Grant access separately in Access & invitations.')}</p>
   {error&&<p className="form-error" role="alert">{error}</p>}
   <Button type="submit" disabled={busy}>{editing?t('Save changes'):t('Add person')} <ArrowRight size={17}/></Button>
   {editing&&(inExpenses?<p className="helper">{t(inExpenses===1?'{name} is part of {count} expense, so they stay on the trip. Void or edit it to remove them.':'{name} is part of {count} expenses, so they stay on the trip. Void or edit those to remove them.',{name:editing.name,count:inExpenses})}</p>:<Button kind="delete" onClick={()=>void del()} disabled={busy}>{t('Remove from trip')}</Button>)}
  </form>
 </Sheet>;
}

function FamilySheet({family,save,remove,busy,onClose,trip}:{family?:Family;save:Save;remove:Remove;busy:boolean;onClose:()=>void;trip:Trip}){
 const [name,setName]=useState(family?.name??'');
 const empty=!!family&&!trip.people.some(p=>p.familyId===family.id);
 return <Sheet title={family?t('Edit {name}',{name:family.name}):t('Add a family')} eyebrow={t('People')} onClose={onClose}>
  <form className="form-stack" onSubmit={async e=>{e.preventDefault();if(!name.trim())return;if(!await save('family',family?{...family,name:name.trim()}:{id:uid(),name:name.trim(),solo:false,version:0},family))return;onClose();}}>
   <label>{t('Family name')}<input value={name} onChange={e=>setName(e.target.value)} placeholder={t('The Millers')} autoFocus required/></label>
   <p className="helper">{t('Add the people after creating the family. Costs are settled per family.')}</p>
   <Button type="submit" disabled={busy}>{family?t('Save'):t('Add family')} <ArrowRight size={17}/></Button>
   {family&&(empty?<Button kind="delete" onClick={async()=>{if(!window.confirm(t('Delete {name}?',{name:family.name})))return;if(!await remove('family',family))return;onClose();}} disabled={busy}>{t('Delete family')}</Button>:<p className="helper">{t('To delete this family, move or remove its people first.')}</p>)}
  </form>
 </Sheet>;
}

function TripSheet({trip,save,busy,onClose,onDeleted,onMessage}:{trip:Trip;save:Save;busy:boolean;onClose:()=>void;onDeleted:()=>void;onMessage:(m:string)=>void}){
 const settlement=settleStatus(trip,today()),openRepayments=settlement.transfers.length;
 const [name,setName]=useState(trip.name),[start,setStart]=useState(trip.start),[end,setEnd]=useState(trip.end),[theme,setTheme]=useState<string>(trip.theme??'classic'),[error,setError]=useState('');
 const outside=trip.events.filter(e=>e.date<start||e.date>end).length;
 const hasMoney=trip.expenses.length>0||trip.payments.length>0;
 return <Sheet title={t('Trip settings')} eyebrow={trip.name} onClose={onClose}>
  <form className="form-stack" onSubmit={async e=>{e.preventDefault();if(end<start){setError(t('The last day must be on or after the first day.'));return;}if(!await save('trip',{name:name.trim()||trip.name,start,end,theme},trip))return;onClose();}}>
   <label>{t('Trip name')}<input value={name} onChange={e=>setName(e.target.value)} required/></label>
   <div className="form-row"><label>{t('First day')}<input type="date" value={start} onChange={e=>setStart(e.target.value)} required/></label><label>{t('Last day')}<input type="date" value={end} onChange={e=>setEnd(e.target.value)} required/></label></div>
   <p className="helper">{t('Trip currency is')} {trip.currency??'EUR'}.</p>
   <ThemePicker value={theme} onChange={setTheme} name="trip-theme"/>
   {outside>0&&<p className="helper">{t(outside===1?'{count} plan falls outside these dates. It stays on the trip; move it in the plan if needed.':'{count} plans fall outside these dates. They stay on the trip; move them in the plan if needed.',{count:outside})}</p>}
   {error&&<p className="form-error" role="alert">{error}</p>}
   <Button type="submit" disabled={busy}>{t('Save trip')} <ArrowRight size={17}/></Button>
  </form>
  <div className="settings-block">
   <h3>{trip.archived?t('Archived'):t('Archive')}</h3>
   <p>{trip.archived?t('This trip is read-only. Unarchive it to make changes again.'):t('When the trip is over and settled, archive it. It becomes read-only and stays in everyone’s history.')}</p>
   {!trip.archived&&!settlement.valid?<p role="alert">{t('Review the ledger before archiving.')}</p>:!trip.archived&&openRepayments>0?<p className="helper">{t(openRepayments===1?'Settle up first: {count} repayment is still open. A trip can be archived once everyone is square.':'Settle up first: {count} repayments are still open. A trip can be archived once everyone is square.',{count:openRepayments})}</p>
    :<Button kind="secondary" disabled={busy} onClick={async()=>{if(!await save('trip',{archived:!trip.archived},trip))return;onClose();}}>{trip.archived?t('Unarchive trip'):t('Archive trip')}</Button>}
   <label className="check-label"><input type="checkbox" checked={!trip.remindersOff} disabled={busy} onChange={e=>void save('trip',{reminders:e.target.checked},trip)}/> {t('Weekly settle-up reminders by email after the trip, until everyone is square')}</label>
  </div>
  <div className="settings-block">
   <h3>{t('Delete trip')}</h3>
   {hasMoney?<p>{t('Trips with expenses or repayments can only be archived, so nobody loses the record of who paid what.')}</p>
    :<><p>{t('Removes the trip, its plans and shopping list for everyone. This cannot be undone.')}</p><Button kind="delete" disabled={busy} onClick={async()=>{if(!window.confirm(t('Delete {name} for everyone? This cannot be undone.',{name:trip.name})))return;try{await api.deleteTrip(trip.id);onDeleted();}catch(error){onMessage(error instanceof Error?error.message:t('Could not delete the trip'));}}}>{t('Delete trip')}</Button></>}
  </div>
 </Sheet>;
}

/** Admin only: a single-use sign-in link to copy into a chat or message. */
function MagicLinkTool({trip}:{trip:Trip}){
 const people=trip.people.filter(p=>p.email);
 const [email,setEmail]=useState(people[0]?.email??''),[valid,setValid]=useState<'1h'|'24h'|'7d'>('24h');
 const [link,setLink]=useState<{url:string;email:string;expires:string}|null>(null),[error,setError]=useState(''),[copied,setCopied]=useState(false);
 const create=async(e:FormEvent)=>{e.preventDefault();setError('');setLink(null);try{setLink(await api.createMagicLink(email.trim(),valid));}catch(err){setError(err instanceof Error?err.message:t('Could not create the link'));}};
 const copy=async()=>{if(!link)return;try{await navigator.clipboard.writeText(link.url);setCopied(true);setTimeout(()=>setCopied(false),2500);}catch{/* select it by hand */}};
 return <div className="settings-block magic-block"><span className="eyebrow">{t('Sign-in link (admin)')}</span>
  <p>{t('For someone whose sign-in email does not arrive: create a link and send it yourself. It signs them in once, then stops working.')}</p>
  <form className="token-form" onSubmit={create}>
   <label>{t('For')}<input list="magic-people" type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder={t('name@example.com')} required/></label>
   <datalist id="magic-people">{people.map(p=><option key={p.id} value={p.email}>{p.name}</option>)}</datalist>
   <label>{t('Valid for')}<select value={valid} onChange={e=>setValid(e.target.value as typeof valid)}><option value="1h">{t('1 hour')}</option><option value="24h">{t('24 hours')}</option><option value="7d">{t('7 days')}</option></select></label>
   <Button type="submit"><Link2 size={16}/> {t('Create link')}</Button>
  </form>
  {link&&<div className="token-fresh" role="status"><strong>{t('Sign-in link for')} {link.email}</strong>
   <div className="token-value"><code>{link.url}</code><Button kind="secondary" onClick={()=>void copy()}><Copy size={15}/> {copied?t('Copied'):t('Copy')}</Button></div>
   <p className="helper">{t('Works once, until')} {new Date(link.expires).toLocaleString(locale(),{dateStyle:'medium',timeStyle:'short'})}{t('. Anyone with the link can sign in as')} {link.email}{t(', so send it only to them. A new link replaces this one.')}</p></div>}
  {error&&<p className="form-error" role="alert">{error}</p>}
 </div>;
}

/** Admin only: whether anyone may sign up, or only people who are in a trip. */
function SignupSetting({onChange}:{onChange?:(open:boolean)=>void}){
 const [open,setOpen]=useState<boolean|null>(null),[error,setError]=useState('');
 useEffect(()=>{api.adminSettings().then(s=>setOpen(s.signupOpen)).catch(()=>setError(t('Needs a connection.')));},[]);
 const change=async(next:boolean)=>{setError('');try{const s=await api.setAdminSettings({signupOpen:next});setOpen(s.signupOpen);onChange?.(s.signupOpen);}catch(err){setError(err instanceof Error?err.message:t('Could not save'));}};
 return <div className="settings-block"><span className="eyebrow">{t('Sign-up (admin)')}</span>
  <label className="check-label"><input type="checkbox" checked={!!open} disabled={open===null} onChange={e=>void change(e.target.checked)}/> {t('Anyone can sign up with their email address')}</label>
  <p className="helper">{open?t('New people can create an account with an email code and start their own trips.'):t('Off: only you and people who are in a trip can sign in: someone explicitly invited by an organizer.')}</p>
  {error&&<p className="form-error" role="alert">{error}</p>}
 </div>;
}

export function People({languagePicker,onSignupChange,onDisplay,trip,view,user,onRename,onLogout,save,remove,onInvite,pending,selected,onRefresh,onTripDeleted,onMessage,busy,describeActivity}:{languagePicker?:React.ReactNode;onSignupChange?:(open:boolean)=>void;onDisplay:(next:DisplaySettings)=>void;trip:Trip;view:TripView;user:User|null|undefined;onRename:()=>void;onLogout:()=>void;save:Save;remove:Remove;onInvite:()=>void;pending:number;selected:string;onRefresh:()=>void;onTripDeleted:()=>void;onMessage:(m:string)=>void;busy:boolean;describeActivity:(s:string)=>string}){
 const [tripSheet,setTripSheet]=useState(false);
 const memberAction=async(work:()=>Promise<unknown>,done:string)=>{try{await work();onMessage(done);onRefresh();}catch(error){onMessage(error instanceof Error?error.message:t('That did not work'));}};
 const organizer=view.role==='organizer',members=view.members??[];
 const [personDraft,setPersonDraft]=useState<PersonDraft|null>(null),[familySheet,setFamilySheet]=useState<{family?:Family}|null>(null);
 const [queued,setQueued]=useState<{id:string;command:Command;state:string;error?:string}[]>([]);
 const [failedPhotos,setFailedPhotos]=useState<{id:string;error?:string}[]>([]);
 useEffect(()=>{
  let active=true;
  pendingFor(selected).then(items=>{if(active)setQueued(items);});
  if(trusted())localDb.photos.where('tripId').equals(selected).toArray().then(items=>{if(active)setFailedPhotos(items.filter(i=>i.error));});
  return()=>{active=false;};
 },[selected,pending,view]);
 const families=trip.families.filter(f=>!f.solo),solo=trip.families.filter(f=>f.solo);
 return <>
  <section className="card">
   <div className="card-head"><div><span className="eyebrow">{t('Shared wallets')}</span><h2>{t('Families & people')}</h2></div>
    {organizer&&<div className="card-actions"><Button kind="secondary" onClick={()=>setFamilySheet({})}><Users size={16}/> {t('Add family')}</Button><Button kind="secondary" onClick={()=>setPersonDraft({familyId:''})}><Plus size={16}/> {t('Add person')}</Button></div>}
   </div>
   {!trip.families.length&&<Empty icon={<Users/>} heading={t('Who is coming?')} body={organizer?t('Add a family, then its people, or add someone travelling on their own.'):t('The organizer has not added anyone yet.')}/>}
   {families.map(f=>{const people=trip.people.filter(p=>p.familyId===f.id);return <div className="family-block" key={f.id}>
    <div className="family-title"><span className="avatar">{f.name.slice(0,1).toUpperCase()}</span><div><strong>{f.name}</strong><small>{people.length} {people.length===1?t('person'):t('people')}</small></div>
     {organizer&&<button type="button" className="icon-button subtle" aria-label={t('Edit {name}',{name:f.name})} onClick={()=>setFamilySheet({family:f})}><Pencil size={16}/></button>}</div>
    {people.map(p=><PersonRow key={p.id} person={p} members={members} canEdit={organizer} onEdit={()=>setPersonDraft({person:p,familyId:p.familyId})}/>)}
    {organizer&&<button type="button" className="text-button add-to-family" onClick={()=>setPersonDraft({familyId:f.id})}><Plus size={16}/> {t('Add person to')} {f.name}</button>}
   </div>;})}
   {solo.length>0&&<div className="family-block"><div className="family-title"><span className="avatar"><UserRound size={18}/></span><div><strong>{t('On their own')}</strong><small>{t('Each settles up separately')}</small></div></div>
    {solo.flatMap(f=>trip.people.filter(p=>p.familyId===f.id)).map(p=><PersonRow key={p.id} person={p} members={members} canEdit={organizer} onEdit={()=>setPersonDraft({person:p,familyId:p.familyId})}/>)}
   </div>}
  </section>
  <div className="two-column people-lower">
   <section className="card">
    <div className="card-head"><div><span className="eyebrow">{t('Private trip')}</span><h2>{t('Access & invitations')}</h2></div></div>
    <p className="helper">{t('Only accepted invitations grant access. Viewers can read this trip. Members can add expenses. Organizers manage people and access.')}</p>
    {members.map(m=>{const person=trip.people.find(p=>p.email===m.email);const self=m.email===user?.email;return <div className="member-row" key={m.email}>
     <span className="list-icon"><Mail size={18}/></span>
     <div><strong>{person?.name??m.email}</strong><small>{person?`${m.email} · `:''}{m.role==='organizer'?t('Organizer'):m.role==='viewer'?t('Viewer'):t('Member')} · {m.joined?t('accepted'):t('invited')}{self?t(' · you'):''}</small></div>
     {organizer&&!self&&<div className="member-actions">
      <button type="button" className="text-button" onClick={()=>void memberAction(()=>api.setRole(trip.id,m.email,m.role==='organizer'?'member':'organizer'),t('{name} is now {role}.',{name:person?.name??m.email,role:m.role==='organizer'?t('a member'):t('an organizer')}))}>{m.role==='organizer'?t('Make member'):t('Make organizer')}</button>
      {m.role!=='organizer'&&<button type="button" className="text-button" onClick={()=>void memberAction(()=>api.setRole(trip.id,m.email,m.role==='viewer'?'member':'viewer'),t('Access updated.'))}>{m.role==='viewer'?t('Make member'):t('Make viewer')}</button>}
      <button type="button" className="text-button" onClick={()=>{if(window.confirm(t('Remove {email}\'s access to this trip? Their person entry stays.',{email:m.email})))void memberAction(()=>api.removeMember(trip.id,m.email),t('Access removed.'));}}>{t('Remove access')}</button>
     </div>}
    </div>;})}
    {organizer&&<Button kind="ghost" onClick={onInvite}><Mail size={17}/> {t('Invite someone')}</Button>}
    {organizer&&<div className="settings-block"><span className="eyebrow">{t('Trip settings')}</span><h3>{trip.name}{trip.archived?t(' · archived'):''}</h3><p>{fmt(trip.start)} – {fmt(trip.end)}</p><Button kind="secondary" onClick={()=>setTripSheet(true)}><Settings2 size={16}/> {t('Edit trip')}</Button></div>}
    {languagePicker&&<div className="settings-block"><span className="eyebrow">{t("Language")}</span>{languagePicker}</div>}
    <div className="settings-block display-block"><span className="eyebrow">{t('Display on this device')}</span>
     <div className="form-stack"><div className="form-row">
      <label>{t('Dates')}<select value={getDisplay().date} onChange={e=>onDisplay({...getDisplay(),date:e.target.value as DisplaySettings['date']})}><option value="dmy">{t('DD.MM.YY (03.10.26)')}</option><option value="written">{t('Written (Sat 3 Oct)')}</option><option value="iso">{t('YYYY-MM-DD (2026-10-03)')}</option></select></label>
      <label>{t('Times')}<select value={getDisplay().time} onChange={e=>onDisplay({...getDisplay(),time:e.target.value as DisplaySettings['time']})}><option value="24h">{t('24-hour (20:30)')}</option><option value="12h">{t('12-hour (8:30 pm)')}</option></select></label>
     </div></div></div>
    {user?.admin&&<UsagePanel key={user.id} accountId={user.id}/>}
    {user?.admin&&<SignupSetting onChange={onSignupChange}/>}
    {user?.admin&&<MagicLinkTool trip={trip}/>}
    <AccessTokens/>
    <div className="settings-block account-block"><span className="eyebrow">{t('Your account')}</span><div className="account-row"><span><strong>{user?.name}</strong> · {user?.email??'—'}</span><span className="account-actions"><button className="text-button" onClick={onRename}>{t('Change name')}</button><button className="text-button" onClick={onLogout}>{t('Sign out')}</button></span></div></div>
   </section>
   <section className="card">
    <DeviceSettings view={view} preference={user?.language??null}/><div className="settings-block first"><span className="eyebrow">{t('Sync & history')}</span><h3>{pending?t(pending===1?'{count} change waiting':'{count} changes waiting',{count:pending}):t('Everything is up to date')}</h3><p>{t('Edits saved offline sync when this app is open and connected.')}</p>
     {failedPhotos.map(photo=><div key={photo.id} className="conflict">
      <strong>{t('Receipt upload failed')}</strong><span>{photo.error&&errorMessage(photo.error)}</span>
      <button className="text-button" onClick={async()=>{await localDb.photos.update(photo.id,{error:undefined});onRefresh();}}>{t('Retry upload')}</button>
      <button className="text-button" onClick={async()=>{if(confirm(t('Discard this receipt photo?'))){await localDb.photos.delete(photo.id);onRefresh();}}}>{t('Discard photo')}</button>
     </div>)}
     {queued.filter(q=>q.state!=='pending').map(q=><div className="conflict" key={q.id}><strong>{q.state==='conflict'?t('Your {entity} change clashed with a newer edit',{entity:t(q.command.entity)}):t('Your {entity} change was not accepted',{entity:t(q.command.entity)})}</strong><span>{q.error&&errorMessage(q.error)}</span>
      <ReviewExpense command={q.command} trip={trip} refresh={onRefresh}/>
      <details><summary>{t('Review my change')}</summary><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(q.command.value,null,2)}</pre></details>
      <button className="text-button" onClick={async()=>{await localDb.outbox.update(q.id,{state:'pending',error:undefined});onRefresh();}}>{t('Retry unchanged')}</button>
      <button className="text-button" onClick={async()=>{if(confirm(t('Discard this change permanently?'))){await localDb.outbox.delete(q.id);onRefresh();}}}>{t('Discard my local change')}</button></div>)}
     <Button kind="ghost" onClick={onRefresh}>{t('Check for updates')} <ArrowRight size={16}/></Button></div>
    <div className="settings-block"><span className="eyebrow">{t('Activity')}</span>{trip.activity.slice(0,8).map(a=><div className="activity-row" key={a.id}><strong>{a.actor}</strong> {describeActivity(a.description)} <small>{fmt(a.at.slice(0,10))}</small></div>)}</div>
   </section>
  </div>
  {personDraft&&<PersonSheet trip={trip} draft={personDraft} save={save} remove={remove} busy={busy} onClose={()=>setPersonDraft(null)}/>}
  {tripSheet&&<TripSheet trip={trip} save={save} busy={busy} onClose={()=>setTripSheet(false)} onDeleted={onTripDeleted} onMessage={onMessage}/>}
  {familySheet&&<FamilySheet trip={trip} family={familySheet.family} save={save} remove={remove} busy={busy} onClose={()=>setFamilySheet(null)}/>}
 </>;
}

function UsagePanel({accountId}:{accountId:string}){
 const [usage,setUsage]=useState<Awaited<ReturnType<typeof api.adminUsage>>|null>(null);
 const [busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
 const load=async()=>{
  setUsage(null);setBusy(true);setFailed(false);
  try{setUsage(await api.adminUsage(accountId));}
  catch{setFailed(true);}
  finally{setBusy(false);}
 };
 return <section className="settings-block" aria-labelledby="usage-title">
  <h3 id="usage-title">{t('Usage analytics (admin)')}</h3>
  <p>{t('Totals across all trips for the last 30 days, including today (UTC). No individual activity is shown.')}</p>
  <div aria-live="polite">
   {usage&&<dl className="facts">
    <div><dt>{t('Trips created')}</dt><dd>{usage.trips}</dd></div>
    <div><dt>{t('Invitations accepted')}</dt><dd>{usage.invitations}</dd></div>
    <div><dt>{t('Expenses added, including drafts')}</dt><dd>{usage.expenses}</dd></div>
    <div><dt>{t('Receipts uploaded')}</dt><dd>{usage.receipts}</dd></div>
   </dl>}
  </div>
  {failed&&<p role="alert">{t('Couldn’t load usage. Check your connection and admin access.')}</p>}
  <Button kind="ghost" disabled={busy} onClick={()=>void load()}>{busy?t('Loading usage…'):usage?t('Refresh usage'):t('Show usage')}</Button>
 </section>;
}
