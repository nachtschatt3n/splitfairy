import {errorText} from './i18n/errors.js';
import {Fragment,useEffect,useRef,useState,type FormEvent} from 'react';
import {ArrowRight,BedDouble,Camera,Car,ChevronDown,Coins,Plus,ReceiptText,Sun,UtensilsCrossed} from 'lucide-react';
import {convertParts,entryFields,entryOf,type Expense,type ExpenseInput,type Receipt,type Trip,type User} from '../../../packages/domain/src/model.js';
import {formatCurrency,currencySymbol} from './currency.js';
import {readingOf,receiptDate} from './receipt-draft.js';
import {ReceiptReview} from './receipt-review.js';
import {PaidIn,usePaidIn} from './paid-in.js';
import {AmountRead,Button,Empty,Sheet,type Resolve,type Save,cents,fmt,money,today,uid} from './common.js';
import {ExpenseSheet,canChange} from './money.js';
import {SplitEditor,compileSplit,describeOne,describeSplit,startSplit,type SplitState} from './split.js';

import {PairSheet,Question,SettledNote,TwiceCard,beside,useQuestion,type Leads,type Pair} from './twice.js';
import {useExpenseSave} from './use-expense-save.js';
import {t as common} from './i18n/common.js';
import {t} from './i18n/expenses.js';
export const CATEGORIES:[Expense['category'],typeof Coins][]=[['food',UtensilsCrossed],['activity',Sun],['transport',Car],['stay',BedDouble],['other',Coins]];
const categoryOf=(c:Expense['category'])=>CATEGORIES.find(x=>x[0]===c)??CATEGORIES[4];

/** A new expense: amount first, then what it was, who paid, and how it is split. */
/** The per-family amounts typed for a multi-payer expense, read in the currency the amount itself was
 *  typed in and checked against it. They MUST be checked before any conversion: converting hands out
 *  exactly the total's cents, so an unchecked set is made to add up and silently moves what each
 *  family is owed — a short set quietly credits someone, a long one can push a payer negative. */
export function readContributions(fields:Record<string,string>,families:{id:string}[],typedTotal:number):{familyId:string;amount:number}[]|'invalid'|'mismatch'{
 const sign=Math.sign(typedTotal)||1;
 const rows=families.map(f=>({familyId:f.id,amount:cents(fields[f.id]?.trim()||'0')*sign})).filter(p=>p.amount!==0);
 if(rows.some(p=>!Number.isSafeInteger(p.amount)))return 'invalid';
 if(rows.reduce((n,p)=>n+p.amount,0)!==typedTotal)return 'mismatch';
 return rows;
}

