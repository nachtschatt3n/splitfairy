import './twice.css';
import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {ArrowRight,CopyCheck,X} from 'lucide-react';
import {answered,openPairs,similar,similarTo} from '../../../packages/domain/src/duplicates.js';
import {entryOf,expenseSchema,MAX_EXPENSE_RECEIPTS,type Command,type Expense,type ExpenseInput,type PairAnswer,type Trip,type User} from '../../../packages/domain/src/model.js';
import {settleStatus} from '../../../packages/domain/src/settle-status.js';
import {Button,Notice,Sheet,fmt,list,number,today,uid,type Resolve} from './common.js';
import {formatCurrency} from './currency.js';
import {canChange} from './money.js';
import {t as common} from './i18n/common.js';
import {answerError} from './i18n/errors.js';
import {t as spend} from './i18n/expenses.js';
import {t as money} from './i18n/money.js';
import {t} from './i18n/twice.js';

/** Expenses that may be one payment entered twice: asking, comparing and answering (docs/architecture/decisions/016-expenses-entered-twice.md). */
type Me=Pick<User,'id'>|null|undefined;
export type Pair=[string,string];
/** Where the question before saving leads: the comparison of two saved expenses, or the other one. */
export type Leads={onCompare:(pair:Pair)=>void;onOpen:(id:string)=>void};
/** Most that one saved expense can be declared a payment beside; the server takes no more. */
const MAX_SHOWN=20,NOTES=2000,ROWS=3;

const payersOf=(trip:Trip,e:Expense)=>e.payers.filter(p=>p.amount).map(p=>({name:trip.families.find(f=>f.id===p.familyId)?.name??common.removedFamily,amount:p.amount}));
const amountOf=(trip:Trip,e:Expense)=>e.total<0?spend.refund(formatCurrency(-e.total,trip.currency)):formatCurrency(e.total,trip.currency);
const paidOf=(e:Expense)=>{const paid=entryOf(e);return paid?formatCurrency(paid.total,paid.currency):'';};

/** One expense in two lines, with what tells it apart from the other. */
function One({trip,expense:e}:{trip:Trip;expense:Expense}){
 return <span className="twice-one"><span><strong>{e.title}</strong><small>{fmt(e.date)} · {spend.paid(list(payersOf(trip,e).map(p=>p.name)))} · {t.receipts(e.receiptIds.length)}</small></span><b>{amountOf(trip,e)}{paidOf(e)&&<small>{paidOf(e)}</small>}</b></span>;
}
/** An answer as a button, with what it does in a second line. */
function Choice({text,hint,disabled,onClick}:{text:string;hint:string;disabled?:boolean;onClick:()=>void}){
 return <button type="button" className="twice-choice" disabled={disabled} onClick={onClick}><strong>{text}</strong> <small>{hint}</small></button>;
}
/** A heading that takes the focus when it appears, so the keyboard and a screen reader follow. */
function Step({children,turn,id}:{children:string;turn:unknown;id?:string}){
 const heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{heading.current?.focus();(heading.current?.closest('.twice-question')??heading.current)?.scrollIntoView({block:'nearest'});},[turn]);
 return <h3 ref={heading} id={id} tabIndex={-1}>{children}</h3>;
}

/**
 * The check before an expense is saved. `watch` are the fields that decide what is similar, as typed: when one
 * changes, the question closes and saving checks again. What it lists follows the trip.
 */
export function useQuestion(trip:Trip,me:Me,watch:unknown){
 const key=JSON.stringify(watch);
 const [asked,setAsked]=useState<{key:string;expense:ExpenseInput;before?:Expense;turn:number}|null>(null);
 /** An edit only asks about what it brings about, not about what is waiting under Spend already. */
 const find=(expense:ExpenseInput,before?:Expense)=>{
  const old=new Set(before?similarTo(trip,before,me?.id).map(e=>e.id):[]),author=(before??trip.expenses.find(e=>e.id===expense.id))?.authorId;
  return similarTo(trip,{...expense,...(author?{authorId:author}:{})},me?.id).filter(e=>!old.has(e.id)).slice(0,MAX_SHOWN);
 };
 const matches=asked?.key===key?find(asked.expense,asked.before):[];
 return {matches,turn:asked?.turn??0,
  /** Whether there is something to ask first. */
  ask:(expense:ExpenseInput,before?:Expense)=>{
   if(!find(expense,before).length)return false;
   setAsked({key,expense,before,turn:(asked?.turn??0)+1});return true;
  },
  close:()=>setAsked(null)};
}
/** "Two payments" about every expense that was shown. */
export const beside=(shown:Expense[]):NonNullable<Command['notDuplicateOf']>=>shown.map(({id,date,total})=>({id,date,total}));

