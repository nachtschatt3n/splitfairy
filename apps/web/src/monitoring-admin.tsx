import './monitoring.css';
import {useCallback,useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {Bug,ChartNoAxesColumn} from 'lucide-react';
import {isTested,START_STEPS,STATISTICS_LIMITS,type Crash,type CrashList,type StatisticsList} from '../../../packages/domain/src/monitoring.js';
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
/** `of` says which list it is, because there are several on the page. */
function useRows<T>(rows:T[],of:string):[T[],ReactNode]{
 const [all,setAll]=useState(false);
 return [all?rows:rows.slice(0,ROWS),rows.length>ROWS&&<button type="button" className="text-button" aria-expanded={all} aria-label={`${all?t.admin.fewer:t.admin.all(rows.length)}: ${of}`} onClick={()=>setAll(!all)}>{all?t.admin.fewer:t.admin.all(rows.length)}</button>];
}

/** The errors that nobody handled, for the administrator. */
export function Crashes(){
 const id=useId(),words=t.admin.crashes,heading=useRef<HTMLHeadingElement>(null);
 const {list,setList,error,load}=useList<CrashList>(api.crashes,next=>Array.isArray(next?.crashes));
 const [deleted,setDeleted]=useState(false),[rows,more]=useRows(list?.crashes??[],words.title);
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

type Row={name:string;count:number};
/** One table of counts. The bar compares a row with the highest of its group, and there is no sum (see FUNCTIONS in monitoring.ts). */
function Counts({words,groups}:{words:{title:string;name:string;count:string};groups:{title?:string;rows:Row[]}[]}){
 const id=useId(),filled=groups.filter(group=>group.rows.length),[single,more]=useRows(filled.length===1?filled[0].rows:[],words.title);
 return <section className="card" aria-labelledby={id}><h3 id={id}>{words.title}</h3>
  {filled.length?<table className="count-table" aria-labelledby={id}><thead><tr><th scope="col">{words.name}</th><th scope="col">{words.count}</th></tr></thead>
   {filled.map(({title,rows},i)=>{const most=Math.max(...rows.map(row=>row.count));return <tbody key={i}>{title&&<tr className="count-group"><th scope="rowgroup" colSpan={2}>{title}</th></tr>}
    {(filled.length===1?single:rows).map(row=><tr key={row.name}><th scope="row">{row.name}<i aria-hidden="true" style={{width:`${row.count/most*100}%`}}/></th><td>{number(row.count)}</td></tr>)}</tbody>;})}</table>
   :<p className="helper">{t.admin.statistics.none}</p>}{more}</section>;
}
/** How the people who said yes use the app, for the administrator. */
export function Statistics(){
 const id=useId(),words=t.admin.statistics,{list,error,load}=useList<StatisticsList>(api.statistics,next=>!!next?.counts&&Array.isArray(next.windows));
 const [rows,more]=useRows(list?.windows??[],words.windows.title),counts=list?.counts;
 const named=<T extends string>(from:{name:T;count:number}[],names:Record<T,string>):Row[]=>from.map(({name,count})=>({name:names[name],count}));
 return <section className="reports-part" aria-labelledby={id}><h2 id={id}>{words.title}</h2><p className="helper">{words.lead(STATISTICS_LIMITS.days)}</p>
  <p className="helper" role="status">{list||error?'':words.loading}</p>
  {error&&<LoadFailed reason={error.reason} text={words.couldNotLoad} onRetry={()=>void load()}/>}
  {counts&&(rows.length||Object.values(counts).some(kind=>kind.length)?<div className="count-cards">
   <Counts words={words.pages} groups={[{rows:named(counts.page,feedback.screens)}]}/>
   <Counts words={words.functions} groups={[{rows:named(counts.function,words.function)}]}/>
   <Counts words={words.starts} groups={[{rows:named(START_STEPS.flatMap(step=>counts.start.filter(x=>x.name===step)),words.start)}]}/>
   <Counts words={words.devices} groups={[{title:words.groups.browser,rows:named(counts.browser,feedback.families)},{title:words.groups.system,rows:named(counts.system,feedback.families)},
    {title:words.groups.language,rows:named(counts.language,words.language)},{title:feedback.fields.installed,rows:named(counts.installed,{app:feedback.installed,tab:feedback.inTab})}]}/>
   <section className="card count-windows" aria-labelledby={`${id}-w`}><h3 id={`${id}-w`}>{words.windows.title}</h3>
    {rows.length?<table className="count-table" aria-labelledby={`${id}-w`}><thead><tr><th scope="col">{words.windows.name}</th><th scope="col">{words.windows.count}</th><th scope="col">{words.windows.tested}</th></tr></thead>
     <tbody>{rows.map(x=><tr key={[x.width,x.height,x.ratio,x.device].join(' ')}><th scope="row"><span>{x.width} × {x.height}</span><small>{words.device[x.device]} · {words.density(number(x.ratio))}</small></th><td>{number(x.days)}</td><td>{isTested(x)?words.near:words.far}</td></tr>)}</tbody></table>
     :<p className="helper">{words.none}</p>}{more}
    {list.windowsTotal>list.windows.length&&<p className="helper">{t.admin.more(list.windows.length,list.windowsTotal)}</p>}</section></div>
   :<div className="card"><Empty icon={<ChartNoAxesColumn/>} heading={words.empty} body={words.emptyHint}/></div>)}
 </section>;
}