function ExpenseForm({trip,user,save,busy,onClose,onCompare,onOpen,forEvent}:{trip:Trip;user:Pick<User,'id'>|null|undefined;save:Save;busy:boolean;onClose:()=>void;forEvent?:string}&Leads){
 // Started from a plan (e.g. a restaurant's bill): linked to it, named and dated after it.
 const {id,stored,submit,saving,failure}=useExpenseSave(save,onClose,trip.expenses),form=useRef<HTMLFormElement>(null);
 const preset=trip.events.find(e=>e.id===forEvent);
 const [title,setTitle]=useState(preset?.title??''),[date,setDate]=useState(preset?.date??today()),[amount,setAmount]=useState(''),[payer,setPayer]=useState(trip.families[0]?.id??''),[eventId,setEventId]=useState(preset?.id??''),[category,setCategory]=useState<Expense['category']>('food');
 // Starts with the normal split of the trip, shown as one line; the full options open on request.
 const [split,setSplit]=useState<SplitState>(()=>startSplit(trip)),[showSplit,setShowSplit]=useState(false);
 const [notes,setNotes]=useState(''),[showNotes,setShowNotes]=useState(false),[refund,setRefund]=useState(false),[multiPay,setMultiPay]=useState(false),[payAmounts,setPayAmounts]=useState<Record<string,string>>({}),[error,setError]=useState('');
 // The amounts typed here are in this currency; the expense itself is stored in trip cents.
 const paidIn=usePaidIn(trip),{currency:entryCurrency,foreign}=paidIn;
 const typed=(refund?-1:1)*(amount.trim()?cents(amount):0),total=paidIn.convert(typed);
 // What decides whether an expense like it is there already. Changing any of it closes the question.
 const question=useQuestion(trip,user,[amount,refund,entryCurrency,paidIn.rate,date,category,eventId,multiPay?payAmounts:payer]);
 /** The expense as typed, or nothing when something is missing, which the form then says. */
 const read=():ExpenseInput|undefined=>{
  setError('');
  if(!title.trim()){setError(t.enterTitle);return;}
  const problem=paidIn.problem();
  if(problem){setError(problem);return;}
  if(!Number.isSafeInteger(total)||!total||!payer){setError(t.enterAmountAndPayer);return;}
  // An expense for a plan is shared by the people joining it; otherwise the split options decide.
  const ev=trip.events.find(x=>x.id===eventId);
  if(ev&&!ev.participants.length){setError(t.nobodyJoined);return;}
  const compiled=ev?{weights:ev.participants,fixed:[],personFixed:[],mode:undefined}:compileSplit(split,trip.people,total,trip);
  if('error' in compiled){setError(compiled.error);return;}
  // With several payers the contributions are typed in the same currency as the amount, so for a
  // foreign expense they are converted together and still add up to the stored total exactly. They
  // have to be checked BEFORE converting: the conversion hands out exactly the total's cents, so it
  // would make any set of contributions add up and quietly change what each family is owed.
  const contributions=multiPay?readContributions(payAmounts,trip.families,typed):[{familyId:payer,amount:typed}];
  if(contributions==='invalid'){setError(t.enterPaidAmounts);return;}
  if(contributions==='mismatch'){setError(t.paidMustBe(formatCurrency(Math.abs(typed),entryCurrency)));return;}
  const converted=foreign?convertParts(contributions.map(p=>p.amount),paidIn.rate,total):contributions.map(p=>p.amount);
  const payers=contributions.map((p,i)=>({familyId:p.familyId,amount:converted[i]}));
  if(payers.reduce((n,p)=>n+p.amount,0)!==total){setError(t.paidMustBeTotal);return;}
  return {id,title:title.trim(),date,category,total,payers,lines:[{id:uid(),label:title.trim(),amount:total,splits:[{amount:total,eventId:ev?.id??null,eventVersion:ev?.version,...compiled}]}],notes:notes.trim(),receiptIds:[],status:'posted',version:0,
   ...entryFields(paidIn.entry(typed))};
 };
 const create=(e:FormEvent)=>{e.preventDefault();const expense=read();if(expense&&(stored||!question.ask(expense)))void submit(expense);};
 // These buttons do not submit the form, so they check it as submitting does.
 const answer=(how:Parameters<typeof submit>[1])=>{const expense=form.current?.reportValidity()?read():undefined;if(expense)void submit(expense,how);};
 return <Sheet title={t.addTitle} eyebrow={t.spend} screen="newExpense" onClose={onClose}>
  <form className="form-stack expense-form" id="quick-expense" ref={form} onSubmit={create}>
   <label className="amount-field">{t.amountIn(entryCurrency)}<span className="amount-input"><i aria-hidden="true">{currencySymbol[entryCurrency]}</i><input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} placeholder={money(0)} autoFocus required/></span></label>
   <AmountRead value={amount} currency={entryCurrency}/>
   <PaidIn value={paidIn} typed={typed}/>
   <label>{t.whatWasIt}<input value={title} onChange={e=>setTitle(e.target.value)} placeholder={t.titleExample} required/></label>
   <label>{t.paidBy}<select value={payer} onChange={e=>setPayer(e.target.value)} disabled={multiPay}>{trip.families.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
   <div className="form-row"><label>{common.date}<input type="date" value={date} onChange={e=>setDate(e.target.value)} required/></label>
    <label>{t.category}<select value={category} onChange={e=>setCategory(e.target.value as Expense['category'])}>{CATEGORIES.map(([c])=><option key={c} value={c}>{t.categories[c]}</option>)}</select></label></div>
   <label>{t.for}<select value={eventId} onChange={e=>setEventId(e.target.value)}><option value="">{t.generalExpense}</option>{trip.events.map(e=><option key={e.id} value={e.id} disabled={!e.participants.length}>{e.participants.length?e.title:t.nobodyJoining(e.title)}</option>)}</select></label>
   {showNotes?<label>{common.notesOptional}<textarea rows={2} maxLength={2000} value={notes} onChange={e=>setNotes(e.target.value)} placeholder={t.notesExample} autoFocus/></label>
    :<button type="button" className="text-button add-note" onClick={()=>setShowNotes(true)}><Plus size={15}/> {t.addNote}</button>}
   {eventId?<p className="helper">{t.sharedByPlan}</p>
    :showSplit||split.mode!=='families'&&'error' in compileSplit(split,trip.people,total,trip)?<SplitEditor trip={trip} people={trip.people} total={total} value={split} onChange={next=>{setShowSplit(true);setSplit(next);}}/>
    :<div className="split-summary"><span><strong>{split.mode==='families'?t.splitBetweenFamilies:describeOne(trip,{amount:total,eventId:null,weights:[],fixed:[],personFixed:[],...compileSplit(split,trip.people,total,trip)},true)}</strong>{split.mode==='families'&&<small>{Number.isSafeInteger(total)&&total?(Math.abs(total)%Math.max(1,trip.families.length)?t.aboutEach:t.each)(common.families(trip.families.length),formatCurrency(Math.round(Math.abs(total)/trip.families.length),trip.currency)):common.families(trip.families.length)}</small>}</span><button type="button" className="text-button" onClick={()=>setShowSplit(true)}>{t.otherSplits}</button></div>}
   <details className="advanced"><summary>{t.severalOrRefund} <ChevronDown size={16}/></summary>
    <label className="check-label"><input type="checkbox" checked={refund} onChange={e=>setRefund(e.target.checked)}/> {t.isRefund}</label>
    <label className="check-label"><input type="checkbox" checked={multiPay} onChange={e=>setMultiPay(e.target.checked)}/> {t.severalPaid}</label>
    {multiPay&&trip.families.map(f=><Fragment key={f.id}><label>{t.familyPaidIn(f.name,entryCurrency)}<input inputMode="decimal" value={payAmounts[f.id]??''} onChange={e=>setPayAmounts({...payAmounts,[f.id]:e.target.value})} placeholder={money(0)}/></label><AmountRead value={payAmounts[f.id]??''} currency={entryCurrency}/></Fragment>)}
   </details>
   {(error||failure)&&<p className="form-error" role="alert">{error||failure}</p>}
   {question.matches.length?<Question trip={trip} question={question} kind="expense" busy={saving||busy} onTwo={shown=>answer({notDuplicateOf:beside(shown)})} onOne={first=>answer({then:id=>onCompare([first.id,id])})} onShow={first=>{onClose();onOpen(first.id);}}/>
    :<Button type="submit" disabled={saving||busy||!trip.families.length||!trip.people.length}><Plus size={17}/> {t.saveExpense}</Button>}
  </form>
 </Sheet>;
}

