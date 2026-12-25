import {useCallback,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {Landmark} from 'lucide-react';
import {entryOf,type Expense,type Trip} from '../../../packages/domain/src/model.js';
import {MAX_STATEMENT_BYTES,STATEMENT_COLUMNS,StatementError,nearTrip,parseStatement,rowKey,suggester,type WiseLink,type WiseRow} from '../../../packages/domain/src/wise.js';
import {api,ApiError} from './api.js';
import {Button,Sheet,fmt,list,money} from './common.js';
import {formatCurrency} from './currency.js';
import {statementAmount} from './format.js';
import {errorText} from './i18n/errors.js';
import {t as common} from './i18n/common.js';
import {t} from './i18n/wise.js';
import {useLanguage} from './language.js';
import {localDb} from './offline.js';
import './wise.css';

const PAGE=100;
/** For searching: amounts have spaces of their own kind. */
const plain=(text:string)=>text.replace(/\s+/g,' ').trim().toLowerCase();
const titleOf=(expense:Expense|undefined)=>expense?.title??t.gone;
/** The ledger amount, with what was paid beside it. */
const amounts=(expense:Expense,trip:Trip)=>{const paid=entryOf(expense),own=formatCurrency(expense.total,trip.currency);return paid?`${own} (${formatCurrency(paid.total,paid.currency)})`:own;};
/** Why a file was refused. A header is described in our own column names, never in the file's. */
function problemText({reason,line,header}:StatementError){
 const names=(columns:readonly string[])=>list(columns.map(t.column)),missing=header?.missing??[],none=missing.length===STATEMENT_COLUMNS.length;
 const said=[t.problems[reason],...(!header?[]:none?[t.header.nothing(missing.length,names(STATEMENT_COLUMNS.slice(0,2)))]:
  [...(missing.length?[t.header.missing(names(missing))]:[]),...(header.repeated.length?[t.header.repeated(names(header.repeated))]:[]),...(header.unknown?[t.header.unknown(header.unknown)]:[])])].join(' ');
 return line?t.onLine(said,line):said;
}
/** Only a refusal with a code says what is wrong. Anything else can be tried again. */
const failure=(reason:unknown)=>!(reason instanceof ApiError)||reason.status>=500?t.failed:reason.code?errorText(reason,t.failed):reason.status===400||reason.status===403?t.refused:t.failed;

type MarkProps={tripId:string;expenseId:string};
type CardProps={trip:Trip;email:string|undefined;onSignedOut:()=>void};
// Both start over when the account changes, and drop an answer that comes after that, so nothing of one person can reach the next.
/** On an expense, for the person who linked it. Everyone else's answer from the server has no such link. */
export const WiseMark=(props:MarkProps)=><Mark key={localDb?.owner} {...props}/>;
export const WiseCard=(props:CardProps)=><Card key={localDb?.owner} {...props}/>;

function Mark({tripId,expenseId}:MarkProps){
 const [links,setLinks]=useState<WiseLink[]>([]);
 useEffect(()=>{
  const session=localDb;let live=true;setLinks([]);
  // An extra, so nothing is said when it cannot be loaded.
  api.wiseLinks().then(all=>{if(live&&session===localDb&&Array.isArray(all))setLinks(all.filter(l=>l.tripId===tripId&&l.expenseId===expenseId));}).catch(()=>{});
  return()=>{live=false;};
 },[tripId,expenseId]);
 if(!links.length)return null;
 return <div className="wise-mark"><strong>{t.mark}</strong>{links.map(l=><div key={l.id}>{statementAmount(l.amount,l.currency)} · {fmt(l.date)}</div>)}<small>{t.markPrivate}</small></div>;
}

function Card(props:CardProps){
 const [open,setOpen]=useState(false);
 return <section className="card narrow-card wise-card" aria-label={t.title}>
  <div className="card-head"><div><span className="eyebrow">{t.eyebrow}</span><h2>{t.title}</h2></div></div>
  <p className="helper">{t.card}</p>
  <Button kind="secondary" onClick={()=>setOpen(true)}><Landmark size={17}/> {t.open}</Button>
  {open&&<WiseSheet {...props} onClose={()=>setOpen(false)}/>}
 </section>;
}

/** Everything here lives in memory: the file's rows, what was hidden and the links are gone when the sheet closes. */
function WiseSheet({trip,email,onSignedOut,onClose}:CardProps&{onClose:()=>void}){
 const [links,setLinks]=useState<WiseLink[]|null>(null),[failed,setFailed]=useState(false),[busy,setBusy]=useState(false),[status,setStatus]=useState<{say:()=>string}|null>(null);
 const language=useLanguage();
 const [file,setFile]=useState<{rows:WiseRow[];skipped:number}|null>(null),[problem,setProblem]=useState<StatementError|null>(null);
 const [hidden,setHidden]=useState<ReadonlySet<string>>(new Set()),[touched,setTouched]=useState<ReadonlySet<string>>(new Set()),[error,setError]=useState<{key:string;reason:unknown}|null>(null);
 const [all,setAll]=useState(false),[others,setOthers]=useState(false),[query,setQuery]=useState(''),[limit,setLimit]=useState(PAGE);
 // Texts are made while rendering, so that they follow the language. Whose screen this is decides what still counts.
 const live=useRef(true),[session]=useState(localDb),mine=()=>live.current&&session===localDb,picks=useRef(0),linkedHead=useRef<HTMLHeadingElement>(null),matchHead=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
 const signedOut=(reason:unknown)=>{if(!(reason instanceof ApiError&&reason.status===401))return false;onClose();onSignedOut();return true;};
 const load=useCallback(async()=>{
  setFailed(false);
  try{const all=await api.wiseLinks();if(!Array.isArray(all))throw new Error();if(mine())setLinks(all);}
  catch(reason){if(mine()&&!signedOut(reason))setFailed(true);}
 },[]);
 useEffect(()=>{void load();},[load]);
 useEffect(()=>{if(!failed)return;const again=()=>void load();window.addEventListener('online',again);return()=>window.removeEventListener('online',again);},[failed,load]);

 const expenses=useMemo(()=>new Map(trip.expenses.map(e=>[e.id,e])),[trip.expenses]);
 const here=useMemo(()=>(links??[]).filter(l=>l.tripId===trip.id),[links,trip.id]);
 const suggest=useMemo(()=>suggester(trip,email,links??[]),[trip,email,links]);
 const rows=useMemo(()=>{
  const byKey=new Map<string,WiseLink[]>(),byReference=new Map<string,WiseLink[]>();
  for(const l of links??[])for(const [map,key] of [[byKey,rowKey(l)],[byReference,l.reference]] as const)map.set(key,[...map.get(key)??[],l]);
  const words=plain(query);
  return (file?.rows??[]).filter(row=>(all||nearTrip(trip,row))&&(!words||plain(`${row.text} ${row.reference} ${statementAmount(row.amount,row.currency)} ${money(row.amount)}`).includes(words)))
   .sort((a,b)=>b.date.localeCompare(a.date)).map(row=>{
    const key=rowKey(row),same=byKey.get(key)??[],linked=same.filter(l=>l.tripId===trip.id);
    // A link to a voided expense no longer settles the row, so it is offered for the replacement.
    const matched=linked.some(l=>expenses.get(l.expenseId)?.status!=='void');
    return {key,row,linked,elsewhere:same.length>linked.length,sibling:(byReference.get(row.reference)?.length??0)>same.length,suggestion:matched?undefined:suggest(row)[0]};
   });
 // Searching covers amounts as they are written in the language on screen.
 },[file,links,all,query,trip,expenses,suggest,language]);
 const visible=rows.filter(r=>!hidden.has(r.key)),first=visible.filter(r=>r.suggestion||touched.has(r.key)),rest=visible.filter(r=>!first.includes(r));
 const showRest=others||!!query.trim();

 const pick=async(chosen:File|undefined)=>{
  if(!chosen)return;
  // Reading can take a while, so an earlier file must not replace a later one.
  const turn=++picks.current,latest=()=>mine()&&turn===picks.current;
  setFile(null);setProblem(null);setHidden(new Set());setTouched(new Set());setError(null);setStatus(null);setQuery('');setOthers(false);setLimit(PAGE);
  try{
   if(chosen.size>MAX_STATEMENT_BYTES)throw new StatementError('size');
   const bytes=new Uint8Array(await chosen.arrayBuffer());
   if(latest())setFile(parseStatement(bytes));
  }catch(reason){
   if(latest())setProblem(reason instanceof StatementError?reason:new StatementError('text'));
  }
 };
 /** One change at a time; a failure leaves everything as it was. Says whether it worked. */
 const change=async(key:string,work:()=>Promise<void>)=>{
  if(busy)return false;
  setBusy(true);setError(null);setStatus(null);
  try{await work();return true;}
  catch(reason){if(mine()&&!signedOut(reason))setError({key,reason});return false;}
  finally{if(live.current)setBusy(false);}
 };
 const link=({key,row,suggestion}:typeof rows[number],expense:Expense,from:HTMLElement|null)=>change(key,async()=>{
  const saved=await api.linkWise({tripId:trip.id,expenseId:expense.id,reference:row.reference,date:row.date,amount:row.amount,currency:row.currency});
  if(!mine())return;
  // A row from the suggestions stays among them, so the list does not jump under someone's finger.
  if(suggestion)setTouched(set=>new Set(set).add(key));setLinks(all=>[...(all??[]).filter(l=>l.id!==saved.id),saved]);setStatus({say:()=>t.nowLinked(row.text||t.unnamed,expense.title)});from?.focus();
 });
 const unlink=(l:WiseLink)=>{
  const expense=expenses.get(l.expenseId);
  if(window.confirm(t.confirmUnlink(titleOf(expense))))void change(l.id,async()=>{
   await api.unlinkWise(l.id);if(!mine())return;
   setLinks(all=>(all??[]).filter(x=>x.id!==l.id));setStatus({say:()=>t.unlinked(titleOf(expense))});linkedHead.current?.focus();
  });
 };
 const hide=(key:string)=>{setHidden(h=>new Set(h).add(key));setStatus({say:()=>t.hiddenOne});matchHead.current?.focus();};
 const listed=(items:typeof rows)=><ul className="wise-list">{items.slice(0,limit).map(item=><Row key={item.key} row={item.row} linked={item.linked} elsewhere={item.elsewhere} sibling={item.sibling} suggestion={item.suggestion} trip={trip} expenses={expenses} busy={busy} error={error?.key===item.key?failure(error.reason):''} onLink={(expense,from)=>link(item,expense,from)} onHide={()=>hide(item.key)}/>)}</ul>;

 // Nobody may tell from a report that this was open (decision 014).
 return <Sheet title={t.title} eyebrow={t.eyebrow} screen={null} onClose={onClose}><div className="wise-sheet">
  <h3 ref={linkedHead} tabIndex={-1}>{t.linked}</h3>
  {failed?<><p role="alert">{t.offline}</p><Button kind="secondary" onClick={()=>void load()}>{t.retry}</Button></>:!links?<p className="helper" role="status">{t.loading}</p>:!here.length?<p className="helper">{t.noLinks}</p>:
   <ul className="wise-list">{here.map(l=>{const expense=expenses.get(l.expenseId),title=titleOf(expense);return <li key={l.id}>
    <Line title={expense?.title??t.goneTitle} note={`${fmt(l.date)} · ${l.reference}`} amount={statementAmount(l.amount,l.currency)} small={expense&&t.expenseNow(amounts(expense,trip))} tag={expense?.status==='void'?t.voided:''}/>
    <div className="wise-actions"><button type="button" className="text-button" disabled={busy} aria-label={t.unlinkLabel(l.reference,title)} onClick={()=>unlink(l)}>{t.unlink}</button></div>
    {error?.key===l.id&&<p className="form-error" role="alert">{failure(error.reason)}</p>}
   </li>;})}</ul>}
  {links&&<>
   <h3>{t.choose}</h3>
   <p className="helper">{t.howTo}</p>
   <div className="form-stack"><label>{t.file}<input type="file" accept=".csv,text/csv,text/comma-separated-values,application/csv,application/vnd.ms-excel" onClick={e=>{e.currentTarget.value='';/* so the same file can be picked again */}} onChange={e=>void pick(e.currentTarget.files?.[0])}/></label></div>
   {problem&&<p className="form-error" role="alert">{problemText(problem)}</p>}
  </>}
  {links&&file&&<>
   <h3 ref={matchHead} tabIndex={-1}>{t.toMatch}</h3>
   <p className="helper">{t.nothingNeeded} {t.found(visible.length)}{file.skipped>0&&<> {t.skipped(file.skipped)}</>}</p>
   <div className="form-stack">
    <label>{t.search}<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <label className="check-label"><input type="checkbox" checked={all} onChange={e=>setAll(e.target.checked)}/> {t.allDates}</label>
   </div>
   {!visible.length?<p className="helper">{t.noRows}</p>:first.length?listed(first):!showRest&&<p className="helper">{t.noSuggestions}</p>}
   {rest.length>0&&!query.trim()&&<button type="button" className="text-button" aria-expanded={others} onClick={()=>setOthers(!others)}>{others?t.hideOthers:t.others(rest.length)}</button>}
   {rest.length>0&&showRest&&listed(rest)}
   {Math.max(first.length,showRest?rest.length:0)>limit&&<Button kind="secondary" onClick={()=>setLimit(limit+PAGE)}>{t.more}</Button>}
   {hidden.size>0&&<div><button type="button" className="text-button" onClick={()=>{setHidden(new Set());setStatus(null);}}>{t.hidden(hidden.size)}</button></div>}
  </>}
  <p className="helper" role="status">{status?.say()}</p>
 </div></Sheet>;
}

function Line({title,note,amount,small,tag}:{title:string;note:string;amount:string;small?:ReactNode;tag?:string}){
 return <div className="wise-line"><div><strong><bdi>{title}</bdi></strong><small>{tag&&<><span className="check-tag">{tag}</span> </>}{note}</small></div><b className="row-amount">{amount}{small&&<small>{small}</small>}</b></div>;
}

function Row({row,linked,elsewhere,sibling,suggestion,trip,expenses,busy,error,onLink,onHide}:{row:WiseRow;linked:WiseLink[];elsewhere:boolean;sibling:boolean;suggestion?:Expense;trip:Trip;expenses:Map<string,Expense>;busy:boolean;error:string;onLink:(expense:Expense,from:HTMLElement|null)=>Promise<boolean>;onHide:()=>void}){
 const self=useRef<HTMLLIElement>(null),[picking,setPicking]=useState(false),[choice,setChoice]=useState('');
 const name=row.text||t.unnamed,label=(e:Expense)=>`${e.title} · ${amounts(e,trip)} · ${fmt(e.date)}`;
 const free=picking?trip.expenses.filter(e=>e.status==='posted'&&!linked.some(l=>l.expenseId===e.id)).sort((a,b)=>b.date.localeCompare(a.date)):[],chosen=free.find(e=>e.id===choice);
 const notes=[...linked.map(l=>{const e=expenses.get(l.expenseId);return e?.status==='void'?t.linkedToVoided(e.title):t.linkedTo(titleOf(e));}),
  ...(elsewhere?[t.otherTrip]:[]),...(sibling?[t.otherBooking]:[]),...(row.count>1?[t.repeated(row.count)]:[])];
 return <li ref={self} tabIndex={-1}>
  <Line title={name} note={fmt(row.date)} amount={statementAmount(row.amount,row.currency)} small={row.other&&t.shop(statementAmount(row.other.amount,row.other.currency))}/>
  {notes.map((note,i)=><p className="wise-note" key={i}>{note}</p>)}
  {suggestion&&!picking&&<div className="wise-match"><span><small>{t.suggestion}</small>{label(suggestion)}</span><Button kind="secondary" disabled={busy} label={t.linkLabel(name,suggestion.title)} onClick={()=>void onLink(suggestion,self.current)}>{t.link}</Button></div>}
  {picking&&(free.length?<div className="wise-pick form-stack"><label>{t.expense}<select autoFocus value={choice} onChange={e=>setChoice(e.target.value)}><option value="">{t.pick}</option>{free.map(e=><option key={e.id} value={e.id}>{label(e)}</option>)}</select></label>
   <Button kind="secondary" disabled={busy||!chosen} label={chosen&&t.linkLabel(name,chosen.title)} onClick={()=>{if(chosen)void onLink(chosen,self.current).then(done=>{if(done){setPicking(false);setChoice('');}});}}>{t.link}</Button></div>:<p className="wise-note">{t.noExpenses}</p>)}
  {error&&<p className="form-error" role="alert">{error}</p>}
  <div className="wise-actions"><button type="button" className="text-button" aria-expanded={picking} aria-label={picking?undefined:linked.length?t.pickAnotherLabel(name):t.pickLabel(name)} onClick={()=>setPicking(!picking)}>{picking?common.cancel:linked.length?t.pickAnother:t.pick}</button><button type="button" className="text-button" aria-label={t.hideLabel(name)} onClick={onHide}>{t.hide}</button></div>
 </li>;
}
