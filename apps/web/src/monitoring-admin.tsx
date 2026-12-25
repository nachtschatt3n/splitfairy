import './monitoring.css';
import {useCallback,useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {Bug,MonitorSmartphone} from 'lucide-react';
import {isTested,type Crash,type CrashList,type SizeList} from '../../../packages/domain/src/monitoring.js';
import {api,ApiError} from './api.js';
import {Button,Empty,dateTime,number} from './common.js';
import {errorText} from './i18n/errors.js';
import {t as feedback} from './i18n/feedback.js';
import {t} from './i18n/monitoring.js';

/** One list of the overview, with a failure of its own. `read` and `ok` never change. */
export function useList<T>(read:()=>Promise<T>,ok:(list:T)=>boolean){
 const [list,setList]=useState<T|null>(null),[error,setError]=useState<{reason:unknown}|null>(null),live=useRef(true);
 useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
 const load=useCallback(async()=>{
  setError(null);
  try{const next=await read();if(!ok(next))throw new Error();if(live.current)setList(next);}
  catch(reason){if(live.current)setError({reason});}
 },[]);
 useEffect(()=>{void load();},[load]);
 return {list,setList,error,load};
}
export const refusal=(reason:unknown,otherwise:string)=>reason instanceof ApiError&&reason.status<500?errorText(reason,otherwise):otherwise;
export function LoadFailed({reason,text,onRetry}:{reason:unknown;text:string;onRetry:()=>void}){
 return <section className="card"><p role="alert">{refusal(reason,text)}</p><Button kind="secondary" onClick={onRetry}>{t.admin.retry}</Button></section>;
}
/** Only the first rows, until somebody asks for the rest. */
const ROWS=10;
function useRows<T>(rows:T[]):[T[],ReactNode]{
 const [all,setAll]=useState(false);
 return [all?rows:rows.slice(0,ROWS),rows.length>ROWS&&<button type="button" className="text-button" aria-expanded={all} onClick={()=>setAll(!all)}>{all?t.admin.fewer:t.admin.all(rows.length)}</button>];
}

/** The errors that nobody handled, for the administrator. */
export function Crashes(){
 const id=useId(),words=t.admin.crashes,heading=useRef<HTMLHeadingElement>(null);
 const {list,setList,error,load}=useList<CrashList>(api.crashes,next=>Array.isArray(next?.crashes));
 const [deleted,setDeleted]=useState(false),[rows,more]=useRows(list?.crashes??[]);
 /** The focus goes to the heading, because the row is gone. */
 const gone=(crash:Crash)=>{setList(now=>now&&{crashes:now.crashes.filter(x=>x.id!==crash.id),total:now.total-1});setDeleted(true);heading.current?.focus();};
 return <section className="reports-part" aria-labelledby={id}><h2 id={id} ref={heading} tabIndex={-1}>{words.title}</h2><p className="helper">{words.lead}</p>
  <p className="helper" role="status">{deleted?words.deleted:list||error?'':words.loading}</p>
  {error&&<LoadFailed reason={error.reason} text={words.couldNotLoad} onRetry={()=>void load()}/>}
  {list&&<div className="card">{rows.length?<ul className="crash-list">{rows.map(crash=><CrashRow key={crash.id} crash={crash} onGone={gone}/>)}</ul>:<Empty icon={<Bug/>} heading={words.empty} body={words.emptyHint}/>}{more}
   {list.total>list.crashes.length&&<p className="helper">{t.admin.more(list.crashes.length,list.total)}</p>}</div>}
 </section>;
}
function CrashRow({crash,onGone}:{crash:Crash;onGone:(crash:Crash)=>void}){
 const words=t.admin.crashes,id=useId(),[busy,setBusy]=useState(false),[failed,setFailed]=useState<{reason:unknown}|null>(null);
 const name=crash.class==='Other'?words.other:crash.class;
 const remove=async()=>{
  if(busy||!window.confirm(words.confirmDelete))return;
  setBusy(true);setFailed(null);
  // Gone already is what was asked for.
  try{await api.deleteCrash(crash.id).catch(reason=>{if(!(reason instanceof ApiError&&reason.code==='CRASH_NOT_FOUND'))throw reason;});onGone(crash);}
  catch(reason){setFailed({reason});setBusy(false);}
 };
 return <li aria-labelledby={id}><div className="crash-head"><h3 id={id}>{name}</h3><span className="check-tag">{words.kinds[crash.kind]}</span></div>
  <p className="crash-place">{crash.place?<code>{crash.place}</code>:words.noPlace}</p>
  <p className="helper">{words.facts(feedback.screens[crash.screen],crash.count,dateTime(crash.lastAt))}</p>
  <p className="helper">{crash.firstBuild||crash.lastBuild?words.builds(crash.firstBuild??feedback.unknown,crash.lastBuild??feedback.unknown):words.noBuild}</p>
  <div className="crash-foot"><details className="advanced"><summary>{words.details}</summary><dl className="report-technical">
    <dt>{words.fields.first}</dt><dd>{dateTime(crash.firstAt)}</dd><dt>{words.fields.browser}</dt><dd>{feedback.families[crash.browser]}</dd><dt>{words.fields.system}</dt><dd>{feedback.families[crash.system]}</dd>
    <dt>{words.fields.at}</dt><dd>{crash.at.length?<ul>{crash.at.map((at,i)=><li key={i}><code>{at}</code></li>)}</ul>:feedback.none}</dd></dl></details>
   <Button kind="delete" busy={busy} label={words.deleteOf(name)} onClick={()=>void remove()}>{t.admin.delete}</Button></div>
  {failed&&<p className="form-error" role="alert">{refusal(failed.reason,t.admin.failed)}</p>}</li>;
}

/** The windows of the people who said yes, for the administrator. */
export function ScreenSizes(){
 const id=useId(),words=t.admin.sizes,{list,error,load}=useList<SizeList>(api.screenSizes,next=>Array.isArray(next?.sizes)),[rows,more]=useRows(list?.sizes??[]);
 return <section className="reports-part" aria-labelledby={id}><h2 id={id}>{words.title}</h2><p className="helper">{words.lead}</p>
  <p className="helper" role="status">{list||error?'':words.loading}</p>
  {error&&<LoadFailed reason={error.reason} text={words.couldNotLoad} onRetry={()=>void load()}/>}
  {list&&<div className="card">{rows.length?<table className="size-table" aria-labelledby={id}><thead><tr><th scope="col">{words.window}</th><th scope="col">{words.days}</th><th scope="col">{words.tested}</th></tr></thead>
    <tbody>{rows.map(size=><tr key={[size.width,size.height,size.ratio,size.device].join(' ')}><th scope="row"><span>{size.width} × {size.height}</span><small>{words.devices[size.device]} · {words.density(number(size.ratio))}</small></th><td>{size.days}</td><td>{isTested(size)?words.near:words.far}</td></tr>)}</tbody></table>
   :<Empty icon={<MonitorSmartphone/>} heading={words.empty} body={words.emptyHint}/>}{more}
   {list.total>list.sizes.length&&<p className="helper">{t.admin.more(list.sizes.length,list.total)}</p>}</div>}
 </section>;
}
