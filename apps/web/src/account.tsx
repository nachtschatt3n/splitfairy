import {useEffect,useRef,useState,type FormEvent} from 'react';
import {ArrowLeft,MessageSquareText,RefreshCw} from 'lucide-react';
import type {TripView,User} from '../../../packages/domain/src/model.js';
import {DeviceSettings} from './access.js';
import {runningBuild} from './build.js';
import {Button,Notice,getDisplay,type DisplaySettings} from './common.js';
import {errorText} from './i18n/errors.js';
import {t as common} from './i18n/common.js';
import {t} from './i18n/account.js';
import type {Language} from '../../../packages/domain/src/language.js';
import {ReportsCard} from './reports-admin.js';
import {AccessTokens} from './tokens.js';
import {StatisticsSetting,type AnswerStatistics} from './statistics.js';
import {openFeedback} from './trace.js';
import {applyUpdate,checkForUpdate,type UpdateCheck} from './update.js';
import {LanguageField,type Rename} from './welcome.js';

/** Your name as the group sees it, and your language. Both belong to the account. */
function Profile({user,onRename}:{user:User;onRename:Rename}){
 const [name,setName]=useState(user.name),[language,setLanguage]=useState<Language|''>(user.language??''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const unsaved=name!==user.name||language!==(user.language??'');
 const submit=async(e:FormEvent)=>{
  e.preventDefault();if(busy||!name.trim())return;setBusy(true);setError('');
  try{const saved=await onRename(name.trim(),language===(user.language??'')?undefined:language||null);if(saved){setName(saved.name);setLanguage(saved.language??'');}}
  catch(err){setError(errorText(err,common.couldNotSave));}finally{setBusy(false);}
 };
 return <form className="form-stack" onSubmit={submit} data-unsaved={unsaved||undefined}>
  <label>{t.name}<input value={name} onChange={e=>setName(e.target.value)} autoComplete="name" aria-describedby="account-name-hint" required/></label>
  <p className="helper" id="account-name-hint">{t.nameHint}</p>
  <LanguageField value={language} onChange={setLanguage}/>
  {error&&<p className="form-error" role="alert">{error}</p>}
  <div><Button type="submit">{common.save}</Button></div>
 </form>;
}

/** Which build this device runs, and whether the server has a newer one. */
function Version(){
 const [state,setState]=useState<UpdateCheck|'idle'|'checking'|'updating'>('idle');
 const build=runningBuild();
 const check=async()=>{if(state==='checking')return;setState('checking');setState(await checkForUpdate());};
 return <section className="card" aria-labelledby="account-version"><h2 id="account-version">{t.version}</h2>
  <p>{build?t.build(build):t.developmentBuild}</p>
  <p className="helper" role="status">{state==='idle'?t.updatesHint:state==='newer'?common.updateReady:state==='updating'?common.updating:t.updates[state]}</p>
  {state==='newer'||state==='updating'
   ?<Button disabled={state==='updating'} onClick={()=>{setState('updating');void applyUpdate();}}><RefreshCw size={16} aria-hidden="true"/> {common.updateNow}</Button>
   :<Button kind="secondary" onClick={()=>void check()}><RefreshCw size={16} aria-hidden="true"/> {t.check}</Button>}
 </section>;
}

/**
 * Everything about the person, not about a trip. `user` is missing after a start without a connection: then
 * only what this device knows can be shown. `view` is the trip that is open behind this page, if any.
 */
export function Account({user,view,back,onBack,onRename,onDisplay,onLogout,onReconnect,onReports,onOffline,onStatistics}:{user:User|null|undefined;view:TripView|null;back:string|null;onBack:()=>void;onRename:Rename;onDisplay:(next:DisplaySettings)=>void;onLogout:()=>void;onReconnect:()=>Promise<void>;/** To what people sent, for the administrator. */onReports:()=>void;/** Offline access was turned on. */onOffline:()=>void;onStatistics:AnswerStatistics}){
 const heading=useRef<HTMLHeadingElement>(null);
 // The page replaces another one, so start at its top, for the eyes and for a screen reader.
 useEffect(()=>{window.scrollTo(0,0);heading.current?.focus({preventScroll:true});},[]);
 const display=getDisplay();
 return <div className="account-page">
  <button type="button" className="text-button account-back" onClick={onBack}><ArrowLeft size={16} aria-hidden="true"/> {back?t.backTo(back):t.backToTrips}</button>
  <div className="page-heading"><div><h1 ref={heading} tabIndex={-1}>{t.title}</h1><p>{t.lead}</p></div></div>
  {!user&&<Notice><span>{t.offline}</span><button type="button" className="text-button" onClick={()=>void onReconnect()}>{t.tryAgain}</button></Notice>}
  <div className="two-column">
   <div className="account-column">
    {user&&<section className="card" aria-labelledby="account-you"><h2 id="account-you">{t.you}</h2>
     <p>{t.email} <strong>{user.email}</strong></p><p className="helper">{t.emailHint}</p>
     <Profile user={user} onRename={onRename}/>
    </section>}
    <section className="card" aria-labelledby="account-display"><h2 id="account-display">{t.display.title}</h2>
     <div className="form-stack">
      <label>{t.display.dates}<select value={display.date} onChange={e=>onDisplay({...display,date:e.target.value as DisplaySettings['date']})}>{(['dmy','written','iso'] as const).map(x=><option key={x} value={x}>{t.display.dateStyles[x]}</option>)}</select></label>
      <label>{t.display.times}<select value={display.time} onChange={e=>onDisplay({...display,time:e.target.value as DisplaySettings['time']})}>{(['24h','12h'] as const).map(x=><option key={x} value={x}>{t.display.timeStyles[x]}</option>)}</select></label>
     </div>
     <p className="helper">{t.display.colours}</p>
    </section>
    {user&&<StatisticsSetting key={user.id} user={user} onAnswer={onStatistics}/>}
   </div>
   <div className="account-column">
    <section className="card" aria-labelledby="account-device"><h2 id="account-device">{t.device}</h2><DeviceSettings view={view} onEnabled={onOffline}/></section>
    <Version/>
    <section className="card" aria-labelledby="account-feedback"><h2 id="account-feedback">{t.feedback.title}</h2><p className="helper">{t.feedback.hint}</p>
     <Button kind="secondary" onClick={()=>void openFeedback()}><MessageSquareText size={16} aria-hidden="true"/> {common.feedback.open}</Button></section>
    {user?.admin&&<ReportsCard key={user.id} onOpen={onReports}/>}
   </div>
  </div>
  {user&&<section className="card" aria-labelledby="account-tokens"><h2 id="account-tokens">{t.tokens}</h2><AccessTokens key={user.id}/></section>}
  <section className="card" aria-labelledby="account-leave"><h2 id="account-leave">{t.signOut}</h2>
   <p className="helper">{t.signOutHint}</p>
   <div className="account-row"><span>{user&&t.signedInAs(user.email)}</span><Button kind="secondary" onClick={onLogout}>{t.signOut}</Button></div>
  </section>
 </div>;
}
