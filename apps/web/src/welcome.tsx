import {useEffect,useId,useState,type FormEvent,type ReactNode} from 'react';
import {AlertTriangle,ArrowRight,CloudUpload,Plus,X} from 'lucide-react';
import type {Trip,User} from '../../../packages/domain/src/model.js';
import {api,ApiError,photoUrl} from './api.js';
import {Button,Logo,LogoMark,Sheet,fmt,today} from './common.js';
import type {Unsent} from './offline.js';
import {month} from './format.js';
import {deviceLanguage,getLanguage} from './language.js';
import {errorText} from './i18n/errors.js';
import {t as common} from './i18n/common.js';
import {LANGUAGE_NAMES,t} from './i18n/welcome.js';
import {LANGUAGES,type Language} from '../../../packages/domain/src/language.js';

type Notice={kind:'info'|'error';text:string};
const validEmail=(v:string)=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
const digits=(v:string)=>v.replace(/\D/g,'');
const failure=(error:unknown):Notice=>({kind:'error',text:error instanceof ApiError&&error.status===401&&error.code!=='SIGN_IN_LOCKED'?t.codeRefused:errorText(error,t.signInFailed)});

const SLIDES=['today','plan','packing','receipt','settle'] as const;
const shot=(slide:string)=>`/tour/${slide}.png`;
/** Rotating product tour for the sign-in page; still for people who prefer reduced motion. */
function Tour({compact=false}:{compact?:boolean}){
 const [i,setI]=useState(0),[paused,setPaused]=useState(false);
 useEffect(()=>{if(paused||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;const timer=setInterval(()=>setI(x=>(x+1)%SLIDES.length),5000);return()=>clearInterval(timer);},[paused]);
 const {slides,...text}=t.tour,slide=slides[SLIDES[i]];
 return <section className={compact?'tour compact':'tour'} aria-label={text.label} onMouseEnter={()=>setPaused(true)} onMouseLeave={()=>setPaused(false)} onFocus={()=>setPaused(true)} onBlur={()=>setPaused(false)}>
  {!compact&&<><span className="auth-mark"><LogoMark size={40}/></span><h2>{text.heading}</h2><p className="tour-lead">{text.lead}</p></>}
  <div className="tour-stage">
   <div className="tour-phone">{SLIDES.map((x,n)=><img key={x} src={shot(x)} alt={n===i?text.screenshot(slide.title):''} aria-hidden={n!==i} className={n===i?'on':''} loading={n===0?'eager':'lazy'}/>)}</div>
   <div className="tour-caption" aria-live="polite"><strong>{slide.title}</strong><span>{slide.text}</span></div>
  </div>
  <div className="tour-dots" role="group" aria-label={text.choose}>{SLIDES.map((x,n)=><button key={x} type="button" aria-label={slides[x].title} aria-pressed={n===i} className={n===i?'on':''} onClick={()=>{setI(n);setPaused(true);}}/>)}</div>
 </section>;
}

/** Two steps: the email address, then the six-digit code. Nothing else is asked at sign-in. */
export function SignIn({onSignedIn,initialNotice}:{onSignedIn:(user:User&{isNew?:boolean})=>Promise<void>;initialNotice?:string}){
 const [email,setEmail]=useState(''),[code,setCode]=useState(''),[step,setStep]=useState<'email'|'code'>('email'),[busy,setBusy]=useState(false);
 const [notice,setNotice]=useState<Notice|null>(initialNotice?{kind:'info',text:initialNotice}:null);
 // Whether anyone may sign up, or only people who are in a trip (decided by the admin).
 const [open,setOpen]=useState(false);
 useEffect(()=>{api.config().then(c=>setOpen(c.signupOpen)).catch(()=>{});},[]);
 const run=async(work:()=>Promise<void>)=>{setBusy(true);try{await work();}catch(error){setNotice(failure(error));}finally{setBusy(false);}};
 const request=(e?:FormEvent)=>{e?.preventDefault();
  if(!validEmail(email)){setNotice({kind:'error',text:open?t.enterEmail:t.enterInvitedEmail});return;}
  void run(async()=>{await api.requestCode(email.trim());setCode('');setStep('code');setNotice({kind:'info',text:open?t.codeSent:t.codeSentIfInvited});});};
 const haveCode=()=>{if(!validEmail(email)){setNotice({kind:'error',text:t.enterEmailFirst});return;}setStep('code');setNotice({kind:'info',text:t.enterNewest});};
 const verify=(e:FormEvent)=>{e.preventDefault();
  if(digits(code).length!==6){setNotice({kind:'error',text:t.sixDigits});return;}
  void run(async()=>{const user=await api.verify(email.trim(),digits(code));await onSignedIn(user);});};
 return <main className="auth-page">
  <div className="auth-art"><Tour/></div>
  <div className="auth-content">
   <Logo/>
   <h1>{t.heading}</h1>
   <p className="auth-lead">{open?t.leadOpen:t.leadInvited}</p>
   {step==='email'?<form onSubmit={request} className="form-stack" noValidate>
    <label>{t.email}<input type="email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email" placeholder={t.emailExample} autoFocus/></label>
    <Button type="submit" disabled={busy}>{t.emailCode} <ArrowRight size={17}/></Button>
    <button type="button" className="text-button" onClick={haveCode}>{t.haveCode}</button>
   </form>:<form onSubmit={verify} className="form-stack" noValidate>
    <p className="sent-to">{t.codeFor(email.trim())} <button type="button" className="text-button" onClick={()=>{setStep('email');setNotice(null);}}>{t.change}</button></p>
    <label>{t.yourCode}<input className="code-input" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e=>setCode(e.target.value)} onPaste={e=>{const pasted=digits(e.clipboardData.getData('text'));if(pasted.length===6){e.preventDefault();setCode(pasted);}}} placeholder="123 456" autoFocus/></label>
    <Button type="submit" disabled={busy}>{t.signIn} <ArrowRight size={17}/></Button>
    <button type="button" className="text-button" disabled={busy} onClick={()=>void run(async()=>{await api.requestCode(email.trim());setCode('');setNotice({kind:'info',text:t.newCodeSent});})}>{t.sendNew}</button>
   </form>}
   {notice&&<p className={`form-message ${notice.kind}`} role={notice.kind==='error'?'alert':'status'}>{notice.text}</p>}
   <p className="auth-foot">{t.codesFoot}</p>
   <details className="tour-mobile"><summary>{t.whatIs}</summary><Tour compact/></details>
  </div>
 </main>;
}

