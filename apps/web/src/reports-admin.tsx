import {Fragment,useCallback,useEffect,useRef,useState,type ReactNode} from 'react';
import {ArrowLeft,Check,Copy,Inbox,Mail,RotateCcw} from 'lucide-react';
import {TECHNICAL_FIELDS,type Report,type ReportList,type Technical,type TechnicalField} from '../../../packages/domain/src/reports.js';
import {api,ApiError,reportPictureUrl} from './api.js';
import {Button,Empty,dateTime,number} from './common.js';
import {errorText} from './i18n/errors.js';
import {t} from './i18n/feedback.js';
import './feedback.css';

const lines=(items:ReactNode[])=>items.length?<ul>{items.map((item,i)=><li key={i}>{item}</li>)}</ul>:t.none;
const shown:{[K in TechnicalField]:(value:Technical[K])=>ReactNode}={
 screen:screen=>t.screens[screen],
 screens:screens=>screens.length?screens.map(screen=>t.screens[screen]).join(' › '):t.none,
 requests:requests=>lines(requests.map(r=><>{r.route==='other'?t.otherRequest:<code>{r.method} {r.route}</code>} · {r.status??t.noAnswer}{r.ms!==null&&<> · {t.ms(r.ms)}</>}{r.id&&<><br/><code>{r.id}</code></>}</>)),
 errors:errors=>lines(errors.map(e=><code>{[e.class,...e.at].join(' ')}</code>)),
 build:build=>build?<code>{build}</code>:t.unknown,
 browser:browser=>t.families[browser],system:system=>t.families[system],
 width:width=>width??t.unknown,height:height=>height??t.unknown,ratio:ratio=>ratio===null?t.unknown:number(ratio),
 installed:installed=>installed===null?t.unknown:installed?t.installed:t.inTab,
};
/** The technical part as it is sent and stored, for the sender and for the administrator alike. */
export function TechnicalList({technical,children}:{technical:Technical;children?:ReactNode}){
 return <dl className="report-technical">{children}{TECHNICAL_FIELDS.map(name=><Fragment key={name}><dt>{t.fields[name]}</dt><dd>{(shown[name] as (value:unknown)=>ReactNode)(technical[name])}</dd></Fragment>)}</dl>;
}
export const copied=async(text:string)=>{try{await navigator.clipboard.writeText(text);return true;}catch{return false;}};

/** For a public issue: what the app added, and nothing a person wrote or is. The same in every language. */
export const issueText=({number,kind,technical}:Report)=>['```json',JSON.stringify({number,kind,...Object.fromEntries(TECHNICAL_FIELDS.map(name=>[name,technical[name]]))},null,1),'```',''].join('\n');

/** On the account page of the administrator. */
export function ReportsCard({onOpen}:{onOpen:()=>void}){
 const [open,setOpen]=useState<number|null>(null);
 useEffect(()=>{let live=true;api.reports().then(list=>{if(live&&typeof list.open==='number')setOpen(list.open);}).catch(()=>{});return()=>{live=false;};},[]);
 return <section className="card" aria-labelledby="account-reports"><h2 id="account-reports">{t.admin.card}</h2><p className="helper">{open===null?t.admin.lead:t.admin.open(open)}</p>
  <Button kind="secondary" onClick={onOpen}><Inbox size={16} aria-hidden="true"/> {t.admin.show}</Button></section>;
}

/** What people sent, for the administrator. */
export function Reports({onBack}:{onBack:()=>void}){
 const [list,setList]=useState<ReportList|null>(null),[error,setError]=useState<{reason:unknown}|null>(null),[status,setStatus]=useState<{say:()=>string}|null>(null);
 const heading=useRef<HTMLHeadingElement>(null),live=useRef(true);
 useEffect(()=>{live.current=true;window.scrollTo(0,0);heading.current?.focus({preventScroll:true});return()=>{live.current=false;};},[]);
 const load=useCallback(async()=>{
  setError(null);
  try{const next=await api.reports();if(!Array.isArray(next?.reports))throw new Error();if(live.current)setList(next);}
  catch(reason){if(live.current)setError({reason});}
 },[]);
 useEffect(()=>{void load();},[load]);
 /** Puts a changed report in its place, or takes a deleted one away. The focus goes to the heading, because its card is gone. */
 const change=(before:Report,after:Report|null,say:()=>string)=>{
  setList(now=>now&&{reports:now.reports.flatMap(r=>r.number!==before.number?[r]:after?[after]:[]),total:now.total-(after?0:1),open:now.open-(before.doneAt?0:1)+(after&&!after.doneAt?1:0)});
  setStatus({say});heading.current?.focus();
 };
 const open=list?.reports.filter(r=>!r.doneAt)??[],done=list?.reports.filter(r=>r.doneAt)??[];
 const cards=(reports:Report[])=>reports.map(report=><ReportCard key={report.number} report={report} onChange={change}/>);
 return <div className="account-page reports-page">
  <button type="button" className="text-button account-back" onClick={onBack}><ArrowLeft size={16} aria-hidden="true"/> {t.admin.back}</button>
  <div className="page-heading"><div><h1 ref={heading} tabIndex={-1}>{t.admin.title}</h1><p>{t.admin.lead}</p></div></div>
  <p className="helper" role="status">{status?.say()??(list?t.admin.open(list.open):error?'':t.admin.loading)}</p>
  {error&&<section className="card"><p role="alert">{error.reason instanceof ApiError&&error.reason.status<500?errorText(error.reason,t.admin.couldNotLoad):t.admin.couldNotLoad}</p><Button kind="secondary" onClick={()=>void load()}>{t.admin.retry}</Button></section>}
  {list&&!open.length&&<section className="card"><Empty icon={<Inbox/>} heading={t.admin.empty} body={t.admin.emptyHint}/></section>}
  {cards(open)}
  {done.length>0&&<details className="advanced reports-done"><summary>{t.admin.doneOnes(list!.total-list!.open)}</summary>{cards(done)}</details>}
  {list&&list.total>list.reports.length&&<p className="helper">{t.admin.more(list.reports.length,list.total)}</p>}
 </div>;
}