export function Question({trip,question:{matches,turn},kind,busy,onTwo,onOne,onShow}:{trip:Trip;question:ReturnType<typeof useQuestion>;kind:'expense'|'receipt'|'restore';busy:boolean;onTwo:(shown:Expense[])=>void;onOne:(first:Expense)=>void;onShow:(first:Expense)=>void}){
 const id=useId(),verb=kind==='restore'?'restore':'save';
 if(!matches.length)return null;
 return <section className="twice-question" aria-labelledby={id}>
  <Step id={id} turn={turn}>{t.oneOrTwo}</Step>
  <p>{t.looksLike(matches.length)}</p>
  <ul className="twice-list">{matches.map(e=><li key={e.id}><One trip={trip} expense={e}/></li>)}</ul>
  <div className="twice-choices">
   <Choice text={t.two[verb]} hint={t.twoHint} disabled={busy} onClick={()=>onTwo(matches)}/>
   <Choice text={t.one[verb]} hint={t.oneHint} disabled={busy} onClick={()=>onOne(matches[0])}/>
   <Choice text={t.show(matches.length)} hint={t.showHint[kind]} disabled={busy} onClick={()=>onShow(matches[0])}/>
  </div>
 </section>;
}

/** The open questions this person can answer in some way. Nobody else is asked. */
export function useOpenQuestions(trip:Trip,me:Me,role:string):[Expense,Expense][]{
 const id=me?.id;
 return useMemo(()=>trip.archived||role==='viewer'?[]:openPairs(trip,id).filter(pair=>pair.some(e=>canChange(trip,id?{id}:null,role,e))),[trip,id,role]);
}
export function TodayQuestion({trip,me,role,onOpen}:{trip:Trip;me:Me;role:string;onOpen:()=>void}){
 const open=useOpenQuestions(trip,me,role);
 return open.length?<button type="button" className="twice-today" onClick={onOpen}><CopyCheck size={20} aria-hidden="true"/><span>{t.todayLine(open.length)}</span><ArrowRight size={16} aria-hidden="true"/></button>:null;
}
export function TwiceCard({trip,me,role,onOpen}:{trip:Trip;me:Me;role:string;onOpen:(pair:Pair)=>void}){
 const id=useId(),open=useOpenQuestions(trip,me,role),[all,setAll]=useState(false);
 if(!open.length)return null;
 const both=(a:string,b:string)=>a===b?a:`${a} · ${b}`;
 return <section className="card twice-card" aria-labelledby={id}>
  <h2 id={id}>{t.enteredTwice}</h2><p className="helper">{t.cardLead}</p>
  {(all?open:open.slice(0,ROWS)).map(([a,b])=><button type="button" className="list-row row-button" key={`${a.id} ${b.id}`} onClick={()=>onOpen([a.id,b.id])}>
   <span className="list-icon"><CopyCheck size={19} aria-hidden="true"/></span>
   <div><strong>{both(a.title,b.title)}</strong><small>{both(fmt(a.date),fmt(b.date))}</small></div>
   <b className="row-amount">{amountOf(trip,a)}</b><span className="review-link">{t.compare}</span></button>)}
  {open.length>ROWS&&<button type="button" className="text-button" aria-expanded={all} onClick={()=>setAll(!all)}>{all?t.fewer:t.more(open.length-ROWS)}</button>}
 </section>;
}
/** Said under Spend when the sheet closed because there was nothing left to answer. */
export function SettledNote({onDismiss}:{onDismiss:()=>void}){
 return <Notice><span>{t.settled}</span><button type="button" className="icon-button" aria-label={t.dismiss} onClick={onDismiss}><X size={16}/></button></Notice>;
}

