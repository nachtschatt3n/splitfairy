import {RefusedChange} from './conflicts.js';
import {AccessTokens} from './tokens.js';
import {settleStatus} from '../../../packages/domain/src/settle-status.js';
import {useEffect,useState,type FormEvent} from 'react';
import {ArrowRight,Copy,Link2,Mail,Pencil,Plus,Settings2,UserRound,Users} from 'lucide-react';
import {api} from './api.js';
import {CURRENCIES,rate,type Family,type Member,type Person,type Trip,type TripView,type User} from '../../../packages/domain/src/model.js';
import {Button,Empty,Sheet,ThemePicker,WEIGHTS,fmt,uid,weightLabel,type Remove,type Save,getDisplay,type DisplaySettings,today} from './common.js';
import {DeviceSettings} from './access.js';
import {builtBy,builtLike} from './overlay.js';
import {cachedTrip,localDb,pendingFor,trusted,type Pending} from './offline.js';

const NEW_FAMILY='__new',ON_OWN='__solo';
type PersonDraft={person?:Person;familyId:string};

function AccountBadge({person,members}:{person:Person;members:Member[]}){
 if(!members.length)return null;
 if(!person.email)return <span className="badge muted">No account</span>;
 const member=members.find(m=>m.email===person.email);
 if(!member)return <span className="badge muted">No access</span>;
 return member.joined?<span className="badge ok">Member</span>:<span className="badge">Invited</span>;
}

function PersonRow({person,members,canEdit,onEdit}:{person:Person;members:Member[];canEdit:boolean;onEdit:()=>void}){
 const body=<><span className="person-name"><strong>{person.name}</strong><small>{weightLabel(person.weight)}{person.email?` · ${person.email}`:''}</small></span><AccountBadge person={person} members={members}/>{canEdit&&<Pencil size={16} aria-hidden="true"/>}</>;
 return canEdit?<button type="button" className="person-row" onClick={onEdit} aria-label={`Edit ${person.name}`}>{body}</button>:<div className="person-row">{body}</div>;
}