function ReportCard({report,onChange}:{report:Report;onChange:(before:Report,after:Report|null,say:()=>string)=>void}){
 const {number,kind,sender,technical}=report,id=`report-${number}`;
 const [busy,setBusy]=useState(false),[failed,setFailed]=useState<unknown>(null),[copy,setCopy]=useState<'copied'|'failed'|null>(null),[noPicture,setNoPicture]=useState(false);
 const act=async(work:()=>Promise<void>)=>{if(busy)return;setBusy(true);setFailed(null);try{await work();}catch(reason){setFailed(reason);}finally{setBusy(false);}};
 const finish=()=>act(async()=>{const done=!report.doneAt,after=await api.finishReport(number,done);onChange(report,after,()=>done?t.admin.finished(number):t.admin.reopened(number));});
 const remove=()=>{if(window.confirm(t.admin.confirmDelete(number)))void act(async()=>{
  // Gone already is what was asked for.
  await api.deleteReport(number).catch(reason=>{if(!(reason instanceof ApiError&&reason.code==='REPORT_NOT_FOUND'))throw reason;});
  onChange(report,null,()=>t.admin.deleted(number));
 });};
 return <article className="card report-card" aria-labelledby={id}>
  <div className="report-head"><h2 id={id}>{number}</h2><span className="check-tag">{t.admin.kinds[kind]}</span></div>
  <p className="report-sender">{sender?<><strong><bdi>{sender.name}</bdi></strong> <span>{sender.email}</span></>:t.admin.senderGone}</p>
  <p className="helper">{t.admin.facts(t.screens[technical.screen],technical.build??t.unknown,dateTime(report.createdAt))}</p>
  <p className="report-text" dir="auto">{report.text}</p>
  {report.picture&&(noPicture?<p className="helper">{t.admin.pictureFailed}</p>:<a className="report-picture" href={reportPictureUrl(number)} target="_blank" rel="noreferrer"><img src={reportPictureUrl(number)} alt={t.admin.pictureAlt} loading="lazy" onError={()=>setNoPicture(true)}/></a>)}
  <details className="advanced"><summary>{t.admin.technical}</summary><TechnicalList technical={technical}/></details>
  <div className="report-actions">
   <Button kind={report.doneAt?'secondary':'primary'} busy={busy} onClick={()=>void finish()}>{report.doneAt?<RotateCcw size={16} aria-hidden="true"/>:<Check size={16} aria-hidden="true"/>} {report.doneAt?t.admin.reopen:t.admin.finish}</Button>
   {sender&&<a className="btn btn-secondary" href={`mailto:${encodeURIComponent(sender.email).replace('%40','@')}?subject=${encodeURIComponent(t.admin.subject(number))}`}><Mail size={16} aria-hidden="true"/> {t.admin.answer}</a>}
   <Button kind="secondary" onClick={()=>void copied(issueText(report)).then(done=>setCopy(done?'copied':'failed'))}><Copy size={16} aria-hidden="true"/> {copy==='copied'?t.copied:t.admin.copy}</Button>
   <Button kind="delete" busy={busy} onClick={remove}>{t.admin.delete}</Button>
  </div>
  <p className="helper" role="status">{copy==='copied'?t.admin.copyHint:copy==='failed'?t.admin.copyFailed:''}</p>
  {failed!==null&&<p className="form-error" role="alert">{failed instanceof ApiError&&failed.status<500?errorText(failed,t.admin.failed):t.admin.failed}</p>}
 </article>;
}
