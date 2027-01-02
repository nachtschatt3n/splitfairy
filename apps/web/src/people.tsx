import {errorText} from './i18n/errors.js';
import {t} from './i18n/people.js';
import {t as common} from './i18n/common.js';
import type {ErrorParams} from '../../../packages/domain/src/errors.js';
import {RefusedChange} from './conflicts.js';
import {settleStatus} from '../../../packages/domain/src/settle-status.js';
import {useEffect,useState,type FormEvent} from 'react';
import {ArrowRight,Copy,Link2,Mail,Pencil,Plus,Settings2,UserRound,Users} from 'lucide-react';
import {api} from './api.js';
import {convertCents,CURRENCIES,EXTRA_CURRENCIES,isExtra,NORMAL_SPLITS,normalSplit,PAID_CURRENCIES,rate,RATE_PLACES,tripRate,type ExtraCurrency,type Family,type Member,type NormalSplit,type PaidCurrency,type Person,type Trip,type TripView,type User} from '../../../packages/domain/src/model.js';
import {Button,Empty,Sheet,ThemePicker,fmt,weightLabel,weightOptions,dateTime,number,type Remove,type Save,today} from './common.js';
import {currencyName,exampleRate,formatCurrency} from './currency.js';
import {RateOffer} from './rate-offer.js';
import {rateField} from './paid-in.js';
import {builtBy,builtLike} from './overlay.js';
import {discardPhoto,cachedTrip,localDb,pendingFor,trusted,type Pending} from './offline.js';
import {useNewItem} from './new-item.js';

const NEW_FAMILY='__new',ON_OWN='__solo';
type PersonDraft={person?:Person;familyId:string};

function AccountBadge({person,members}:{person:Person;members:Member[]}){
 if(!members.length)return null;
 if(!person.email)return <span className="badge muted">{t.badges.noAccount}</span>;
 const member=members.find(m=>m.email===person.email);
 if(!member)return <span className="badge muted">{t.badges.noAccess}</span>;
 return member.joined?<span className="badge ok">{t.badges.member}</span>:<span className="badge">{t.badges.invited}</span>;
}

function PersonRow({person,members,canEdit,onEdit}:{person:Person;members:Member[];canEdit:boolean;onEdit:()=>void}){
 const body=<><span className="person-name"><strong>{person.name}</strong><small>{weightLabel(person.weight)}{person.email?` · ${person.email}`:''}</small></span><AccountBadge person={person} members={members}/>{canEdit&&<Pencil size={16} aria-hidden="true"/>}</>;
 return canEdit?<button type="button" className="person-row" onClick={onEdit} aria-label={t.editName(person.name)}>{body}</button>:<div className="person-row">{body}</div>;
}

