import './monitoring.css';
import {useEffect,useId,useRef,useState} from 'react';
import type {User} from '../../../packages/domain/src/model.js';
import {Button} from './common.js';
import {allowCounting,counting,sendDays} from './counting.js';
import {t as common} from './i18n/common.js';
import {errorText} from './i18n/errors.js';
import {t} from './i18n/monitoring.js';

/** How the app is used: the question and the setting (docs/architecture/decisions/018-feedback-and-monitoring.md). counting.ts counts. */
/** Follows the answer of the account and sends the finished days. `again` asks the server who this is, and with it for an answer
 *  that was given on another device. */
export function useStatistics(user:User|null|undefined,offline:boolean,again:()=>void){
 const ask=useRef(again);ask.current=again;
 // Only a user the server has just sent: another tab may have taken the yes back since the last one.
 useEffect(()=>{if(user)allowCounting(user.id,user.statistics===true);},[user]);
 const id=offline?undefined:user?.id,yes=user?.statistics;
 useEffect(()=>{
  if(!id||yes===false)return;
  const visible=()=>document.visibilityState==='visible',send=()=>{if(yes&&visible())void sendDays(id,()=>ask.current());};
  // An app can stay open for days.
  const back=()=>{if(!visible())return;if(yes&&counting())send();else ask.current();};
  send();document.addEventListener('visibilitychange',back);window.addEventListener('focus',send);
  return()=>{document.removeEventListener('visibilitychange',back);window.removeEventListener('focus',send);};
 },[id,yes]);
}

/** Throws when the answer could not be kept. */
export type AnswerStatistics=(yes:boolean)=>Promise<void>;
/** Both answers look the same. `now` is the one that was given before. */
function Answers({now,labelledBy,onAnswer,onKept}:{now?:boolean;labelledBy:string;onAnswer:AnswerStatistics;onKept?:()=>void}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const answer=async(yes:boolean)=>{
  if(busy||yes===now)return;
  setBusy(true);setError('');
  try{await onAnswer(yes);onKept?.();}catch(reason){setError(errorText(reason,common.couldNotSave));}finally{setBusy(false);}
 };
 return <><div className="statistics-answers" role="group" aria-labelledby={labelledBy}>{([[true,t.yes],[false,t.no]] as const).map(([yes,text])=>onKept
   ?<Button key={text} kind="secondary" busy={busy} onClick={()=>void answer(yes)}>{text}</Button>
   :<button key={text} type="button" className={now===yes?'on':undefined} aria-pressed={now===yes} aria-busy={busy||undefined} onClick={()=>void answer(yes)}>{text}</button>)}</div>
  {error&&<p className="form-error" role="alert">{error}</p>}</>;
}
/** The question, at the end of a page until it is answered. It needs a connection, so without one it is not asked. */
export function StatisticsCard({user,offline,onAnswer}:{user:User|null|undefined;offline:boolean;onAnswer:AnswerStatistics}){
 const id=useId(),said=useRef<HTMLParagraphElement>(null),[kept,setKept]=useState(false);
 // The buttons are gone, so the keyboard goes on from here.
 useEffect(()=>{if(kept)said.current?.focus({preventScroll:true});},[kept]);
 if(kept)return <p className="statistics-kept" ref={said} tabIndex={-1} role="status">{t.kept}</p>;
 if(!user||offline||user.statistics!==undefined)return null;
 return <section className="statistics-card" aria-labelledby={id}><h2 id={id}>{t.question}</h2><p>{t.what}</p><p>{t.who}</p><Answers labelledBy={id} onAnswer={onAnswer} onKept={()=>setKept(true)}/></section>;
}
/** The same on the account page, where it can be changed. */
export function StatisticsSetting({user,onAnswer}:{user:User;onAnswer:AnswerStatistics}){
 const id=useId(),{statistics}=user;
 return <section className="card statistics-setting" aria-labelledby={id}><h2 id={id}>{t.setting}</h2><p id={`${id}-q`}>{t.question}</p>
  <p className="helper">{t.what}</p><p className="helper">{t.who}</p>
  <Answers now={statistics} labelledBy={`${id}-q`} onAnswer={onAnswer}/>
  <p role="status">{t.now[statistics===undefined?'open':statistics?'yes':'no']}</p></section>;
}
