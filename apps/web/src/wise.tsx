import {useCallback,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {Landmark} from 'lucide-react';
import type {Expense,Trip} from '../../../packages/domain/src/model.js';
import {MAX_STATEMENT_BYTES,StatementError,nearTrip,parseStatement,rowKey,suggester,type StatementProblem,type WiseLink,type WiseRow} from '../../../packages/domain/src/wise.js';
import {api,ApiError} from './api.js';
import {Button,Sheet,fmt} from './common.js';
import {formatCurrency} from './currency.js';
import {localDb} from './offline.js';
import './wise.css';

const TEXT={
 title:'Wise transactions',eyebrow:'Only you can see this',
 card:'Note which of your Wise transactions paid for which expense. It is private to you and changes no amounts.',
 open:'Match Wise transactions',
 linked:'Linked',noLinks:'Nothing linked in this trip yet.',loading:'Loading your links…',
 offline:'Your links need a connection. The trip’s expenses and balances are not affected.',retry:'Try again',
 unlink:'Unlink',unlinkLabel:(row:string,expense:string)=>`Unlink ${row} from ${expense}`,
 confirmUnlink:(expense:string)=>`Unlink this transaction from ${expense}? The expense itself does not change.`,unlinked:(expense:string)=>`Unlinked from ${expense}.`,
 expenseNow:(amount:string)=>`Expense: ${amount}`,voided:'voided',gone:'an expense that is no longer in this trip',
 choose:'Choose a file',file:'Wise statement (CSV)',
 howTo:'In Wise, open Statements and export the balance as CSV, in English, without showing fees separately. The file is read on this device and never uploaded. Only the rows you link are saved.',
 toMatch:'To match',nothingNeeded:'Most rows need nothing. Link the ones that paid for a trip expense and ignore the rest.',
 found:(shown:number,skipped:number)=>`${shown===1?'1 transaction':`${shown} transactions`} in view.${skipped?` ${skipped} between your own balances or with Wise itself ${skipped===1?'is':'are'} left out.`:''}`,
 noSuggestions:'No transaction has the same amount and date as an expense you have not linked yet.',
 noRows:'No transactions here.',allDates:'Show all dates, not just around the trip',search:'Search',
 others:(n:number)=>n===1?'Show 1 other transaction':`Show ${n} other transactions`,hideOthers:'Hide the other transactions',more:'Show more',
 suggestion:'Possible match',link:'Link',linkLabel:(row:string,expense:string)=>`Link ${row} to ${expense}`,
 pick:'Choose an expense',pickAnother:'Link another expense too',pickLabel:(row:string)=>`Choose an expense for ${row}`,pickAnotherLabel:(row:string)=>`Link another expense too: ${row}`,expense:'Expense',noExpenses:'There is no other expense to link.',cancel:'Cancel',
 hide:'Hide',hideLabel:(row:string)=>`Hide ${row}`,hiddenOne:'Hidden until you close this screen.',hidden:(n:number)=>`Show ${n} hidden again`,
 linkedTo:(expense:string)=>`Linked to ${expense}`,nowLinked:(row:string,expense:string)=>`${row} is linked to ${expense}.`,
 otherTrip:'Already linked in another of your trips.',otherBooking:'Another booking with this Wise ID is linked.',repeated:(n:number)=>`This row is in the file ${n} times.`,
 shop:(amount:string)=>`${amount} at the shop`,unnamed:'Transaction',
 refused:'This expense cannot be linked. It may have been voided, or not been sent yet.',failed:'That did not work. Check your connection and try again.',
 mark:'Linked to your Wise transaction',markPrivate:'Only you can see this.',
 line:(n:number)=>` (line ${n})`,
 problems:{
  size:'This file is larger than 5 MB. Export a shorter period.',rows:'This file has more than 20,000 rows. Export a shorter period.',empty:'This file has no transactions.',
  pdf:'This is a PDF. Export the statement as CSV instead.',excel:'This is an Excel file. Export the statement as CSV instead.',zip:'This is a ZIP file. Unpack it and choose the CSV inside.',text:'This file could not be read as text. Choose the CSV exactly as Wise made it.',
  columns:'This is not the statement this screen can read. In Wise, use Statements (not the Transactions list), and choose CSV and English.',
  cells:'A row has too many or too few cells. Choose the CSV exactly as Wise made it.',quote:'A quotation mark is out of place. Choose the CSV exactly as Wise made it.',
  date:'A date is not in the expected form (day-month-year).',amount:'An amount is not in the expected form. Export the statement in English.',currency:'A currency code is not in the expected form.',reference:'A transaction ID is missing or not in the expected form.',
  direction:'A row is marked as money in but its amount says money out, or the other way round.',fees:'This statement lists fees as separate rows. Export it again without showing fees separately.',
 } satisfies Record<StatementProblem,string>,
};
const PAGE=100;
/** Statement currencies can be ones the trip does not know. */
const shown=(amount:number,currency:string)=>currency==='EUR'||currency==='USD'?formatCurrency(amount,currency):`${(amount/100).toFixed(2)} ${currency}`;
const titleOf=(expense:Expense|undefined)=>expense?.title??TEXT.gone;

type MarkProps={tripId:string;expenseId:string};
type CardProps={trip:Trip;email:string|undefined;onSignedOut:()=>void};
// Both start over when the account changes, so nothing of one person can reach the next, not even in a late answer.
/** On an expense, for the person who linked it. Everyone else's answer from the server has no such link. */
export const WiseMark=(props:MarkProps)=><Mark key={localDb?.owner} {...props}/>;
export const WiseCard=(props:CardProps)=><Card key={localDb?.owner} {...props}/>;

function Mark({tripId,expenseId}:MarkProps){
 const [links,setLinks]=useState<WiseLink[]>([]);
 useEffect(()=>{
  let live=true;setLinks([]);
  // An extra, so nothing is said when it cannot be loaded.
  api.wiseLinks().then(all=>{if(live&&Array.isArray(all))setLinks(all.filter(l=>l.tripId===tripId&&l.expenseId===expenseId));}).catch(()=>{});
  return()=>{live=false;};
 },[tripId,expenseId]);
 if(!links.length)return null;
 return <div className="wise-mark"><strong>{TEXT.mark}</strong>{links.map(l=><div key={l.id}>{shown(l.amount,l.currency)} · {fmt(l.date)}</div>)}<small>{TEXT.markPrivate}</small></div>;
}

function Card(props:CardProps){
 const [open,setOpen]=useState(false);
 return <section className="card narrow-card wise-card" aria-label={TEXT.title}>
  <div className="card-head"><div><span className="eyebrow">{TEXT.eyebrow}</span><h2>{TEXT.title}</h2></div></div>
  <p className="helper">{TEXT.card}</p>
  <Button kind="secondary" onClick={()=>setOpen(true)}><Landmark size={17}/> {TEXT.open}</Button>
  {open&&<WiseSheet {...props} onClose={()=>setOpen(false)}/>}
 </section>;
}

/** Everything here lives in memory: the file's rows, what was hidden and the links are gone when the sheet closes. */
function WiseSheet({trip,email,onSignedOut,onClose}:CardProps&{onClose:()=>void}){
 const [links,setLinks]=useState<WiseLink[]|null>(null),[failed,setFailed]=useState(false),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
 const [file,setFile]=useState<{rows:WiseRow[];skipped:number}|null>(null),[problem,setProblem]=useState('');
 const [hidden,setHidden]=useState<ReadonlySet<string>>(new Set()),[touched,setTouched]=useState<ReadonlySet<string>>(new Set()),[error,setError]=useState<{key:string;text:string}|null>(null);
 const [all,setAll]=useState(false),[others,setOthers]=useState(false),[query,setQuery]=useState(''),[limit,setLimit]=useState(PAGE);
 const live=useRef(true),picks=useRef(0),linkedHead=useRef<HTMLHeadingElement>(null),matchHead=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
 const signedOut=(reason:unknown)=>{if(!(reason instanceof ApiError&&reason.status===401))return false;onClose();onSignedOut();return true;};
 const load=useCallback(async()=>{
  setFailed(false);
  try{const all=await api.wiseLinks();if(!Array.isArray(all))throw new Error();if(live.current)setLinks(all);}
  catch(reason){if(live.current&&!signedOut(reason))setFailed(true);}
 },[]);
 useEffect(()=>{void load();},[load]);
 useEffect(()=>{if(!failed)return;const again=()=>void load();window.addEventListener('online',again);return()=>window.removeEventListener('online',again);},[failed,load]);

 const expenses=useMemo(()=>new Map(trip.expenses.map(e=>[e.id,e])),[trip.expenses]);
 const here=useMemo(()=>(links??[]).filter(l=>l.tripId===trip.id),[links,trip.id]);
 const suggest=useMemo(()=>suggester(trip,email,links??[]),[trip,email,links]);
 const rows=useMemo(()=>{
  const byKey=new Map<string,WiseLink[]>(),byReference=new Map<string,WiseLink[]>();
  for(const l of links??[])for(const [map,key] of [[byKey,rowKey(l)],[byReference,l.reference]] as const)map.set(key,[...map.get(key)??[],l]);
  const words=query.trim().toLowerCase();
  return (file?.rows??[]).filter(row=>(all||nearTrip(trip,row))&&(!words||`${row.text} ${row.reference} ${shown(row.amount,row.currency)}`.toLowerCase().includes(words)))
   .sort((a,b)=>b.date.localeCompare(a.date)).map(row=>{
    const key=rowKey(row),same=byKey.get(key)??[],linked=same.filter(l=>l.tripId===trip.id);
    // A link to a voided expense no longer settles the row, so it is offered for the replacement.
    const matched=linked.some(l=>expenses.get(l.expenseId)?.status!=='void');
    return {key,row,linked,elsewhere:same.length>linked.length,sibling:(byReference.get(row.reference)?.length??0)>same.length,suggestion:matched?undefined:suggest(row)[0]};
   });
 },[file,links,all,query,trip,expenses,suggest]);
 const visible=rows.filter(r=>!hidden.has(r.key)),first=visible.filter(r=>r.suggestion||touched.has(r.key)),rest=visible.filter(r=>!first.includes(r));
 const showRest=others||!!query.trim();

 const pick=async(chosen:File|undefined)=>{
  if(!chosen)return;
  // Reading can take a while, so an earlier file must not replace a later one.
  const turn=++picks.current,latest=()=>live.current&&turn===picks.current;
  setFile(null);setProblem('');setHidden(new Set());setTouched(new Set());setError(null);setStatus('');setQuery('');setOthers(false);setLimit(PAGE);
  try{
   if(chosen.size>MAX_STATEMENT_BYTES)throw new StatementError('size');
   const bytes=new Uint8Array(await chosen.arrayBuffer());
   if(latest())setFile(parseStatement(bytes));
  }catch(reason){
   const {reason:code,line}=reason instanceof StatementError?reason:new StatementError('text');
   if(latest())setProblem(TEXT.problems[code]+(line?TEXT.line(line):''));
  }
 };
 /** One change at a time; a failure leaves everything as it was. Says whether it worked. */
 const change=async(key:string,work:()=>Promise<void>)=>{
  if(busy)return false;
  setBusy(true);setError(null);setStatus('');
  try{await work();return true;}
  catch(reason){if(live.current&&!signedOut(reason))setError({key,text:reason instanceof ApiError&&(reason.status===400||reason.status===403)?TEXT.refused:TEXT.failed});return false;}
  finally{if(live.current)setBusy(false);}
 };
 const link=({key,row,suggestion}:typeof rows[number],expense:Expense,from:HTMLElement|null)=>change(key,async()=>{
  const saved=await api.linkWise({tripId:trip.id,expenseId:expense.id,reference:row.reference,date:row.date,amount:row.amount,currency:row.currency});
  if(!live.current)return;
  // A row from the suggestions stays among them, so the list does not jump under someone's finger.
  if(suggestion)setTouched(t=>new Set(t).add(key));setLinks(all=>[...(all??[]).filter(l=>l.id!==saved.id),saved]);setStatus(TEXT.nowLinked(row.text||TEXT.unnamed,expense.title));from?.focus();
 });
 const unlink=(l:WiseLink)=>{
  const title=titleOf(expenses.get(l.expenseId));
  if(window.confirm(TEXT.confirmUnlink(title)))void change(l.id,async()=>{
   await api.unlinkWise(l.id);if(!live.current)return;
   setLinks(all=>(all??[]).filter(x=>x.id!==l.id));setStatus(TEXT.unlinked(title));linkedHead.current?.focus();
  });
 };
 const hide=(key:string)=>{setHidden(h=>new Set(h).add(key));setStatus(TEXT.hiddenOne);matchHead.current?.focus();};
 const list=(items:typeof rows)=><ul className="wise-list">{items.slice(0,limit).map(item=><Row key={item.key} row={item.row} linked={item.linked} elsewhere={item.elsewhere} sibling={item.sibling} suggestion={item.suggestion} trip={trip} expenses={expenses} busy={busy} error={error?.key===item.key?error.text:''} onLink={(expense,from)=>link(item,expense,from)} onHide={()=>hide(item.key)}/>)}</ul>;

 return <Sheet title={TEXT.title} eyebrow={TEXT.eyebrow} onClose={onClose}><div className="wise-sheet">
  <h3 ref={linkedHead} tabIndex={-1}>{TEXT.linked}</h3>
  {failed?<><p role="alert">{TEXT.offline}</p><Button kind="secondary" onClick={()=>void load()}>{TEXT.retry}</Button></>:!links?<p className="helper" role="status">{TEXT.loading}</p>:!here.length?<p className="helper">{TEXT.noLinks}</p>:
   <ul className="wise-list">{here.map(l=>{const expense=expenses.get(l.expenseId),title=titleOf(expense);return <li key={l.id}>
    <Line title={title} note={`${fmt(l.date)} · ${l.reference}`} amount={shown(l.amount,l.currency)} small={expense&&TEXT.expenseNow(formatCurrency(expense.total,trip.currency))} tag={expense?.status==='void'?TEXT.voided:''}/>
    <div className="wise-actions"><button type="button" className="text-button" disabled={busy} aria-label={TEXT.unlinkLabel(l.reference,title)} onClick={()=>unlink(l)}>{TEXT.unlink}</button></div>
    {error?.key===l.id&&<p className="form-error" role="alert">{error.text}</p>}
   </li>;})}</ul>}
  {links&&<>
   <h3>{TEXT.choose}</h3>
   <p className="helper">{TEXT.howTo}</p>
   <div className="form-stack"><label>{TEXT.file}<input type="file" accept=".csv,text/csv,text/comma-separated-values,application/csv,application/vnd.ms-excel" onClick={e=>{e.currentTarget.value='';/* so the same file can be picked again */}} onChange={e=>void pick(e.currentTarget.files?.[0])}/></label></div>
   {problem&&<p className="form-error" role="alert">{problem}</p>}
  </>}
  {links&&file&&<>
   <h3 ref={matchHead} tabIndex={-1}>{TEXT.toMatch}</h3>
   <p className="helper">{TEXT.nothingNeeded} {TEXT.found(visible.length,file.skipped)}</p>
   <div className="form-stack">
    <label>{TEXT.search}<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <label className="check-label"><input type="checkbox" checked={all} onChange={e=>setAll(e.target.checked)}/> {TEXT.allDates}</label>
   </div>
   {!visible.length?<p className="helper">{TEXT.noRows}</p>:first.length?list(first):!showRest&&<p className="helper">{TEXT.noSuggestions}</p>}
   {rest.length>0&&!query.trim()&&<button type="button" className="text-button" aria-expanded={others} onClick={()=>setOthers(!others)}>{others?TEXT.hideOthers:TEXT.others(rest.length)}</button>}
   {rest.length>0&&showRest&&list(rest)}
   {Math.max(first.length,showRest?rest.length:0)>limit&&<Button kind="secondary" onClick={()=>setLimit(limit+PAGE)}>{TEXT.more}</Button>}
   {hidden.size>0&&<div><button type="button" className="text-button" onClick={()=>{setHidden(new Set());setStatus('');}}>{TEXT.hidden(hidden.size)}</button></div>}
  </>}
  <p className="helper" role="status">{status}</p>
 </div></Sheet>;
}

function Line({title,note,amount,small,tag}:{title:string;note:string;amount:string;small?:ReactNode;tag?:string}){
 return <div className="wise-line"><div><strong><bdi>{title}</bdi></strong><small>{tag&&<><span className="check-tag">{tag}</span> </>}{note}</small></div><b className="row-amount">{amount}{small&&<small>{small}</small>}</b></div>;
}

function Row({row,linked,elsewhere,sibling,suggestion,trip,expenses,busy,error,onLink,onHide}:{row:WiseRow;linked:WiseLink[];elsewhere:boolean;sibling:boolean;suggestion?:Expense;trip:Trip;expenses:Map<string,Expense>;busy:boolean;error:string;onLink:(expense:Expense,from:HTMLElement|null)=>Promise<boolean>;onHide:()=>void}){
 const self=useRef<HTMLLIElement>(null),[picking,setPicking]=useState(false),[choice,setChoice]=useState('');
 const name=row.text||TEXT.unnamed,label=(e:Expense)=>`${e.title} · ${formatCurrency(e.total,trip.currency)}${e.entryCurrency&&e.entryTotal!==undefined?` (${formatCurrency(e.entryTotal,e.entryCurrency)})`:''} · ${fmt(e.date)}`;
 const free=picking?trip.expenses.filter(e=>e.status==='posted'&&!linked.some(l=>l.expenseId===e.id)).sort((a,b)=>b.date.localeCompare(a.date)):[],chosen=free.find(e=>e.id===choice);
 const notes=[...linked.map(l=>{const e=expenses.get(l.expenseId);return TEXT.linkedTo(titleOf(e))+(e?.status==='void'?` (${TEXT.voided})`:'');}),
  ...(elsewhere?[TEXT.otherTrip]:[]),...(sibling?[TEXT.otherBooking]:[]),...(row.count>1?[TEXT.repeated(row.count)]:[])];
 return <li ref={self} tabIndex={-1}>
  <Line title={name} note={fmt(row.date)} amount={shown(row.amount,row.currency)} small={row.other&&TEXT.shop(shown(row.other.amount,row.other.currency))}/>
  {notes.map(note=><p className="wise-note" key={note}>{note}</p>)}
  {suggestion&&!picking&&<div className="wise-match"><span><small>{TEXT.suggestion}</small>{label(suggestion)}</span><Button kind="secondary" disabled={busy} label={TEXT.linkLabel(name,suggestion.title)} onClick={()=>void onLink(suggestion,self.current)}>{TEXT.link}</Button></div>}
  {picking&&(free.length?<div className="wise-pick form-stack"><label>{TEXT.expense}<select autoFocus value={choice} onChange={e=>setChoice(e.target.value)}><option value="">{TEXT.pick}</option>{free.map(e=><option key={e.id} value={e.id}>{label(e)}</option>)}</select></label>
   <Button kind="secondary" disabled={busy||!chosen} label={chosen&&TEXT.linkLabel(name,chosen.title)} onClick={()=>{if(chosen)void onLink(chosen,self.current).then(done=>{if(done){setPicking(false);setChoice('');}});}}>{TEXT.link}</Button></div>:<p className="wise-note">{TEXT.noExpenses}</p>)}
  {error&&<p className="form-error" role="alert">{error}</p>}
  <div className="wise-actions"><button type="button" className="text-button" aria-expanded={picking} aria-label={picking?undefined:linked.length?TEXT.pickAnotherLabel(name):TEXT.pickLabel(name)} onClick={()=>setPicking(!picking)}>{picking?TEXT.cancel:linked.length?TEXT.pickAnother:TEXT.pick}</button><button type="button" className="text-button" aria-label={TEXT.hideLabel(name)} onClick={onHide}>{TEXT.hide}</button></div>
 </li>;
}