function PersonSheet({trip,draft,save,remove,busy,onClose}:{trip:Trip;draft:PersonDraft;save:Save;remove:Remove;busy:boolean;onClose:()=>void}){
 const editing=draft.person;
 // As it was when the form opened, like the person.
 const [oldFamily]=useState(()=>trip.families.find(f=>f.id===editing?.familyId));
 const [name,setName]=useState(editing?.name??''),[weight,setWeight]=useState(String(editing?.weight??1)),[email,setEmail]=useState(editing?.email??'');
 const [target,setTarget]=useState(oldFamily?.solo?ON_OWN:draft.familyId||(trip.families.some(f=>!f.solo)?trip.families.find(f=>!f.solo)!.id:NEW_FAMILY));
 const [familyName,setFamilyName]=useState(''),[error,setError]=useState('');
 const groups=trip.families.filter(f=>!f.solo);
 const submit=async(e:FormEvent)=>{
  e.preventDefault();setError('');
  const clean=name.trim();if(!clean){setError('Give the person a name.');return;}
  let familyId=target;
  // Commands replay in order, so the new wallet exists before the person who joins it.
  if(target===NEW_FAMILY){if(!familyName.trim()){setError('Name the new family.');return;}familyId=uid();if(!await save('family',{id:familyId,name:familyName.trim(),solo:false,version:0}))return;}
  else if(target===ON_OWN){
   if(oldFamily?.solo){familyId=oldFamily.id;if(clean!==editing?.name&&clean!==oldFamily.name)if(!await save('family',{...oldFamily,name:clean},oldFamily))return;}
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
   setError('Remove this person from travel and stays before removing them from the trip.');return;
  }
  if(!window.confirm(`Remove ${editing.name} from the trip? They are also taken off planned meals and activities.`))return;
  // Take them off every plan first; the queue replays these before the removal.
  try{
   for(const ev of trip.events.filter(x=>x.participants.some(p=>p.id===editing.id)))await save('event',{...ev,participants:ev.participants.filter(p=>p.id!==editing.id)},ev,{requireSuccess:true});
  }catch(error){setError(error instanceof Error?error.message:'Could not update the plans.');return;}
  if(!await remove('person',editing))return;if(oldFamily?.solo)await remove('family',oldFamily);onClose();
 };
 const weightOptions=WEIGHTS.some(([v])=>v===weight)?WEIGHTS:[...WEIGHTS,[weight,`Custom · ${weight}`] as [string,string]];
 return <Sheet title={editing?`Edit ${editing.name}`:'Add a person'} eyebrow="People" onClose={onClose}>
  <form className="form-stack" onSubmit={submit}>
   <label>Name<input value={name} onChange={e=>setName(e.target.value)} placeholder="First name" autoFocus required/></label>
   <label>Share of costs<select value={weight} onChange={e=>setWeight(e.target.value)}>{weightOptions.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
   <label>Belongs to<select value={target} onChange={e=>setTarget(e.target.value)}>
    {groups.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
    <option value={NEW_FAMILY}>A new family…</option>
    <option value={ON_OWN}>On their own</option>
   </select></label>
   {target===NEW_FAMILY&&<label>Family name<input value={familyName} onChange={e=>setFamilyName(e.target.value)} placeholder="The Millers"/></label>}
   <p className="helper">{target===ON_OWN?'They settle up on their own, like a family of one.':'A family shares one wallet: its members’ costs are settled together.'}</p>
   <label>Email (optional)<input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com" autoComplete="off"/></label>
   <p className="helper">Adding an email does not invite anyone. Grant access separately in Access &amp; invitations.</p>
   {error&&<p className="form-error" role="alert">{error}</p>}
   <Button type="submit" disabled={busy}>{editing?'Save changes':'Add person'} <ArrowRight size={17}/></Button>
   {editing&&(inExpenses?<p className="helper">{editing.name} is part of {inExpenses} expense{inExpenses===1?'':'s'}, so they stay on the trip. Void or edit {inExpenses===1?'it':'those'} to remove them.</p>:<Button kind="delete" onClick={()=>void del()} disabled={busy}>Remove from trip</Button>)}
  </form>
 </Sheet>;
}

function FamilySheet({family,save,remove,busy,onClose,trip}:{family?:Family;save:Save;remove:Remove;busy:boolean;onClose:()=>void;trip:Trip}){
 const [name,setName]=useState(family?.name??'');
 const empty=!!family&&!trip.people.some(p=>p.familyId===family.id);
 return <Sheet title={family?`Edit ${family.name}`:'Add a family'} eyebrow="People" onClose={onClose}>
  <form className="form-stack" onSubmit={async e=>{e.preventDefault();if(!name.trim())return;if(!await save('family',family?{...family,name:name.trim()}:{id:uid(),name:name.trim(),solo:false,version:0},family))return;onClose();}}>
   <label>Family name<input value={name} onChange={e=>setName(e.target.value)} placeholder="The Millers" autoFocus required/></label>
   <p className="helper">Add the people after creating the family. Costs are settled per family.</p>
   <Button type="submit" disabled={busy}>{family?'Save':'Add family'} <ArrowRight size={17}/></Button>
   {family&&(empty?<Button kind="delete" onClick={async()=>{if(!window.confirm(`Delete ${family.name}?`))return;if(!await remove('family',family))return;onClose();}} disabled={busy}>Delete family</Button>:<p className="helper">To delete this family, move or remove its people first.</p>)}
  </form>
 </Sheet>;
}

type TripSettings={name:string;start:string;end:string;theme:string;foreignRate:number|null};
const settingsOf=(trip:Trip):TripSettings=>({name:trip.name,start:trip.start,end:trip.end,theme:trip.theme??'classic',foreignRate:trip.foreignRate??null});
/**
 * What saving a trip form sends: only the settings changed in it, so the others stay as they are by now.
 * If someone else changed one of the same settings since the form opened, the edit goes out against the
 * version it was made on. The server refuses that, and the two are compared instead of one being lost.
 */
function tripEdit(opened:Trip,trip:Trip,form:Partial<TripSettings>){
 const was=settingsOf(opened),now=settingsOf(trip),keys=Object.keys(form) as (keyof TripSettings)[];
 const differing=keys.filter(key=>form[key]!==now[key]);let changed=differing.filter(key=>form[key]!==was[key]);
 // The form opened on a change of this device that was still waiting. If that was refused, saving the form asks for it again.
 if(!changed.length&&builtBy(opened))changed=differing;
 const clash=changed.some(key=>now[key]!==was[key]);
 return {value:Object.fromEntries(changed.map(key=>[key,form[key]])),base:builtLike({version:(clash?opened:trip).version},opened),any:changed.length>0};
}

function TripSheet({trip,save,busy,onClose,onDeleted,onMessage}:{trip:Trip;save:Save;busy:boolean;onClose:()=>void;onDeleted:()=>void;onMessage:(m:string)=>void}){
 const settlement=settleStatus(trip,today()),openRepayments=settlement.transfers.length;
 const [name,setName]=useState(trip.name),[start,setStart]=useState(trip.start),[end,setEnd]=useState(trip.end),[theme,setTheme]=useState<string>(trip.theme??'classic'),[error,setError]=useState('');
 const tripCurrency=trip.currency??'EUR';
 // Every currency but the trip's own, by name: the one trip rate applies to whatever is not settled in.
 const otherCurrency=CURRENCIES.filter(c=>c!==tripCurrency).join(' or ');
 // Until someone types here, the field shows the trip's rate as it is now, and saving it does nothing.
 const [typedRate,setTypedRate]=useState<{text:string;opened:Trip}|null>(null),[rateError,setRateError]=useState('');
 const foreignRate=typedRate?.text??(trip.foreignRate?String(trip.foreignRate):'');
 const [opened]=useState(trip);
 const submit=async(e:FormEvent)=>{
  e.preventDefault();setError('');
  if(end<start){setError('The last day must be on or after the first day.');return;}
  const edit=tripEdit(opened,trip,{name:name.trim()||opened.name,start,end,theme}),dates={start:trip.start,end:trip.end,...edit.value};
  if(dates.end<dates.start){setError(`Someone changed the dates meanwhile. The ${'end' in edit.value?`first day is now ${fmt(trip.start)}`:`last day is now ${fmt(trip.end)}`}, so these dates do not fit together. Close this and open it again.`);return;}
  if(edit.any&&!await save('trip',edit.value,edit.base))return;
  onClose();
 };
 const submitRate=async(e:FormEvent)=>{
  e.preventDefault();setRateError('');
  if(!typedRate)return;
  const text=foreignRate.trim().replace(',','.'),value=text?Number(text):null;
  if(value!==null&&!rate.safeParse(value).success){setRateError(`Enter how many ${tripCurrency} one ${otherCurrency} is worth, for example 0.92.`);return;}
  const edit=tripEdit(typedRate.opened,trip,{foreignRate:value});
  if(edit.any&&!await save('trip',edit.value,edit.base))return;
  setTypedRate(null);
 };
 const outside=trip.events.filter(e=>e.date<start||e.date>end).length;
 const hasMoney=trip.expenses.length>0||trip.payments.length>0;
 return <Sheet title="Trip settings" eyebrow={trip.name} onClose={onClose}>
  <form className="form-stack" onSubmit={submit}>
   <label>Trip name<input value={name} onChange={e=>setName(e.target.value)} required/></label>
   <div className="form-row"><label>First day<input type="date" value={start} onChange={e=>setStart(e.target.value)} required/></label><label>Last day<input type="date" value={end} onChange={e=>setEnd(e.target.value)} required/></label></div>
   <p className="helper">Everything is settled in {tripCurrency}, fixed when the trip was created.</p>
   <ThemePicker value={theme} onChange={setTheme} name="trip-theme"/>
   {outside>0&&<p className="helper">{outside} plan{outside===1?' falls':'s fall'} outside these dates. {outside===1?'It stays':'They stay'} on the trip; move {outside===1?'it':'them'} in the plan if needed.</p>}
   {error&&<p className="form-error" role="alert">{error}</p>}
   <Button type="submit" disabled={busy}>Save trip <ArrowRight size={17}/></Button>
  </form>
  <div className="settings-block">
   <h3>Paying in {otherCurrency}</h3>
   <p>Expenses can be entered in {otherCurrency} and are converted into {tripCurrency} once, when they are saved. Set the rate the group agrees on; it is prefilled on each {otherCurrency} expense and can be adjusted there. Changing it here never touches expenses that are already saved — each one keeps the rate it was entered with. Without a rate, new expenses can only be entered in {tripCurrency}.</p>
   <form className="inline-form" onSubmit={submitRate}>
    <label>One {otherCurrency} is worth, in {tripCurrency}<input inputMode="decimal" value={foreignRate} onChange={e=>setTypedRate({text:e.target.value,opened:typedRate?.opened??trip})} placeholder="0.92"/></label>
    {rateError&&<p className="form-error" role="alert">{rateError}</p>}
    <Button kind="secondary" type="submit" disabled={busy}>{foreignRate.trim()?'Save rate':'Turn off'}</Button>
   </form>
  </div>
  <div className="settings-block">
   <h3>{trip.archived?'Archived':'Archive'}</h3>
   <p>{trip.archived?'This trip is read-only. Unarchive it to make changes again.':'When the trip is over and settled, archive it. It becomes read-only and stays in everyone’s history.'}</p>
   {!trip.archived&&!settlement.valid?<p role="alert">Review the ledger before archiving.</p>:!trip.archived&&openRepayments>0?<p className="helper">Settle up first: {openRepayments} repayment{openRepayments===1?' is':'s are'} still open. A trip can be archived once everyone is square.</p>
    :<Button kind="secondary" disabled={busy} onClick={async()=>{if(!await save('trip',{archived:!trip.archived},trip))return;onClose();}}>{trip.archived?'Unarchive trip':'Archive trip'}</Button>}
   <label className="check-label"><input type="checkbox" checked={!trip.remindersOff} disabled={busy} onChange={e=>void save('trip',{reminders:e.target.checked},trip)}/> Weekly settle-up reminders by email after the trip, until everyone is square</label>
  </div>
  <div className="settings-block">
   <h3>Delete trip</h3>
   {hasMoney?<p>Trips with expenses or repayments can only be archived, so nobody loses the record of who paid what.</p>
    :<><p>Removes the trip, its plans and shopping list for everyone. This cannot be undone.</p><Button kind="delete" disabled={busy} onClick={async()=>{if(!window.confirm(`Delete ${trip.name} for everyone? This cannot be undone.`))return;try{await api.deleteTrip(trip.id);onDeleted();}catch(error){onMessage(error instanceof Error?error.message:'Could not delete the trip');}}}>Delete trip</Button></>}
  </div>
 </Sheet>;
}

/** Admin only: a single-use sign-in link to copy into a chat or message. */
function MagicLinkTool({trip}:{trip:Trip}){
 const people=trip.people.filter(p=>p.email);
 const [email,setEmail]=useState(people[0]?.email??''),[valid,setValid]=useState<'1h'|'24h'|'7d'>('24h');
 const [link,setLink]=useState<{url:string;email:string;expires:string}|null>(null),[error,setError]=useState(''),[copied,setCopied]=useState(false);
 const create=async(e:FormEvent)=>{e.preventDefault();setError('');setLink(null);try{setLink(await api.createMagicLink(email.trim(),valid));}catch(err){setError(err instanceof Error?err.message:'Could not create the link');}};
 const copy=async()=>{if(!link)return;try{await navigator.clipboard.writeText(link.url);setCopied(true);setTimeout(()=>setCopied(false),2500);}catch{/* select it by hand */}};
 return <div className="settings-block magic-block"><span className="eyebrow">Sign-in link (admin)</span>
  <p>For someone whose sign-in email does not arrive: create a link and send it yourself. It signs them in once, then stops working.</p>
  <form className="token-form" onSubmit={create}>
   <label>For<input list="magic-people" type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com" required/></label>
   <datalist id="magic-people">{people.map(p=><option key={p.id} value={p.email}>{p.name}</option>)}</datalist>
   <label>Valid for<select value={valid} onChange={e=>setValid(e.target.value as typeof valid)}><option value="1h">1 hour</option><option value="24h">24 hours</option><option value="7d">7 days</option></select></label>
   <Button type="submit"><Link2 size={16}/> Create link</Button>
  </form>
  {link&&<div className="token-fresh" role="status"><strong>Sign-in link for {link.email}</strong>
   <div className="token-value"><code>{link.url}</code><Button kind="secondary" onClick={()=>void copy()}><Copy size={15}/> {copied?'Copied':'Copy'}</Button></div>
   <p className="helper">Works once, until {new Date(link.expires).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'})}. Anyone with the link can sign in as {link.email}, so send it only to them. A new link replaces this one.</p></div>}
  {error&&<p className="form-error" role="alert">{error}</p>}
 </div>;
}

/** Admin only: whether anyone may sign up, or only people who are in a trip. */
function SignupSetting({onChange}:{onChange?:(open:boolean)=>void}){
 const [open,setOpen]=useState<boolean|null>(null),[error,setError]=useState('');
 useEffect(()=>{api.adminSettings().then(s=>setOpen(s.signupOpen)).catch(()=>setError('Needs a connection.'));},[]);
 const change=async(next:boolean)=>{setError('');try{const s=await api.setAdminSettings({signupOpen:next});setOpen(s.signupOpen);onChange?.(s.signupOpen);}catch(err){setError(err instanceof Error?err.message:'Could not save');}};
 return <div className="settings-block"><span className="eyebrow">Sign-up (admin)</span>
  <label className="check-label"><input type="checkbox" checked={!!open} disabled={open===null} onChange={e=>void change(e.target.checked)}/> Anyone can sign up with their email address</label>
  <p className="helper">{open?'New people can create an account with an email code and start their own trips.':'Off: only you and people who are in a trip can sign in: someone explicitly invited by an organizer.'}</p>
  {error&&<p className="form-error" role="alert">{error}</p>}
 </div>;
}

export function People({onSignupChange,onDisplay,trip,view,user,onRename,onLogout,save,remove,onInvite,pending,selected,onRefresh,onTripDeleted,onMessage,busy,describeActivity}:{onSignupChange?:(open:boolean)=>void;onDisplay:(next:DisplaySettings)=>void;trip:Trip;view:TripView;user:User|null|undefined;onRename:()=>void;onLogout:()=>void;save:Save;remove:Remove;onInvite:()=>void;pending:number;selected:string;onRefresh:()=>void;onTripDeleted:()=>void;onMessage:(m:string)=>void;busy:boolean;describeActivity:(s:string)=>string}){
 const [tripSheet,setTripSheet]=useState(false);
 const memberAction=async(work:()=>Promise<unknown>,done:string)=>{try{await work();onMessage(done);onRefresh();}catch(error){onMessage(error instanceof Error?error.message:'That did not work');}};
 const organizer=view.role==='organizer',members=view.members??[];
 const [personDraft,setPersonDraft]=useState<PersonDraft|null>(null),[familySheet,setFamilySheet]=useState<{family?:Family}|null>(null);
 const [refused,setRefused]=useState<{entries:Pending[];server:TripView}|null>(null);
 const [failedPhotos,setFailedPhotos]=useState<{id:string;error?:string}[]>([]);
 useEffect(()=>{
  let active=true;
  // Refused changes are compared with what the server last sent, not with the view that has local edits on top.
  Promise.all([pendingFor(selected),cachedTrip(selected)]).then(([items,server])=>{if(active)setRefused(server&&{entries:items.filter(i=>i.state!=='pending'),server});});
  if(trusted())localDb.photos.where('tripId').equals(selected).toArray().then(items=>{if(active)setFailedPhotos(items.filter(i=>i.error));});
  return()=>{active=false;};
 },[selected,pending,view]);
 const families=trip.families.filter(f=>!f.solo),solo=trip.families.filter(f=>f.solo);
 return <>
  <section className="card">
   <div className="card-head"><div><span className="eyebrow">Shared wallets</span><h2>Families & people</h2></div>
    {organizer&&<div className="card-actions"><Button kind="secondary" onClick={()=>setFamilySheet({})}><Users size={16}/> Add family</Button><Button kind="secondary" onClick={()=>setPersonDraft({familyId:''})}><Plus size={16}/> Add person</Button></div>}
   </div>
   {!trip.families.length&&<Empty icon={<Users/>} heading="Who is coming?" body={organizer?'Add a family, then its people, or add someone travelling on their own.':'The organizer has not added anyone yet.'}/>}
   {families.map(f=>{const people=trip.people.filter(p=>p.familyId===f.id);return <div className="family-block" key={f.id}>
    <div className="family-title"><span className="avatar">{f.name.slice(0,1).toUpperCase()}</span><div><strong>{f.name}</strong><small>{people.length} {people.length===1?'person':'people'}</small></div>
     {organizer&&<button type="button" className="icon-button subtle" aria-label={`Edit ${f.name}`} onClick={()=>setFamilySheet({family:f})}><Pencil size={16}/></button>}</div>
    {people.map(p=><PersonRow key={p.id} person={p} members={members} canEdit={organizer} onEdit={()=>setPersonDraft({person:p,familyId:p.familyId})}/>)}
    {organizer&&<button type="button" className="text-button add-to-family" onClick={()=>setPersonDraft({familyId:f.id})}><Plus size={16}/> Add person to {f.name}</button>}
   </div>;})}
   {solo.length>0&&<div className="family-block"><div className="family-title"><span className="avatar"><UserRound size={18}/></span><div><strong>On their own</strong><small>Each settles up separately</small></div></div>
    {solo.flatMap(f=>trip.people.filter(p=>p.familyId===f.id)).map(p=><PersonRow key={p.id} person={p} members={members} canEdit={organizer} onEdit={()=>setPersonDraft({person:p,familyId:p.familyId})}/>)}
   </div>}
  </section>
  <div className="two-column people-lower">
   <section className="card">
    <div className="card-head"><div><span className="eyebrow">Private trip</span><h2>Access &amp; invitations</h2></div></div>
    <p className="helper">Only accepted invitations grant access. Viewers can read this trip. Members can add expenses. Organizers manage people and access.</p>
    {members.map(m=>{const person=trip.people.find(p=>p.email===m.email);const self=m.email===user?.email;return <div className="member-row" key={m.email}>
     <span className="list-icon"><Mail size={18}/></span>
     <div><strong>{person?.name??m.email}</strong><small>{person?`${m.email} · `:''}{m.role==='organizer'?'Organizer':m.role==='viewer'?'Viewer':'Member'} · {m.joined?'accepted':'invited'}{self?' · you':''}</small></div>
     {organizer&&!self&&<div className="member-actions">
      <button type="button" className="text-button" onClick={()=>void memberAction(()=>api.setRole(trip.id,m.email,m.role==='organizer'?'member':'organizer'),`${person?.name??m.email} is now ${m.role==='organizer'?'a member':'an organizer'}.`)}>{m.role==='organizer'?'Make member':'Make organizer'}</button>
      {m.role!=='organizer'&&<button type="button" className="text-button" onClick={()=>void memberAction(()=>api.setRole(trip.id,m.email,m.role==='viewer'?'member':'viewer'),'Access updated.')}>{m.role==='viewer'?'Make member':'Make viewer'}</button>}
      <button type="button" className="text-button" onClick={()=>{if(window.confirm(`Remove ${m.email}'s access to this trip? Their person entry stays.`))void memberAction(()=>api.removeMember(trip.id,m.email),'Access removed.');}}>Remove access</button>
     </div>}
    </div>;})}
    {organizer&&<Button kind="ghost" onClick={onInvite}><Mail size={17}/> Invite someone</Button>}
    {organizer&&<div className="settings-block"><span className="eyebrow">Trip settings</span><h3>{trip.name}{trip.archived?' · archived':''}</h3><p>{fmt(trip.start)} – {fmt(trip.end)}</p><Button kind="secondary" onClick={()=>setTripSheet(true)}><Settings2 size={16}/> Edit trip</Button></div>}
    <div className="settings-block display-block"><span className="eyebrow">Display on this device</span>
     <div className="form-stack"><div className="form-row">
      <label>Dates<select value={getDisplay().date} onChange={e=>onDisplay({...getDisplay(),date:e.target.value as DisplaySettings['date']})}><option value="dmy">DD.MM.YY (03.10.26)</option><option value="written">Written (Sat 3 Oct)</option><option value="iso">YYYY-MM-DD (2026-10-03)</option></select></label>
      <label>Times<select value={getDisplay().time} onChange={e=>onDisplay({...getDisplay(),time:e.target.value as DisplaySettings['time']})}><option value="24h">24-hour (20:30)</option><option value="12h">12-hour (8:30 pm)</option></select></label>
     </div></div></div>
    {user?.admin&&<UsagePanel key={user.id} accountId={user.id}/>}
    {user?.admin&&<SignupSetting onChange={onSignupChange}/>}
    {user?.admin&&<MagicLinkTool trip={trip}/>}
    <AccessTokens/>
    <div className="settings-block account-block"><span className="eyebrow">Your account</span><div className="account-row"><span><strong>{user?.name}</strong> · {user?.email??'—'}</span><span className="account-actions"><button className="text-button" onClick={onRename}>Change name</button><button className="text-button" onClick={onLogout}>Sign out</button></span></div></div>
   </section>
   <section className="card">
    <DeviceSettings view={view}/><div className="settings-block first"><span className="eyebrow">Sync & history</span><h3>{pending?`${pending} change${pending===1?'':'s'} waiting`:'Everything is up to date'}</h3><p>Edits saved offline sync when this app is open and connected.</p>
     {failedPhotos.map(photo=><div key={photo.id} className="conflict">
      <strong>Receipt upload failed</strong><span>{photo.error}</span>
      <button className="text-button" onClick={async()=>{await localDb.photos.update(photo.id,{error:undefined});onRefresh();}}>Retry upload</button>
      <button className="text-button" onClick={async()=>{if(confirm('Discard this receipt photo?')){await localDb.photos.delete(photo.id);onRefresh();}}}>Discard photo</button>
     </div>)}
     {refused?.entries.map(entry=><RefusedChange key={entry.id} entry={entry} server={refused.server} shown={trip} refresh={onRefresh}/>)}
     <Button kind="ghost" onClick={onRefresh}>Check for updates <ArrowRight size={16}/></Button></div>
    <div className="settings-block"><span className="eyebrow">Activity</span>{trip.activity.slice(0,8).map(a=><div className="activity-row" key={a.id}><strong>{a.actor}</strong> {describeActivity(a.description)} <small>{fmt(a.at.slice(0,10))}</small></div>)}</div>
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
  <h3 id="usage-title">Usage analytics (admin)</h3>
  <p>Totals across all trips for the last 30 days, including today (UTC). No individual activity is shown.</p>
  <div aria-live="polite">
   {usage&&<dl className="facts">
    <div><dt>Trips created</dt><dd>{usage.trips}</dd></div>
    <div><dt>Invitations accepted</dt><dd>{usage.invitations}</dd></div>
    <div><dt>Expenses added, including drafts</dt><dd>{usage.expenses}</dd></div>
    <div><dt>Receipts uploaded</dt><dd>{usage.receipts}</dd></div>
   </dl>}
  </div>
  {failed&&<p role="alert">Couldn’t load usage. Check your connection and admin access.</p>}
  <Button kind="ghost" disabled={busy} onClick={()=>void load()}>{busy?'Loading usage…':usage?'Refresh usage':'Show usage'}</Button>
 </section>;
}