/** The language of the app and the emails; empty follows the device. On the account page and at the first sign-in. */
export function LanguageField({value,onChange}:{value:Language|'';onChange:(value:Language|'')=>void}){
 const hint=useId();
 return <><label>{t.name.language}<select value={value} onChange={e=>onChange(e.target.value as Language|'')} aria-describedby={hint}><option value="">{t.name.device(LANGUAGE_NAMES[deviceLanguage()])}</option>{LANGUAGES.map(l=><option key={l} value={l} lang={l}>{LANGUAGE_NAMES[l]}</option>)}</select></label>
  <p className="helper" id={hint}>{value?t.name.languageHelper:t.name.deviceHelper}</p></>;
}

/** Saves both for the signed-in person. Nothing when the answer came after they had left. Without `language` it stays as it is. */
export type Rename=(name:string,language?:Language|null)=>Promise<User|null>;

/** Asked once after the first sign-in, so the group sees a real name instead of an email address. The account page changes it later. */
export function NameSheet({user,onRename,onClose}:{user:User;onRename:Rename;onClose:()=>void}){
 const [name,setName]=useState(user.name),[error,setError]=useState('');
 // The language on screen is the obvious answer; keeping it also decides the emails.
 const [language,setLanguage]=useState<Language|''>(user.language??getLanguage());
 return <Sheet title={t.name.first} eyebrow={t.name.welcome} screen="name" onClose={onClose}>
  <form className="form-stack" onSubmit={async e=>{e.preventDefault();if(!name.trim())return;try{await onRename(name.trim(),language===(user.language??'')?undefined:language||null);}catch(err){setError(errorText(err,common.couldNotSave));}}}>
   <label>{t.name.label}<input value={name} onChange={e=>setName(e.target.value)} autoFocus required/></label>
   <p className="helper">{t.name.helper} {t.name.later}</p>
   <LanguageField value={language} onChange={setLanguage}/>
   {error&&<p className="form-error" role="alert">{error}</p>}
   <Button type="submit">{t.name.continue} <ArrowRight size={17}/></Button>
  </form>
 </Sheet>;
}

type TripSummary=Pick<Trip,'id'|'name'|'start'|'end'|'archived'|'theme'|'currency'>&{cover?:string|null;settle?:{valid?:boolean;open:boolean;overdueDays:number}};
const dayMs=86400_000,dayNumber=(iso:string)=>Math.round(new Date(`${iso}T12:00:00`).getTime()/dayMs);
function status(trip:TripSummary,now:string){
 const d=dayNumber(now),s=dayNumber(trip.start),e=dayNumber(trip.end);
 if(trip.archived)return {group:'archived',label:t.status.archived};
 if(trip.settle?.valid===false)return {group:'overdue',label:t.status.review};
 if(d<s)return {group:'upcoming',label:s-d===1?t.status.tomorrow:t.status.inDays(s-d)};
 // Money still owed after the trip: it stays at the top until everyone is square.
 if(trip.settle?.overdueDays)return {group:'overdue',label:t.status.overdue(trip.settle.overdueDays)};
 if(d>e)return {group:'past',label:t.status.ended};
 return {group:'now',label:t.status.day(d-s+1,e-s+1)};
}
const GROUPS=['overdue','now','upcoming','past','archived'] as const;

