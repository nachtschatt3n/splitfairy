import './monitoring.css';
import {useEffect,useId,useRef,useState} from 'react';
import type {User} from '../../../packages/domain/src/model.js';
import {monitoringPaths,windowSize} from '../../../packages/domain/src/monitoring.js';
import {Button,today} from './common.js';
import {t as common} from './i18n/common.js';
import {errorText} from './i18n/errors.js';
import {t} from './i18n/monitoring.js';
import {deviceKind} from './trace.js';

/** Screen sizes: the question, the setting and the count (docs/architecture/decisions/018-feedback-and-monitoring.md). */
/** The day of the last count on this device, whoever was signed in. Nothing else about it is kept here. */
const DAY='splitfairy-screens-day';
/**
 * Counts the window of this device, once a day. The day is kept before anything is sent, so an answer that is lost cannot
 * make a second count, and without storage nothing is counted. Signed in, because the server checks the yes. Not with
 * `request` in api.ts: feedback would say that it was sent.
 */
export async function countScreen(owner:string,refused:()=>void){
 try{
  const size=windowSize(innerWidth,innerHeight,devicePixelRatio,deviceKind(navigator.userAgent,navigator.maxTouchPoints)),day=today();
  if(!size||!navigator.onLine||localStorage.getItem(DAY)===day)return;
  localStorage.setItem(DAY,day);
  const {status}=await fetch(`/api/v1${monitoringPaths.sendSize}`,{method:'POST',headers:{'Content-Type':'application/json','X-Splitfairy-Account':owner},body:JSON.stringify(size),credentials:'same-origin',referrerPolicy:'no-referrer',keepalive:true,signal:AbortSignal.timeout(10_000)});
  // The yes was taken back on another device, so nothing was counted.
  if(status===403){localStorage.removeItem(DAY);refused();}
 }catch{/* not counted today */}
}
/** `again` asks the server who this is, and with it for an answer that was given on another device. */
export function useScreenCount(user:User|null|undefined,offline:boolean,again:()=>void){
 const ask=useRef(again);ask.current=again;
 const id=offline?undefined:user?.id,yes=user?.screens;
 useEffect(()=>{
  if(!id||yes===false)return;
  const visible=()=>document.visibilityState==='visible',count=()=>{if(yes&&visible())void countScreen(id,()=>ask.current());};
  // An app can stay open for days.
  const back=()=>{if(yes)count();else if(visible())ask.current();};
  count();document.addEventListener('visibilitychange',back);window.addEventListener('focus',count);
  return()=>{document.removeEventListener('visibilitychange',back);window.removeEventListener('focus',count);};
 },[id,yes]);
}

/** Throws when the answer could not be kept. */
export type AnswerScreens=(yes:boolean)=>Promise<void>;
/** Both answers look the same. `now` is the one that was given before. */
function Answers({now,labelledBy,onAnswer,onKept}:{now?:boolean;labelledBy:string;onAnswer:AnswerScreens;onKept?:()=>void}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const answer=async(yes:boolean)=>{
  if(busy||yes===now)return;
  setBusy(true);setError('');
  try{await onAnswer(yes);onKept?.();}catch(reason){setError(errorText(reason,common.couldNotSave));}finally{setBusy(false);}
 };
 return <><div className="screens-answers" role="group" aria-labelledby={labelledBy}>{([[true,t.yes],[false,t.no]] as const).map(([yes,text])=>onKept
   ?<Button key={text} kind="secondary" busy={busy} onClick={()=>void answer(yes)}>{text}</Button>
   :<button key={text} type="button" className={now===yes?'on':undefined} aria-pressed={now===yes} aria-busy={busy||undefined} onClick={()=>void answer(yes)}>{text}</button>)}</div>
  {error&&<p className="form-error" role="alert">{error}</p>}</>;
}
/** The question, at the end of a page until it is answered. It needs a connection, so without one it is not asked. */
export function ScreensCard({user,offline,onAnswer}:{user:User|null|undefined;offline:boolean;onAnswer:AnswerScreens}){
 const id=useId(),said=useRef<HTMLParagraphElement>(null),[kept,setKept]=useState(false);
 // The buttons are gone, so the keyboard goes on from here.
 useEffect(()=>{if(kept)said.current?.focus({preventScroll:true});},[kept]);
 if(kept)return <p className="screens-kept" ref={said} tabIndex={-1} role="status">{t.kept}</p>;
 if(!user||offline||user.screens!==undefined)return null;
 return <section className="screens-card" aria-labelledby={id}><h2 id={id}>{t.question}</h2><p>{t.what}</p><p>{t.who}</p><Answers labelledBy={id} onAnswer={onAnswer} onKept={()=>setKept(true)}/></section>;
}
/** The same on the account page, where it can be changed. */
export function ScreensSetting({user,onAnswer}:{user:User;onAnswer:AnswerScreens}){
 const id=useId(),{screens}=user;
 return <section className="card screens-setting" aria-labelledby={id}><h2 id={id}>{t.setting}</h2><p id={`${id}-q`}>{t.question}</p>
  <Answers now={screens} labelledBy={`${id}-q`} onAnswer={onAnswer}/>
  <p role="status">{t.now[screens===undefined?'open':screens?'yes':'no']}</p><p className="helper">{t.what} {t.who}</p></section>;
}