function PersonSheet({trip,draft,save,remove,busy,onClose}:{trip:Trip;draft:PersonDraft;save:Save;remove:Remove;busy:boolean;onClose:()=>void}){
 const editing=draft.person;
 // As it was when the form opened, like the person.
 const [oldFamily]=useState(()=>trip.families.find(f=>f.id===editing?.familyId));
 const [name,setName]=useState(editing?.name??''),[weight,setWeight]=useState(String(editing?.weight??1)),[email,setEmail]=useState(editing?.email??'');
 const [target,setTarget]=useState(oldFamily?.solo?ON_OWN:draft.familyId||(trip.families.some(f=>!f.solo)?trip.families.find(f=>!f.solo)!.id:NEW_FAMILY));
 const [familyName,setFamilyName]=useState(''),[error,setError]=useState('');
 const groups=trip.families.filter(f=>!f.solo);
 // The person this form adds, and the family it adds for them. One each, however often it is sent.
 const added=useNewItem('person'),wallet=useNewItem('family');
 const submit=async(e:FormEvent)=>{
  e.preventDefault();setError('');
  const clean=name.trim();if(!clean){setError(t.person.nameMissing);return;}
  let familyId=target;
  // Commands replay in order, so the new wallet exists before the person who joins it.
  if(target===NEW_FAMILY){if(!familyName.trim()){setError(t.person.familyMissing);return;}familyId=wallet.id;if(!await wallet.save(save,{name:familyName.trim(),solo:false}))return;}
  else if(target===ON_OWN){
   if(oldFamily?.solo){familyId=oldFamily.id;if(clean!==editing?.name&&clean!==oldFamily.name)if(!await save('family',{...oldFamily,name:clean},oldFamily))return;}
   else{familyId=wallet.id;if(!await wallet.save(save,{name:clean,solo:true}))return;}
  }
  const value={name:clean,familyId,weight:Number(weight),email:email.trim()};
  if(!await (editing?save('person',{...value,id:editing.id,version:editing.version},editing):added.save(save,value)))return;
  // Another family was chosen after an answer was lost: the one made here is not needed.
  if(familyId!==wallet.id)await wallet.undo(save,remove);
  // Someone who leaves their own wallet does not leave an empty one behind.
  if(oldFamily?.solo&&familyId!==oldFamily.id)await remove('family',oldFamily);
  onClose();
 };
 const inExpenses=editing?trip.expenses.filter(x=>!x.allocations||x.allocations.some(a=>a.personId===editing.id)).length:0;
 const del=async()=>{
  if(!editing)return;
  if(trip.legs?.some(leg=>leg.people.includes(editing.id))||trip.stays?.some(stay=>stay.guests?.some(p=>p.id===editing.id))){
   setError(t.person.inTravel);return;
  }
  if(!window.confirm(t.person.confirmRemove(editing.name)))return;
  // Take them off every plan first; the queue replays these before the removal.
  try{
   for(const ev of trip.events.filter(x=>x.participants.some(p=>p.id===editing.id)))await save('event',{...ev,participants:ev.participants.filter(p=>p.id!==editing.id)},ev,{requireSuccess:true});
  }catch(error){setError(errorText(error,t.person.couldNotUpdatePlans));return;}
  if(!await remove('person',editing))return;if(oldFamily?.solo)await remove('family',oldFamily);onClose();
 };
 return <Sheet title={editing?t.editName(editing.name):t.person.add} eyebrow={t.section} screen="person" onClose={onClose}>
  <form className="form-stack" onSubmit={submit}>
   <label>{common.name}<input value={name} onChange={e=>setName(e.target.value)} placeholder={t.person.firstName} autoFocus required/></label>
   <label>{t.person.share}<select value={weight} onChange={e=>setWeight(e.target.value)}>{weightOptions(weight).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
   <label>{t.person.belongsTo}<select value={target} onChange={e=>setTarget(e.target.value)}>
    {groups.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
    <option value={NEW_FAMILY}>{t.person.newFamily}</option>
    <option value={ON_OWN}>{t.person.onOwn}</option>
   </select></label>
   {target===NEW_FAMILY&&<label>{t.family.name}<input value={familyName} onChange={e=>setFamilyName(e.target.value)} placeholder={t.family.example}/></label>}
   <p className="helper">{target===ON_OWN?t.person.onOwnHint:t.person.familyHint}</p>
   <label>{t.person.email}<input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder={t.person.emailExample} autoComplete="off"/></label>
   <p className="helper">{t.person.emailHint}</p>
   {error&&<p className="form-error" role="alert">{error}</p>}
   <Button type="submit" disabled={busy}>{editing?common.saveChanges:t.person.submit} <ArrowRight size={17}/></Button>
   {editing&&(inExpenses?<p className="helper">{t.person.inExpenses(editing.name,inExpenses)}</p>:<Button kind="delete" onClick={()=>void del()} disabled={busy}>{t.person.remove}</Button>)}
  </form>
 </Sheet>;
}

function FamilySheet({family,save,remove,busy,onClose,trip}:{family?:Family;save:Save;remove:Remove;busy:boolean;onClose:()=>void;trip:Trip}){
 const [name,setName]=useState(family?.name??''),added=useNewItem('family');
 const empty=!!family&&!trip.people.some(p=>p.familyId===family.id);
 return <Sheet title={family?t.editName(family.name):t.family.add} eyebrow={t.section} screen="family" onClose={onClose}>
  <form className="form-stack" onSubmit={async e=>{e.preventDefault();if(!name.trim())return;if(!await (family?save('family',{...family,name:name.trim()},family):added.save(save,{name:name.trim(),solo:false})))return;onClose();}}>
   <label>{t.family.name}<input value={name} onChange={e=>setName(e.target.value)} placeholder={t.family.example} autoFocus required/></label>
   <p className="helper">{t.family.hint}</p>
   <Button type="submit" disabled={busy}>{family?common.save:t.family.submit} <ArrowRight size={17}/></Button>
   {family&&(empty?<Button kind="delete" onClick={async()=>{if(!window.confirm(t.family.confirmDelete(family.name)))return;if(!await remove('family',family))return;onClose();}} disabled={busy}>{t.family.delete}</Button>:<p className="helper">{t.family.notEmpty}</p>)}
  </form>
 </Sheet>;
}

type TripSettings={name:string;start:string;end:string;theme:string;normalSplit:NormalSplit;foreignRate:number|null}&Record<ExtraCurrency,number|null>;
const settingsOf=(trip:Trip):TripSettings=>({name:trip.name,start:trip.start,end:trip.end,theme:trip.theme??'classic',normalSplit:normalSplit(trip),foreignRate:trip.foreignRate??null,
 ...Object.fromEntries(EXTRA_CURRENCIES.map(c=>[c,trip.rates?.[c]??null])) as Record<ExtraCurrency,number|null>});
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
 const rates=changed.filter(isExtra);
 return {value:{...Object.fromEntries(changed.filter(key=>!isExtra(key)).map(key=>[key,form[key]])),...(rates.length?{rates:Object.fromEntries(rates.map(c=>[c,form[c]]))}:{})},base:builtLike({version:(clash?opened:trip).version},opened),any:changed.length>0};
}

const rounded=(value:number,places:number)=>Math.round(value*10**places)/10**places;
/** The other way round, as a rate that can be stored: one euro is 24.75 crowns, so one crown is 0.040404 euros. */
const inverse=(value:number)=>value>0?rounded(1/value,RATE_PLACES):NaN;
/** A stored rate turned round, with no more decimals than it takes to get back to it: 24.75, not 24.750025. */
const turnedRate=(value:number)=>[0,1,2,3,4,5,6].map(places=>rounded(1/value,places)).find(short=>inverse(short)===value)??inverse(value);
/**
 * The trip's rate for one currency. Until someone types here, the field shows the rate as it is now, and saving it does nothing.
 * It can be typed in either direction. Turning it round keeps what was typed, because a rate typed the wrong way is the reason to.
 * A rate from Wise has a known direction, so that one is turned with the field.
 */
function RateForm({trip,currency,save,busy,onTyped,onSaved}:{trip:Trip;currency:PaidCurrency;save:Save;busy:boolean;onTyped:()=>void;onSaved:()=>void}){
 const own=trip.currency??'EUR',current=tripRate(trip,currency),key=isExtra(currency)?currency:'foreignRate';
 const [typed,setTyped]=useState<{text:string;opened:Trip;/** The rate as Wise gave it. Turned round, the text would lose its last digit. */fetched?:number}|null>(null),[error,setError]=useState(''),[turned,setTurned]=useState(false);
 const rateText=typed?.text??rateField(turned&&current?turnedRate(current):current),entered=Number(rateText.trim().replace(',','.'));
 const value=typed?typed.fetched??(rateText.trim()?turned?inverse(entered):entered:null):current??null,valid=value!==null&&rate.safeParse(value).success;
 const [one,worth]=turned?[own,currency]:[currency,own],rough=exampleRate(currency,own),example=number(turned?rounded(1/rough,2):rough);
 const send=async(next:number|null,opened:Trip)=>{
  setError('');
  const edit=tripEdit(opened,trip,{[key]:next});
  if(edit.any&&!await save('trip',edit.value,edit.base))return;
  setTyped(null);onSaved();
 };
 const submit=async(e:FormEvent)=>{
  e.preventDefault();
  if(!typed)return;
  if(value!==null&&!valid){setError(t.trip.rateInvalid(worth,one,example));return;}
  await send(value,typed.opened);
 };
 return <form className="inline-form rate-form" aria-label={currency} onSubmit={submit}>
  <label>{t.trip.rateLabel(one,worth)}<input inputMode="decimal" value={rateText} onChange={e=>{setTyped({text:e.target.value,opened:typed?.opened??trip});setError('');onTyped();}} placeholder={example}/></label>
  {valid&&<p className="rate-example" role="status">{t.trip.rateExample(`100 ${currency}`,formatCurrency(convertCents(100_00,value),own))}</p>}
  <RateOffer foreign={currency} own={own} onUse={found=>{setTyped({text:rateField(turned?turnedRate(found):found),opened:typed?.opened??trip,fetched:found});setError('');onTyped();}}/>
  {error&&<p className="form-error" role="alert">{error}</p>}
  <div className="rate-actions"><Button kind="secondary" type="submit" disabled={busy}>{rateText.trim()||current===undefined?t.trip.saveRate:t.trip.turnOff}</Button>
   <button type="button" className="text-button" onClick={()=>{if(typed?.fetched)setTyped({...typed,text:rateField(turned?typed.fetched:turnedRate(typed.fetched))});setTurned(!turned);setError('');}}>{t.trip.turnRound(worth,one)}</button>
   {current!==undefined&&!!rateText.trim()&&<button type="button" className="text-button" disabled={busy} onClick={()=>void send(null,trip)}>{t.trip.turnOff}</button>}</div>
 </form>;
}
/** Which currencies the trip takes besides its own. One is shown to start with; others are there only once somebody asks for them. */
function RateSettings({trip,save,busy}:{trip:Trip;save:Save;busy:boolean}){
 const own=trip.currency??'EUR',pair=CURRENCIES.find(c=>c!==own)!;
 const [added,setAdded]=useState<PaidCurrency[]>([]),[adding,setAdding]=useState(false);
 const used=PAID_CURRENCIES.filter(c=>c!==own&&(tripRate(trip,c)!==undefined||added.includes(c))),shown=used.length?used:[pair];
 const others=PAID_CURRENCIES.filter(c=>c!==own&&!shown.includes(c)),add=(c:PaidCurrency)=>setAdded(list=>list.includes(c)?list:[...list,c]);
 return <div className="settings-block">
  <h3>{shown.length>1?t.trip.payingInOthers:t.trip.payingIn(shown[0])}</h3>
  <p>{shown.length>1?t.trip.ratesHint(own):t.trip.rateHint(shown[0],own)}</p>
  {shown.map(c=><RateForm key={c} trip={trip} currency={c} save={save} busy={busy} onTyped={()=>add(c)} onSaved={()=>setAdded(list=>list.filter(x=>x!==c))}/>)}
  {others.length>0&&(adding?<div className="inline-form"><label>{t.trip.addWhich}<select value="" autoFocus onChange={e=>{add(e.target.value as PaidCurrency);setAdding(false);}}><option value="" disabled>{t.trip.choose}</option>{others.map(c=><option key={c} value={c}>{c} · {currencyName(c)}</option>)}</select></label></div>
   :<button type="button" className="text-button" onClick={()=>setAdding(true)}><Plus size={15}/> {t.trip.addCurrency}</button>)}
 </div>;
}

function TripSheet({trip,save,busy,onClose,onDeleted,onMessage}:{trip:Trip;save:Save;busy:boolean;onClose:()=>void;onDeleted:()=>void;onMessage:(m:string)=>void}){
 const settlement=settleStatus(trip,today()),openRepayments=settlement.transfers.length;
 const [name,setName]=useState(trip.name),[start,setStart]=useState(trip.start),[end,setEnd]=useState(trip.end),[theme,setTheme]=useState<string>(trip.theme??'classic'),[split,setSplit]=useState(normalSplit(trip)),[error,setError]=useState('');
 const tripCurrency=trip.currency??'EUR';
 const [opened]=useState(trip);
 const submit=async(e:FormEvent)=>{
  e.preventDefault();setError('');
  if(end<start){setError(t.trip.endBeforeStart);return;}
  const edit=tripEdit(opened,trip,{name:name.trim()||opened.name,start,end,theme,normalSplit:split}),dates:{start:string;end:string}={start:trip.start,end:trip.end,...edit.value};
  if(dates.end<dates.start){setError('end' in edit.value?t.trip.startChanged(fmt(trip.start)):t.trip.endChanged(fmt(trip.end)));return;}
  if(edit.any&&!await save('trip',edit.value,edit.base))return;
  onClose();
 };
 const outside=trip.events.filter(e=>e.date<start||e.date>end).length;
 const hasMoney=trip.expenses.length>0||trip.payments.length>0;
 return <Sheet title={t.trip.title} eyebrow={<bdi data-private="">{trip.name}</bdi>} screen="tripSettings" onClose={onClose}>
  <form className="form-stack" onSubmit={submit}>
   <label>{t.trip.name}<input value={name} onChange={e=>setName(e.target.value)} required/></label>
   <div className="form-row"><label>{t.trip.firstDay}<input type="date" value={start} onChange={e=>setStart(e.target.value)} required/></label><label>{t.trip.lastDay}<input type="date" value={end} onChange={e=>setEnd(e.target.value)} required/></label></div>
   <p className="helper">{t.trip.settledIn(tripCurrency)}</p>
   <label>{t.trip.normalSplit}<select value={split} onChange={e=>setSplit(e.target.value as NormalSplit)} aria-describedby="normal-split-hint">{NORMAL_SPLITS.map(mode=><option key={mode} value={mode}>{common.normalSplits[mode]}</option>)}</select></label>
   <p className="helper" id="normal-split-hint">{t.trip.normalSplitHint}</p>
   <ThemePicker value={theme} onChange={setTheme} name="trip-theme"/>
   {outside>0&&<p className="helper">{t.trip.outside(outside)}</p>}
   {error&&<p className="form-error" role="alert">{error}</p>}
   <Button type="submit" disabled={busy}>{t.trip.save} <ArrowRight size={17}/></Button>
  </form>
  <RateSettings trip={trip} save={save} busy={busy}/>
  <div className="settings-block">
   <h3>{trip.archived?t.trip.archived:t.trip.archive}</h3>
   <p>{trip.archived?t.trip.archivedHint:t.trip.archiveHint}</p>
   {!trip.archived&&!settlement.valid?<p role="alert">{t.trip.reviewLedger}</p>:!trip.archived&&openRepayments>0?<p className="helper">{t.trip.settleFirst(openRepayments)}</p>
    :<Button kind="secondary" disabled={busy} onClick={async()=>{if(!await save('trip',{archived:!trip.archived},trip))return;onClose();}}>{trip.archived?t.trip.unarchiveTrip:t.trip.archiveTrip}</Button>}
   <label className="check-label"><input type="checkbox" checked={!trip.remindersOff} disabled={busy} onChange={e=>void save('trip',{reminders:e.target.checked},trip)}/> {t.trip.reminders}</label>
  </div>
  <div className="settings-block">
   <h3>{t.trip.delete}</h3>
   {hasMoney?<p>{t.trip.deleteBlocked}</p>
    :<><p>{t.trip.deleteHint}</p><Button kind="delete" disabled={busy} onClick={async()=>{if(!window.confirm(t.trip.confirmDelete(trip.name)))return;try{await api.deleteTrip(trip.id);onDeleted();}catch(error){onMessage(errorText(error,t.trip.couldNotDelete));}}}>{t.trip.delete}</Button></>}
  </div>
 </Sheet>;
}

const PERIODS=['1h','24h','7d'] as const;
/** Admin only: a single-use sign-in link to copy into a chat or message. */
function MagicLinkTool({trip}:{trip:Trip}){
 const people=trip.people.filter(p=>p.email);
 const [email,setEmail]=useState(people[0]?.email??''),[valid,setValid]=useState<typeof PERIODS[number]>('24h');
 const [link,setLink]=useState<{url:string;email:string;expires:string}|null>(null),[error,setError]=useState(''),[copied,setCopied]=useState(false);
 const create=async(e:FormEvent)=>{e.preventDefault();setError('');setLink(null);try{setLink(await api.createMagicLink(email.trim(),valid));}catch(err){setError(errorText(err,t.link.couldNotCreate));}};
 const copy=async()=>{if(!link)return;try{await navigator.clipboard.writeText(link.url);setCopied(true);setTimeout(()=>setCopied(false),2500);}catch{/* select it by hand */}};
 return <div className="settings-block magic-block"><span className="eyebrow">{t.link.title}</span>
  <p>{t.link.hint}</p>
  <form className="token-form" onSubmit={create}>
   <label>{t.link.for}<input list="magic-people" type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder={t.person.emailExample} required/></label>
   <datalist id="magic-people">{people.map(p=><option key={p.id} value={p.email}>{p.name}</option>)}</datalist>
   <label>{t.link.valid}<select value={valid} onChange={e=>setValid(e.target.value as typeof valid)}>{PERIODS.map(p=><option key={p} value={p}>{t.link.periods[p]}</option>)}</select></label>
   <Button type="submit"><Link2 size={16}/> {t.link.create}</Button>
  </form>
  {link&&<div className="token-fresh" role="status"><strong>{t.link.ready(link.email)}</strong>
   <div className="token-value"><code>{link.url}</code><Button kind="secondary" onClick={()=>void copy()}><Copy size={15}/> {copied?t.link.copied:t.link.copy}</Button></div>
   <p className="helper">{t.link.once(dateTime(link.expires),link.email)}</p></div>}
  {error&&<p className="form-error" role="alert">{error}</p>}
 </div>;
}

/** Admin only: whether anyone may sign up, or only people who are in a trip. */
function SignupSetting({onChange}:{onChange?:(open:boolean)=>void}){
 const [open,setOpen]=useState<boolean|null>(null),[error,setError]=useState('');
 useEffect(()=>{api.adminSettings().then(s=>setOpen(s.signupOpen)).catch(()=>setError(t.signup.needConnection));},[]);
 const change=async(next:boolean)=>{setError('');try{const s=await api.setAdminSettings({signupOpen:next});setOpen(s.signupOpen);onChange?.(s.signupOpen);}catch(err){setError(errorText(err,common.couldNotSave));}};
 return <div className="settings-block"><span className="eyebrow">{t.signup.title}</span>
  <label className="check-label"><input type="checkbox" checked={!!open} disabled={open===null} onChange={e=>void change(e.target.checked)}/> {t.signup.anyone}</label>
  <p className="helper">{open?t.signup.on:t.signup.off}</p>
  {error&&<p className="form-error" role="alert">{error}</p>}
 </div>;
}

export function People({onSignupChange,trip,view,user,onAccount,onLogout,save,remove,onInvite,pending,elsewhere,elsewhereWaiting,selected,onRefresh,onTripDeleted,onMessage,busy,describeActivity}:{onSignupChange?:(open:boolean)=>void;trip:Trip;view:TripView;user:User|null|undefined;onAccount:()=>void;onLogout:()=>void;save:Save;remove:Remove;onInvite:()=>void;pending:number;/** Not sent yet in other trips. */elsewhere:number;/** Whether any of that is still going to be sent by itself. */elsewhereWaiting:boolean;selected:string;onRefresh:()=>void;onTripDeleted:()=>void;onMessage:(m:string)=>void;busy:boolean;describeActivity:(s:string)=>string}){
 const [tripSheet,setTripSheet]=useState(false);
 const memberAction=async(work:()=>Promise<unknown>,done:string)=>{try{await work();onMessage(done);onRefresh();}catch(error){onMessage(errorText(error,t.failed));}};
 const organizer=view.role==='organizer',members=view.members??[];
 const [personDraft,setPersonDraft]=useState<PersonDraft|null>(null),[familySheet,setFamilySheet]=useState<{family?:Family}|null>(null);
 const [refused,setRefused]=useState<{entries:Pending[];server:TripView}|null>(null);
 const [photos,setPhotos]=useState<{id:string;more?:File[];held?:{error?:string;code?:string;params?:ErrorParams};error?:string;code?:string;params?:ErrorParams}[]>([]);
 useEffect(()=>{
  let active=true;
  // Refused changes are compared with what the server last sent, not with the view that has local edits on top.
  Promise.all([pendingFor(selected),cachedTrip(selected)]).then(([items,server])=>{if(active)setRefused(server&&{entries:items.filter(i=>i.state!=='pending'),server});});
  if(trusted())localDb.photos.where('tripId').equals(selected).toArray().then(items=>{if(active)setPhotos(items);});
  return()=>{active=false;};
 },[selected,pending,view]);
 const families=trip.families.filter(f=>!f.solo),solo=trip.families.filter(f=>f.solo);
 return <>
  <section className="card">
   <div className="card-head"><div><span className="eyebrow">{t.wallets}</span><h2>{t.heading}</h2></div>
    {organizer&&<div className="card-actions"><Button kind="secondary" onClick={()=>setFamilySheet({})}><Users size={16}/> {t.addFamily}</Button><Button kind="secondary" onClick={()=>setPersonDraft({familyId:''})}><Plus size={16}/> {t.addPerson}</Button></div>}
   </div>
   {!trip.families.length&&<Empty icon={<Users/>} heading={t.empty} body={organizer?t.emptyOrganizer:t.emptyMember}/>}
   {families.map(f=>{const people=trip.people.filter(p=>p.familyId===f.id);return <div className="family-block" key={f.id}>
    <div className="family-title"><span className="avatar">{f.name.slice(0,1).toUpperCase()}</span><div><strong>{f.name}</strong><small>{common.people(people.length)}</small></div>
     {organizer&&<button type="button" className="icon-button subtle" aria-label={t.editName(f.name)} onClick={()=>setFamilySheet({family:f})}><Pencil size={16}/></button>}</div>
    {people.map(p=><PersonRow key={p.id} person={p} members={members} canEdit={organizer} onEdit={()=>setPersonDraft({person:p,familyId:p.familyId})}/>)}
    {organizer&&<button type="button" className="text-button add-to-family" onClick={()=>setPersonDraft({familyId:f.id})}><Plus size={16}/> {t.addTo(f.name)}</button>}
   </div>;})}
   {solo.length>0&&<div className="family-block"><div className="family-title"><span className="avatar"><UserRound size={18}/></span><div><strong>{t.onOwn}</strong><small>{t.onOwnHint}</small></div></div>
    {solo.flatMap(f=>trip.people.filter(p=>p.familyId===f.id)).map(p=><PersonRow key={p.id} person={p} members={members} canEdit={organizer} onEdit={()=>setPersonDraft({person:p,familyId:p.familyId})}/>)}
   </div>}
  </section>
  <div className="two-column people-lower">
   <section className="card">
    <div className="card-head"><div><span className="eyebrow">{t.privateTrip}</span><h2>{t.access}</h2></div></div>
    <p className="helper">{t.accessHint}</p>
    {members.map(m=>{const person=trip.people.find(p=>p.email===m.email);const self=m.email===user?.email;return <div className="member-row" key={m.email}>
     <span className="list-icon"><Mail size={18}/></span>
     <div><strong>{person?.name??m.email}</strong><small>{person?`${m.email} · `:''}{t.roles[m.role]} · {m.joined?t.accepted:t.invited}{self?` · ${t.you}`:''}</small></div>
     {organizer&&!self&&<div className="member-actions">
      <button type="button" className="text-button" onClick={()=>void memberAction(()=>api.setRole(trip.id,m.email,m.role==='organizer'?'member':'organizer'),(m.role==='organizer'?t.nowMember:t.nowOrganizer)(person?.name??m.email))}>{m.role==='organizer'?t.makeMember:t.makeOrganizer}</button>
      {m.role!=='organizer'&&<button type="button" className="text-button" onClick={()=>void memberAction(()=>api.setRole(trip.id,m.email,m.role==='viewer'?'member':'viewer'),t.accessUpdated)}>{m.role==='viewer'?t.makeMember:t.makeViewer}</button>}
      <button type="button" className="text-button" onClick={()=>{if(window.confirm(t.confirmRemoveAccess(m.email)))void memberAction(()=>api.removeMember(trip.id,m.email),t.accessRemoved);}}>{t.removeAccess}</button>
     </div>}
    </div>;})}
    {organizer&&<Button kind="ghost" onClick={onInvite}><Mail size={17}/> {t.invite}</Button>}
    {organizer&&<div className="settings-block"><span className="eyebrow">{t.trip.title}</span><h3><bdi data-private="">{trip.name}</bdi>{trip.archived?` · ${t.archivedTrip}`:''}</h3><p>{fmt(trip.start)} – {fmt(trip.end)}</p><Button kind="secondary" onClick={()=>setTripSheet(true)}><Settings2 size={16}/> {t.editTrip}</Button></div>}
    {user?.admin&&<UsagePanel key={user.id} accountId={user.id}/>}
    {user?.admin&&<SignupSetting onChange={onSignupChange}/>}
    {user?.admin&&<MagicLinkTool trip={trip}/>}
   </section>
   <section className="card">
    <div className="settings-block first account-block"><span className="eyebrow">{t.account}</span><div className="account-row"><span><strong>{user?.name}</strong> · {user?.email??'—'}</span><span className="account-actions"><button type="button" className="text-button" data-account-link="" onClick={onAccount}>{t.openAccount}</button><button type="button" className="text-button" onClick={onLogout}>{t.signOut}</button></span></div><p>{t.accountHint}</p></div>
    <div className="settings-block"><span className="eyebrow">{t.sync.title}</span><h3>{pending?t.sync.waiting(pending):elsewhere?elsewhereWaiting?t.sync.elsewhere(elsewhere):t.sync.elsewhereRefused(elsewhere):t.sync.upToDate}</h3><p>{t.sync.hint}</p>
     {photos.map(photo=><div key={photo.id} className="conflict">
      <strong>{photo.error?t.sync.photoFailed:t.sync.photoWaiting}</strong><span>{photo.error?errorText(photo):photo.held?errorText(photo.held):t.sync.photoWaitingHint}</span>
      {photo.error&&<button className="text-button" onClick={async()=>{await localDb.photos.update(photo.id,{error:undefined,code:undefined,params:undefined});onRefresh();}}>{t.sync.retry}</button>}
      <button className="text-button" onClick={async()=>{const now=await localDb.photos.get(photo.id);if(now&&!confirm((now.tried===false?t.sync.confirmDiscard:t.sync.confirmDiscardTried)(1+(now.more?.length??0))))return;try{await discardPhoto(photo.id);onRefresh();}catch(error){onMessage(errorText(error,t.failed));}}}>{t.sync.discard}</button>
     </div>)}
     {refused?.entries.map(entry=><RefusedChange key={entry.id} entry={entry} server={refused.server} shown={trip} refresh={onRefresh}/>)}
     <Button kind="ghost" onClick={onRefresh}>{t.sync.check} <ArrowRight size={16}/></Button></div>
    <div className="settings-block"><span className="eyebrow">{t.activity}</span>{trip.activity.slice(0,8).map(a=><div className="activity-row" key={a.id}><strong>{a.actor}</strong> {describeActivity(a.description)} <small>{fmt(a.at.slice(0,10))}</small></div>)}</div>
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
  <h3 id="usage-title">{t.usage.title}</h3>
  <p>{t.usage.hint}</p>
  <div aria-live="polite">
   {usage&&<dl className="facts">
    <div><dt>{t.usage.trips}</dt><dd>{usage.trips}</dd></div>
    <div><dt>{t.usage.invitations}</dt><dd>{usage.invitations}</dd></div>
    <div><dt>{t.usage.expenses}</dt><dd>{usage.expenses}</dd></div>
    <div><dt>{t.usage.receipts}</dt><dd>{usage.receipts}</dd></div>
   </dl>}
  </div>
  {failed&&<p role="alert">{t.usage.failed}</p>}
  <Button kind="ghost" disabled={busy} onClick={()=>void load()}>{busy?t.usage.loading:usage?t.usage.refresh:t.usage.show}</Button>
 </section>;
}