const familyShares=(trip:Trip,e:Expense)=>trip.families.map(f=>({family:f,amount:(e.allocations??[]).filter(a=>a.familyId===f.id).reduce((n,a)=>n+a.amount,0)})).filter(s=>s.amount);
const personShares=(trip:Trip,e:Expense)=>trip.people.map(person=>({person,amount:(e.allocations??[]).filter(a=>a.personId===person.id).reduce((n,a)=>n+a.amount,0)})).filter(s=>s.amount);
/** Who carries how much, family by family and person by person, whatever order it was stored in. */
const carried=(trip:Trip,e:Expense)=>JSON.stringify([familyShares(trip,e).map(s=>[s.family.id,s.amount]),personShares(trip,e).map(s=>[s.person.id,s.amount])]);
const paying=(e:Expense)=>JSON.stringify(e.payers.filter(p=>p.amount).map(p=>[p.familyId,p.amount]).sort());
/** Nothing in the balances depends on which of the two is kept. */
const sameMoney=(trip:Trip,a:Expense,b:Expense)=>a.total===b.total&&paidOf(a)===paidOf(b)&&paying(a)===paying(b)&&carried(trip,a)===carried(trip,b);
/** Whether `from` has a receipt or notes that the other would gain. */
const gives=(from:Expense,to:Expense)=>from.receiptIds.some(id=>!to.receiptIds.includes(id))||!!from.notes?.trim()&&from.notes.trim()!==to.notes?.trim();
const joinedNotes=(kept:Expense,other:Expense)=>{const [a,b]=[kept.notes?.trim()??'',other.notes?.trim()??''];return !b||a===b?a:!a?b:`${a}\n${b}`;};

type Row={label:string;texts:[string,string];differs?:boolean};
function comparison(trip:Trip,pair:[Expense,Expense],me:Me):Row[]{
 const [a,b]=pair,row=(label:string,text:(e:Expense)=>string,differs?:boolean):Row=>({label,texts:[text(a),text(b)],differs});
 const planOf=(e:Expense)=>list([...new Set(e.lines.flatMap(l=>l.splits.flatMap(s=>s.eventId?[s.eventId]:[])))].flatMap(id=>trip.events.find(x=>x.id===id)?.title??[]));
 const stayOf=(e:Expense)=>list((trip.stays??[]).filter(s=>s.expenseId===e.id).map(s=>s.name));
 // Names only where they tell something the families do not.
 const sharing=carried(trip,a)!==carried(trip,b),people=sharing&&JSON.stringify(familyShares(trip,a))===JSON.stringify(familyShares(trip,b));
 const optional=(label:string,text:(e:Expense)=>string)=>pair.some(e=>text(e))?[row(label,e=>text(e)||t.none)]:[];
 return [
  row(t.title,e=>e.title),row(common.date,e=>fmt(e.date)),row(money.amount,e=>amountOf(trip,e)),
  ...optional(t.amountPaid,e=>{const paid=entryOf(e);return paid?t.atRate(formatCurrency(paid.total,paid.currency),number(paid.rate)):'';}),
  row(spend.paidBy,e=>payersOf(trip,e).map(p=>e.payers.length>1?`${p.name} ${formatCurrency(p.amount,trip.currency)}`:p.name).join('\n'),paying(a)!==paying(b)&&a.total===b.total||undefined),
  row(t.shares,e=>[...familyShares(trip,e).map(s=>`${s.family.name} ${formatCurrency(s.amount,trip.currency)}`),...(people?personShares(trip,e).map(s=>`${s.person.name} ${formatCurrency(s.amount,trip.currency)}`):[])].join('\n'),sharing),
  ...(a.category===b.category?[]:[row(spend.category,e=>spend.categories[e.category])]),
  ...optional(t.plan,planOf),...optional(t.notes,e=>e.notes?.trim()??''),row(t.receipt,e=>t.receipts(e.receiptIds.length)),...optional(t.stay,stayOf),
  row(t.enteredBy,e=>(e.authorId??me?.id)===me?.id?t.you:t.someoneElse),
 ];
}

/** Everything about an expense that is shown or answered on, so that a change to it is noticed. In the form the server
 *  stores, because a copy that is still queued has its fields in another order. */
const print=(e:Expense|undefined)=>{
 if(!e)return;
 const stored=expenseSchema.safeParse(e),{id,version,title,date,category,total,payers,lines,notes,receiptIds,status}=stored.success?stored.data:e,paid=entryOf(e);
 return JSON.stringify([id,version,title,date,category,total,paid&&[paid.currency,paid.total,paid.rate],payers,lines,notes,receiptIds,status]);
};
type Stage='compare'|'merge'|'confirm';