/** Spend: a summary, receipts waiting for a look, and every expense by day. Adding opens a sheet. */
export function Expenses({trip,user,role,save,resolve,onScan,onReceiptAction,onCombine,busy,addRequested=null,onAddHandled}:{trip:Trip;user:Pick<User,'id'>|null|undefined;role:string;save:Save;resolve:Resolve;onScan:()=>void;onReceiptAction:(id:string,action:'retry'|'manual'|'dismiss')=>void;onCombine?:(ids:string[])=>Promise<boolean>;busy:boolean;addRequested?:{eventId?:string}|null;onAddHandled?:()=>void}){
 // Photos of one long receipt that were uploaded as separate receipts can be combined, in the order they are picked.
 const [combining,setCombining]=useState<string[]|null>(null);
 const [openExpense,setOpenExpense]=useState<string|null>(null),[showVoid,setShowVoid]=useState(false),[adding,setAdding]=useState<false|{eventId?:string}>(false),[filter,setFilter]=useState<Expense['category']|'all'>('all');
 const [review,setReview]=useState<string|null>(null);
 // "Add new → Add an expense" opens the form once.
 useEffect(()=>{if(addRequested){setAdding(addRequested);onAddHandled?.();}},[addRequested]);
 const writable=(role==='organizer'||role==='member')&&!trip.archived;
 // Two expenses that are being compared, and whether that ended because there was nothing left to answer.
 const [pair,setPair]=useState<Pair|null>(null),[settled,setSettled]=useState(false),list=useRef<HTMLHeadingElement>(null);
 const compare=(next:Pair)=>{setSettled(false);setPair(next);};
 const leads:Leads={onCompare:compare,onOpen:setOpenExpense};
 useEffect(()=>{if(!writable){setAdding(false);setReview(null);setCombining(null);setPair(null);}},[writable]);
 // The row that opened the comparison is gone once it is answered: the keyboard goes on at the list.
 const compared=useRef(false);
 useEffect(()=>{if(compared.current&&!pair&&(!document.activeElement||document.activeElement===document.body))list.current?.focus({preventScroll:true});compared.current=!!pair;},[pair]);

 const receipt=trip.receipts.find(r=>r.id===review);
 const posted=trip.expenses.filter(e=>e.status==='posted');
 const spent=posted.reduce((n,e)=>n+e.total,0);
 const byCategory=CATEGORIES.map(([c])=>({c,amount:posted.filter(e=>e.category===c).reduce((n,e)=>n+e.total,0)})).filter(x=>x.amount>0);
 const voided=trip.expenses.filter(e=>e.status==='void');
 const shown=trip.expenses.filter(e=>(showVoid||e.status!=='void')&&(filter==='all'||e.category===filter)).slice().sort((a,b)=>b.date.localeCompare(a.date));
 // Read receipts waiting for a check show in the overview on their day too, so nothing scanned goes unnoticed.
 // Once confirmed (even before the server has caught up), the expense stands for it.
 const confirmed=new Set(posted.flatMap(e=>e.receiptIds??[]));
 const waiting=trip.receipts.filter(r=>['queued','processing','review','failed'].includes(r.status)&&!confirmed.has(r.id)).map(r=>({...r,...readingOf(r,trip)}));
 const toCheck=waiting.filter(r=>r.status==='review'&&(filter==='all'||filter==='food'));
 const checkDate=(r:Pick<Receipt,'date'>)=>receiptDate(r.date);
 // A receipt waiting to be checked still holds the amounts PRINTED on it. Adding a dollar receipt's
 // cents to a euro one would be adding two different currencies, so the running "in receipts to
 // check" figure counts only the ones already in the trip's currency, and says how many it left out.
 // One whose currency is still an open question ('') belongs to neither.
 const pendingReceipts=waiting.filter(r=>r.status==='review');
 const pendingTotal=pendingReceipts.filter(r=>r.currency===(trip.currency??'EUR')).reduce((n,r)=>n+(r.total??0),0);
 const pendingUnclear=pendingReceipts.filter(r=>!r.currency).length;
 const pendingForeign=pendingReceipts.filter(r=>r.currency!==(trip.currency??'EUR')).length-pendingUnclear;
 const days=[...new Set([...shown.map(e=>e.date),...toCheck.map(checkDate)])].sort((a,b)=>b.localeCompare(a));
 const whoPaid=(e:Expense)=>{const name=trip.families.find(f=>f.id===e.payers[0]?.familyId)?.name;return e.payers.length>1?t.familiesPaid(e.payers.length):name===undefined?t.unknownPaid:t.paid(name);};
 return <>
  <section className="card spend-summary" aria-label={t.summary}>
   <div className="spend-total"><span className="eyebrow">{t.spentSoFar}</span><strong>{formatCurrency(spent,trip.currency)}</strong><small>{t.count(posted.length)}{trip.people.length&&spent>0?` · ${t.perPerson(formatCurrency(Math.round(spent/trip.people.length),trip.currency))}`:''}{pendingTotal>0?` · ${t.inReceipts(formatCurrency(pendingTotal,trip.currency))}`:''}{pendingForeign>0?` · ${t.foreignReceipts(pendingForeign)}`:''}{pendingUnclear>0?` · ${t.unclearReceipts(pendingUnclear)}`:''}</small></div>
   {writable&&<div className="spend-actions"><Button onClick={()=>setAdding({})} disabled={!trip.families.length||!trip.people.length}><Plus size={17}/> {t.add}</Button><Button kind="secondary" onClick={onScan}><Camera size={17}/> {t.scan}</Button></div>}
   {byCategory.length>0&&<div className="spend-breakdown">
    <div className="spend-bar" aria-hidden="true">{byCategory.map(x=><span key={x.c} className={`cat-${x.c}`} style={{flexGrow:x.amount}}/>)}</div>
    <ul className="spend-legend">{byCategory.map(x=><li key={x.c}><i className={`cat-${x.c}`}/>{t.categories[x.c]} <b>{formatCurrency(x.amount,trip.currency)}</b></li>)}</ul>
   </div>}
   {(!trip.families.length||!trip.people.length)&&<p className="helper">{t.addPeopleFirst}</p>}
  </section>
  <div role="status" className="twice-settled">{settled&&<SettledNote onDismiss={()=>setSettled(false)}/>}</div>
  <TwiceCard trip={trip} me={user} role={role} onOpen={compare}/>
  {waiting.length>0&&<section className="card review-section inbox-first" aria-label={t.inbox}><div className="card-head"><div><span className="eyebrow">{t.inboxEyebrow}</span><h2>{t.inbox}</h2></div>{writable&&onCombine&&waiting.filter(r=>r.status!=='processing').length>1&&(combining?<button type="button" className="text-button" onClick={()=>setCombining(null)}>{common.cancel}</button>:<button type="button" className="text-button" onClick={()=>setCombining([])}>{t.combinePhotos}</button>)}</div>
  {writable&&combining&&<p className="helper">{t.combineHow}</p>}
  {waiting.map(r=><div className={`receipt-row${combining?.includes(r.id)?' picked':''}`} key={r.id}>{writable&&combining&&r.status!=='processing'?<label className="combine-pick"><input type="checkbox" aria-label={t.combineOne(r.merchant)} checked={combining.includes(r.id)} onChange={()=>setCombining(c=>c!.includes(r.id)?c!.filter(x=>x!==r.id):[...c!,r.id])}/>{combining.includes(r.id)&&<b>{combining.indexOf(r.id)+1}</b>}</label>:null}<img className="receipt-thumb" src={`/api/v1/trips/${trip.id}/receipts/${r.id}/image`} alt="" loading="lazy"/><span className="receipt-text"><strong>{r.merchant||t.receiptPhoto}</strong><small>{(r.pages??1)>1?`${t.photos(r.pages!)} · `:''}{r.status==='review'?`${t.items(r.items.length)} · ${r.total===null?t.totalMissing:formatCurrency(r.total,r.currency)}${r.currency?'':` (${t.currencyUnclear})`} · ${t.ready}`:r.status==='failed'?t.couldNotRead(r.error?errorText(r.error):''):r.status==='processing'?t.reading:t.waiting}</small></span><span className="receipt-actions-row" hidden={!!combining}>{writable&&r.status==='review'&&<Button kind="secondary" onClick={()=>setReview(r.id)}>{t.review}</Button>}{writable&&r.status==='failed'&&<><Button kind="secondary" disabled={busy} onClick={()=>{setReview(r.id);onReceiptAction(r.id,'manual');}}>{t.editManually}</Button><Button kind="ghost" disabled={busy} onClick={()=>onReceiptAction(r.id,'retry')}>{t.retry}</Button><Button kind="ghost" disabled={busy} onClick={()=>{if(window.confirm(t.confirmDiscard))onReceiptAction(r.id,'dismiss');}}>{t.discard}</Button></>}{(r.status==='queued'||r.status==='processing')&&<span className={`pill ${r.status}`}>{t.status[r.status]}</span>}</span></div>)}
  {writable&&combining&&<Button disabled={busy||combining.length<2} onClick={async()=>{if(await onCombine!(combining))setCombining(null);}}>{combining.length<2?t.combinePick:t.combine(combining.length)}</Button>}</section>}
  <section className="card expense-list">
   <div className="card-head"><div><span className="eyebrow">{t.listEyebrow}</span><h2 ref={list} tabIndex={-1}>{t.list}</h2></div></div>
   {trip.expenses.length>0&&<div className="filter-chips" role="group" aria-label={t.showCategory}>{(['all',...CATEGORIES.map(([c])=>c)] as const).map(c=><button key={c} type="button" className={filter===c?'on':''} aria-pressed={filter===c} onClick={()=>setFilter(c)}>{c==='all'?t.all:t.categories[c]}</button>)}</div>}
   {days.map(d=>{const list=shown.filter(e=>e.date===d),sum=list.filter(e=>e.status==='posted').reduce((n,e)=>n+e.total,0);
    return <div className="expense-day" key={d}><h3 className="day-head"><span>{d?fmt(d):t.dateMissing}</span><span>{formatCurrency(sum,trip.currency)}</span></h3>
     {toCheck.filter(r=>checkDate(r)===d).map(r=><button type="button" disabled={!writable} className="list-row row-button to-check" key={r.id} onClick={()=>setReview(r.id)} aria-label={t.reviewReceipt(r.merchant)}>
       <span className="list-icon"><ReceiptText size={19}/></span>
       <div><strong>{r.merchant||t.receipt}</strong><small><span className="check-tag">{t.toCheck}</span> {t.notInTotals(r.items.length)}{!r.currency&&` · ${t.currencyUnclear}`}</small></div>
       <b className="row-amount">{r.total===null?'':formatCurrency(r.total,r.currency)}</b>{writable&&<span className="review-link">{t.review}</span>}</button>)}
     {list.map(e=>{const [category,Icon]=categoryOf(e.category),entry=entryOf(e);
      return <button type="button" className={`list-row row-button ${e.status==='void'?'voided':''}`} key={e.id} onClick={()=>setOpenExpense(e.id)} aria-label={t.open(e.title)}>
       <span className={`list-icon cat-${e.category}`} title={t.categories[category]}><Icon size={19}/></span>
       <div><strong>{e.title}</strong><small>{whoPaid(e)} · {describeSplit(trip,e)}{e.status==='void'?` · ${t.voided}`:''}</small></div>
       <b className={e.total<0?'row-amount refund':'row-amount'}>{e.total<0?t.refund(formatCurrency(-e.total,trip.currency)):formatCurrency(e.total,trip.currency)}{entry&&<small>{t.amountPaid(formatCurrency(Math.abs(entry.total),entry.currency))}</small>}</b><ArrowRight size={16} aria-hidden="true"/></button>;})}
    </div>;})}
   {!shown.length&&(trip.expenses.length?<p className="helper">{t.noneInCategory}</p>:<Empty icon={<ReceiptText/>} heading={t.emptyTitle} body={t.empty} action={writable&&<Button kind="secondary" onClick={()=>setAdding({})} disabled={!trip.people.length}><Plus size={17}/> {t.add}</Button>}/>)}
   {voided.length>0&&<button type="button" className="text-button" onClick={()=>setShowVoid(v=>!v)}>{showVoid?t.hideVoided:t.showVoided(voided.length)}</button>}
  </section>
  {writable&&adding&&<ExpenseForm trip={trip} user={user} {...leads} save={save} busy={busy} forEvent={adding.eventId} onClose={()=>setAdding(false)}/>}
  {(()=>{const e=trip.expenses.find(x=>x.id===openExpense);return e?<ExpenseSheet key={e.id} trip={trip} user={user} {...leads} expense={e} editable={writable&&canChange(trip,user,role,e)} save={save} busy={busy} onClose={()=>setOpenExpense(null)}/>:null;})()}
  {writable&&receipt&&receipt.status==='review'&&<ReceiptReview key={receipt.id} trip={trip} user={user} {...leads} receipt={receipt} today={today()} busy={busy} onClose={()=>setReview(null)} onDismiss={()=>{setReview(null);onReceiptAction(receipt.id,'dismiss');}} save={save}/>}
  {writable&&pair&&<PairSheet key={pair.join(' ')} trip={trip} pair={pair} me={user} role={role} busy={busy} resolve={resolve} onClose={()=>setPair(null)} onSettled={()=>{setPair(null);setSettled(true);}}/>}
 </>;
}