function TripCard({trip,label,unsent,urgent=false,onOpen}:{trip:TripSummary;label:string;unsent?:Unsent;urgent?:boolean;onOpen:()=>void}){
 return <button className={urgent?'trip-card urgent':'trip-card'} onClick={onOpen} data-trip-theme={trip.theme??'classic'}>
  <span className={trip.cover?'date-block with-photo':'date-block'} aria-hidden="true" style={trip.cover?{backgroundImage:`url(${photoUrl(trip.id,trip.cover,true)})`}:undefined}><small>{month(trip.start)}</small><strong>{Number(trip.start.slice(-2))}</strong></span>
  <span className="trip-card-text"><strong data-private="">{trip.name}</strong><small>{fmt(trip.start)} – {fmt(trip.end)} · {trip.currency??'EUR'}</small><span className={urgent?'trip-status urgent':'trip-status'}>{urgent&&<AlertTriangle size={13} aria-hidden="true"/>} {label}</span>
   {!!unsent?.waiting&&<span className="trip-status unsent"><CloudUpload size={13} aria-hidden="true"/> {t.unsent.waiting(unsent.waiting)}</span>}
   {!!unsent&&unsent.refused+unsent.photos>0&&<span className="trip-status unsent"><AlertTriangle size={13} aria-hidden="true"/> {t.unsent.refused(unsent.refused+unsent.photos)}</span>}</span>
  <ArrowRight size={18} aria-hidden="true"/>
 </button>;
}

export function TripList({children,user,trips,unsent={},message,onDismiss,onOpen,onCreate,onLogout,canCreate=!!user?.admin}:{/** Below the trips. */children?:ReactNode;canCreate?:boolean;user:User|null|undefined;trips:TripSummary[];/** What is not sent yet, by trip. */unsent?:Record<string,Unsent>;message:string;onDismiss:()=>void;onOpen:(id:string)=>void;onCreate:()=>void;onLogout:()=>void}){
 const now=today(),first=user?.name?.split(' ')[0];
 const withStatus=trips.map(trip=>({trip,...status(trip,now)}));
 const sorted=(group:string)=>withStatus.filter(x=>x.group===group).sort((a,b)=>group==='past'||group==='archived'?b.trip.start.localeCompare(a.trip.start):a.trip.start.localeCompare(b.trip.start));
 return <section className="trip-list" aria-label={t.trips}>
  {message&&<div className="toast" onClick={onDismiss}>{message}<X size={16}/></div>}
  {trips.length?<>
   <div className="trip-list-head"><div><span className="eyebrow">{t.trips}</span><h1>{t.hello(first)}</h1><p>{t.pickUp}</p></div>
    {canCreate&&<Button kind="secondary" onClick={onCreate}><Plus size={17}/> {t.create}</Button>}</div>
   {GROUPS.map(group=>{const items=sorted(group);return items.length?<div key={group} className="trip-group"><h2 className={group==='archived'?'archived-heading':undefined}>{t.groups[group]}</h2>
    <div className={`trip-grid${group==='archived'?' archived':''}`}>{items.map(x=><TripCard key={x.trip.id} trip={x.trip} label={x.label} unsent={unsent[x.trip.id]} urgent={x.group==='overdue'} onOpen={()=>onOpen(x.trip.id)}/>)}</div></div>:null;})}
   {children}
  </>:<div className="landing">
   <span className="landing-mark"><LogoMark size={56}/></span>
   <div className="eyebrow">{t.landingEyebrow}</div>
   <h1>{t.landing}</h1>
   <p>{canCreate?t.landingCreate:t.landingNone}</p>
   {canCreate&&<Button onClick={onCreate}><Plus size={18}/> {t.create}</Button>}
  </div>}
  <div className="account-row">{user&&<span>{t.signedInAs(user.email)}</span>}<button className="text-button" onClick={onLogout}>{t.signOut}</button></div>
 </section>;
}

/** "/login#<token>": an admin-made sign-in link. Asks first, so a link preview never uses it up. */
export function MagicLogin({token,signedInAs,onSignedIn,onCancel}:{token:string;signedInAs?:string;onSignedIn:(user:User&{isNew?:boolean})=>Promise<void>;onCancel:()=>void}){
 const [email,setEmail]=useState<string|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{api.peekMagic(token).then(r=>setEmail(r.email)).catch(err=>setError(errorText(err,t.link.failed)));},[token]);
 const go=async()=>{setBusy(true);setError('');try{await onSignedIn(await api.useMagic(token));}catch(err){setError(errorText(err,t.link.failed));}finally{setBusy(false);}};
 return <main className="auth-page magic-page">
  <div className="auth-content">
   <Logo/>
   <h1>{t.link.title}</h1>
   {email?<>
    <p className="auth-lead">{t.link.question(email)}{signedInAs&&signedInAs!==email?` ${t.link.switches(signedInAs)}`:''}</p>
    <Button disabled={busy} onClick={()=>void go()}>{t.link.continue(email)} <ArrowRight size={17}/></Button>
   </>:!error&&<p className="auth-lead" role="status">{t.link.checking}</p>}
   {error&&<p className="form-error" role="alert">{error} {t.link.askAgain}</p>}
   <button type="button" className="text-button" onClick={onCancel}>{email?t.link.notYou:t.link.useEmail}</button>
  </div>
 </main>;
}