/** Compares two saved expenses and answers whether they are one payment. */
export function PairSheet({trip,pair,me,role,busy,resolve,onClose,onSettled}:{trip:Trip;pair:Pair;me:Me;role:string;busy:boolean;resolve:Resolve;onClose:()=>void;/** There is nothing left to answer, and not because of an answer given here. */onSettled:()=>void}){
 // In the order they were entered, wherever the sheet was opened from.
 const live=trip.expenses.filter(e=>pair.includes(e.id)),[first,second]=live;
 const open=!!first&&!!second&&similar(trip,first,second,me?.id)&&!answered(trip,first,second);
 const now=JSON.stringify(live.map(print));
 const [seen,setSeen]=useState({now,first,second});
 const [stage,setStage]=useState<Stage>('compare'),[changed,setChanged]=useState(false),[turn,setTurn]=useState(0);
 const [keep,setKeep]=useState(''),[answer,setAnswer]=useState<Exclude<PairAnswer,'both'>>('one'),[typed,setTyped]=useState<string|null>(null);
 const [sending,setSending]=useState(false),[failure,setFailure]=useState('');
 const attempt=useRef<{payload:string;mutationId:string}|null>(null),basis=useRef(trip);
 const go=(next:Stage)=>{setStage(next);setTurn(turn+1);setChanged(false);setFailure('');};
 // One of them changed behind the open sheet: whatever was chosen was about something else.
 if(!sending&&open&&seen.now!==now){setSeen({now,first,second});go('compare');setChanged(true);setKeep('');setTyped(null);}
 useEffect(()=>{if(!sending&&!open)onSettled();},[sending,open]);
 // While an answer is on its way the trip may show its result already; the sheet stays with what was answered.
 const [a,b]=open?[first,second]:[seen.first,seen.second];
 if(!sending&&open)basis.current=trip;
 const shown=basis.current;
 if(!a||!b)return null;
 const mine=(e:Expense)=>canChange(trip,me,role,e),mayMerge=mine(a)&&mine(b),useful=gives(a,b)||gives(b,a);
 const receipts=new Set([...a.receiptIds,...b.receiptIds]).size,same=sameMoney(shown,a,b);
 // Only suggested where the choice moves no money: the one with the receipt, whose amount cannot be typed wrong, or the older one.
 const suggested=!same?'':(!!a.receiptIds.length===!!b.receiptIds.length||a.receiptIds.length?a:b).id;
 const keptId=keep||(stage==='merge'?suggested:''),kept=keptId===a.id?a:keptId===b.id?b:null,other=kept===a?b:a;
 const hasNotes=!!(a.notes?.trim()||b.notes?.trim()),notes=typed??(kept?joinedNotes(kept,other):''),over=notes.trim().length-NOTES;
 const send=async(what:PairAnswer,keeps:Expense,drops:Expense)=>{
  if(sending)return;
  const text=what==='merge'&&hasNotes?notes.trim():undefined;
  const payload=JSON.stringify([what,keeps.id,keeps.version,drops.id,drops.version,text]);
  // The same answer again is the same change, in case the first one arrived after all.
  if(attempt.current?.payload!==payload)attempt.current={payload,mutationId:uid()};
  setSending(true);setFailure('');setChanged(false);
  try{await resolve(what,keeps,drops,{mutationId:attempt.current.mutationId,notes:text});onClose();}
  catch(error){setSending(false);setFailure(answerError(error,t.failed));}
 };
 const off=sending||busy,only=(keeps:Expense)=>{setKeep(keeps.id);setAnswer('one');go('confirm');};
 return <Sheet title={t.oneOrTwo} eyebrow={t.enteredTwice} screen="duplicate" onClose={()=>{if(!sending)onClose();}}><div className="twice-sheet">
  {changed&&<p className="form-error" role="alert">{t.changed}</p>}
  {failure&&<p className="form-error" role="alert">{failure}</p>}
  {stage==='compare'&&<>
   <Compared trip={shown} pair={[a,b]} me={me}/>
   {turn?<Step turn={turn}>{t.choose}</Step>:<h3>{t.choose}</h3>}
   <div className="twice-choices">
    {(mine(a)||mine(b))&&<Choice text={t.keepBoth} hint={t.keepBothHint} disabled={off} onClick={()=>void send('both',a,b)}/>}
    {mine(b)&&<Choice text={t.keepLeft} hint={t.keepLeftHint(`${a.title}, ${amountOf(trip,a)},`)} disabled={off} onClick={()=>only(a)}/>}
    {mine(a)&&<Choice text={t.keepRight} hint={t.keepRightHint(`${b.title}, ${amountOf(trip,b)},`)} disabled={off} onClick={()=>only(b)}/>}
    {mayMerge&&useful&&<Choice text={t.merge} hint={receipts>MAX_EXPENSE_RECEIPTS?t.tooManyReceipts(MAX_EXPENSE_RECEIPTS):t.mergeHint} disabled={off||receipts>MAX_EXPENSE_RECEIPTS} onClick={()=>{setKeep('');setTyped(null);setAnswer('merge');go('merge');}}/>}
   </div>
   {!mayMerge&&<p className="helper">{t.limited}</p>}
  </>}
  {stage==='merge'&&<form className="twice-sheet form-stack" onSubmit={e=>{e.preventDefault();if(kept&&over<=0){setKeep(kept.id);go('confirm');}}}>
   <Step turn={turn} id="twice-which">{t.whichToKeep}</Step>
   {!same&&<p>{t.pickRight}</p>}
   <div className="twice-choices" role="radiogroup" aria-labelledby="twice-which">{[a,b].map(e=><label className="twice-pick" key={e.id}><input type="radio" name="keep" value={e.id} checked={kept===e} onChange={()=>setKeep(e.id)} required/><One trip={trip} expense={e}/></label>)}</div>
   <p className="helper">{t.keepHint}</p>
   {kept&&!kept.receiptIds.length&&other.receiptIds.length>0&&<p className="helper">{t.receiptMoves}</p>}
   {kept&&hasNotes&&<><label>{t.mergedNotes}<textarea rows={4} value={notes} onChange={e=>setTyped(e.target.value)} aria-invalid={over>0}/></label>{over>0&&<p className="form-error" role="alert">{t.tooLong(over)}</p>}</>}
   <div className="sheet-actions"><Button type="submit" disabled={!kept||over>0}>{t.next} <ArrowRight size={17}/></Button><Button kind="ghost" onClick={()=>go('compare')}>{t.back}</Button></div>
  </form>}
  {stage==='confirm'&&kept&&<>
   <Step turn={turn}>{t.confirm}</Step>
   <div className="twice-result"><div><span className="eyebrow">{t.stays}</span><One trip={trip} expense={kept}/></div><div><span className="eyebrow">{t.isVoided}</span><One trip={trip} expense={other}/></div></div>
   <p className="helper">{t.voidHint}</p>
   {answer==='merge'&&!kept.receiptIds.length&&other.receiptIds.length>0&&<p className="helper">{t.receiptMoves}</p>}
   {answer==='one'&&other.receiptIds.length>0&&<Notice>{t.receiptReturns}{receipts<=MAX_EXPENSE_RECEIPTS&&` ${mayMerge?t.mergeKeeps:t.organizerKeeps}`}</Notice>}
   {(shown.stays??[]).filter(s=>s.expenseId===other.id).map(s=><p className="helper" key={s.id}>{t.stayFollows(s.name)}</p>)}
   <BalanceChange trip={shown} voided={other.id}/>
   <div className="sheet-actions"><Button disabled={off} onClick={()=>void send(answer,kept,other)}>{sending?common.saving:answer==='merge'?t.mergeNow:t.voidNow(other.title)}</Button><Button kind="ghost" disabled={sending} onClick={()=>go(answer==='merge'?'merge':'compare')}>{t.back}</Button></div>
  </>}
 </div></Sheet>;
}
/** Both side by side, also on a phone. The roles stay when the table is laid out as a grid. */
function Compared({trip,pair,me}:{trip:Trip;pair:[Expense,Expense];me:Me}){
 return <table className="twice-table" role="table" aria-label={t.oneOrTwo}><thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">{t.left}</th><th role="columnheader" scope="col">{t.right}</th></tr></thead>
  <tbody role="rowgroup">{comparison(trip,pair,me).map(({label,texts:[left,right],differs=left!==right})=><tr role="row" key={label}><th role="rowheader" scope="row">{label}{differs&&<span className="check-tag">{t.different}</span>}</th><td role="cell">{left}</td><td role="cell">{right}</td></tr>)}</tbody></table>;
}
/** What voiding one of them does to every family. */
function BalanceChange({trip,voided}:{trip:Trip;voided:string}){
 const day=today(),before=settleStatus(trip,day),after=settleStatus({...trip,expenses:trip.expenses.map(e=>e.id===voided?{...e,status:'void' as const}:e)},day);
 const say=(cents:number)=>cents>0?t.gets(formatCurrency(cents,trip.currency)):cents<0?t.owes(formatCurrency(-cents,trip.currency)):t.even;
 const moved=trip.families.filter(f=>before.balances[f.id]!==after.balances[f.id]);
 return <section className="detail-block"><h3>{t.balances}</h3>{!before.valid||!after.valid?<p className="helper">{t.noBalances}</p>:!moved.length?<p className="helper">{t.noChange}</p>
  :<ul className="twice-balances">{moved.map(f=><li key={f.id}><strong>{f.name}</strong><span>{t.now}: {say(before.balances[f.id])}</span><span>{t.then}: <b>{say(after.balances[f.id])}</b></span></li>)}</ul>}</section>;
}
