import {errorText,foreignClosed} from './i18n/errors.js';
import {Fragment,useEffect,useState,type FormEvent} from 'react';
import {ArrowRight,BedDouble,Camera,Car,ChevronDown,Coins,Plus,ReceiptText,Sun,UtensilsCrossed} from 'lucide-react';
import {convertCents,convertParts,entryCurrencies,foreignEntryOpen,rate,type Currency,type Expense,type Receipt,type Trip,type User} from '../../../packages/domain/src/model.js';
import {formatCurrency,currencySymbol} from './currency.js';
import {receiptCents,receiptDate} from './receipt-draft.js';
import {ReceiptReview} from './receipt-review.js';
import {AmountRead,Button,Empty,Sheet,type Save,cents,fmt,money,number,today,uid} from './common.js';
import {ExpenseSheet,canChange} from './money.js';
import {SplitEditor,compileSplit,describeSplit,initialSplit,type SplitState} from './split.js';

import {useExpenseSave} from './use-expense-save.js';
export const CATEGORIES:[Expense['category'],string,typeof Coins][]=[['food','Food',UtensilsCrossed],['activity','Activity',Sun],['transport','Transport',Car],['stay','Stay',BedDouble],['other','Other',Coins]];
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

function ExpenseForm({trip,save,busy,onClose,forEvent}:{trip:Trip;save:Save;busy:boolean;onClose:()=>void;forEvent?:string}){
 // Started from a plan (e.g. a restaurant's bill): linked to it, named and dated after it.
 const {submit,saving,failure}=useExpenseSave(save,onClose);
 const preset=trip.events.find(e=>e.id===forEvent);
 const [title,setTitle]=useState(preset?.title??''),[date,setDate]=useState(preset?.date??today()),[amount,setAmount]=useState(''),[payer,setPayer]=useState(trip.families[0]?.id??''),[eventId,setEventId]=useState(preset?.id??''),[category,setCategory]=useState<Expense['category']>('food');
 // Starts as an equal split between all families, shown as one line; the full options open on request.
 const [split,setSplit]=useState<SplitState>(()=>initialSplit(trip,trip.people,null,'families')),[showSplit,setShowSplit]=useState(false);
 const [notes,setNotes]=useState(''),[showNotes,setShowNotes]=useState(false),[refund,setRefund]=useState(false),[multiPay,setMultiPay]=useState(false),[payAmounts,setPayAmounts]=useState<Record<string,string>>({}),[error,setError]=useState('');
 // The trip settles in one currency. Picking the other one means the amounts typed here are in THAT
 // currency and are converted once, now, at `entryRate`; the expense itself is stored in trip cents.
 const tripCurrency=trip.currency??'EUR';
 const [entryCurrency,setEntryCurrency]=useState<Currency>(tripCurrency);
 const [rateText,setRateText]=useState(trip.foreignRate?number(trip.foreignRate):'');
 const foreign=entryCurrency!==tripCurrency;
 // Only offered while the trip has a rate. If the rate goes while this form is open, the choice stays
 // and saving is refused: falling back to the trip currency would relabel the amount already typed.
 const choices=entryCurrencies(trip,entryCurrency),closed=foreign&&!foreignEntryOpen(trip);
 const entryRate=Number(rateText.replace(',','.'));
 const rateOk=!foreign||(Number.isFinite(entryRate)&&entryRate>0&&rate.safeParse(entryRate).success);
 const typed=(refund?-1:1)*(amount.trim()?cents(amount):0);
 const entryTotal=foreign?typed:undefined;
 const total=foreign?(rateOk&&Number.isSafeInteger(typed)?convertCents(typed,entryRate):NaN):typed;
 const create=async(e:FormEvent)=>{
  e.preventDefault();setError('');
  if(closed){setError(foreignClosed(entryCurrency));return;}
  if(foreign&&!rateOk){setError(`Enter how many ${tripCurrency} one ${entryCurrency} is worth.`);return;}
  if(!Number.isSafeInteger(total)||!total||!payer){setError('Enter a valid amount and who paid.');return;}
  // An expense for a plan is shared by the people joining it; otherwise the split options decide.
  const ev=trip.events.find(x=>x.id===eventId);
  if(ev&&!ev.participants.length){setError('Nobody has joined that plan yet.');return;}
  const compiled=ev?{weights:ev.participants,fixed:[],personFixed:[],mode:undefined}:compileSplit(split,trip.people,total,trip);
  if('error' in compiled){setError(compiled.error);return;}
  // With several payers the contributions are typed in the same currency as the amount, so for a
  // foreign expense they are converted together and still add up to the stored total exactly. They
  // have to be checked BEFORE converting: the conversion hands out exactly the total's cents, so it
  // would make any set of contributions add up and quietly change what each family is owed.
  const typedTotal=foreign?typed:total;
  const contributions=multiPay?readContributions(payAmounts,trip.families,typedTotal):[{familyId:payer,amount:typedTotal}];
  if(contributions==='invalid'){setError('Enter each amount paid with at most two decimal places.');return;}
  if(contributions==='mismatch'){setError(`Amounts paid must add up to ${formatCurrency(Math.abs(typedTotal),entryCurrency)}.`);return;}
  const converted=foreign?convertParts(contributions.map(p=>p.amount),entryRate,total):contributions.map(p=>p.amount);
  const payers=contributions.map((p,i)=>({familyId:p.familyId,amount:converted[i]}));
  if(payers.reduce((n,p)=>n+p.amount,0)!==total){setError('Amounts paid must add up to the expense total.');return;}
  await submit({id:uid(),title:title.trim(),date,category,total,payers,lines:[{id:uid(),label:title.trim(),amount:total,splits:[{amount:total,eventId:ev?.id??null,eventVersion:ev?.version,...compiled}]}],notes:notes.trim(),receiptIds:[],status:'posted',version:0,
   ...(foreign?{entryCurrency,entryTotal,entryRate}:{})});
 };
 return <Sheet title="Add an expense" eyebrow="Spend" onClose={onClose}>
  <form className="form-stack expense-form" id="quick-expense" onSubmit={create}>
   <label className="amount-field">Amount in {entryCurrency}<span className="amount-input"><i aria-hidden="true">{currencySymbol[entryCurrency]}</i><input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} placeholder={money(0)} autoFocus required/></span></label>
   <AmountRead value={amount} currency={entryCurrency}/>
   {choices.length>1&&<label>Paid in<select value={entryCurrency} onChange={e=>setEntryCurrency(e.target.value as Currency)}>{choices.map(c=><option key={c} value={c}>{c===tripCurrency?`${c} · the trip currency`:c}</option>)}</select></label>}
   {closed&&<p className="form-error" role="alert">{foreignClosed(entryCurrency)}</p>}
   {foreign&&!closed&&<><label>One {entryCurrency} is worth, in {tripCurrency}<input inputMode="decimal" value={rateText} onChange={e=>setRateText(e.target.value)} placeholder="0.92" required/></label>
    <p className="helper">{rateOk?(Number.isSafeInteger(typed)&&typed?<>This expense counts as <strong>{formatCurrency(total,tripCurrency)}</strong> in the trip's balances, converted once at {entryRate}. Everything is settled in {tripCurrency}.</>:<>Amounts are converted once at this rate and stored in {tripCurrency}; the balances stay in {tripCurrency}.</>):<>Enter how many {tripCurrency} one {entryCurrency} is worth, for example 0.92.</>}</p></>}
   <label>What was it?<input value={title} onChange={e=>setTitle(e.target.value)} placeholder="Groceries for dinner" required/></label>
   <label>Paid by<select value={payer} onChange={e=>setPayer(e.target.value)} disabled={multiPay}>{trip.families.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
   <div className="form-row"><label>Date<input type="date" value={date} onChange={e=>setDate(e.target.value)} required/></label>
    <label>Category<select value={category} onChange={e=>setCategory(e.target.value as Expense['category'])}>{CATEGORIES.map(([c,l])=><option key={c} value={c}>{l}</option>)}</select></label></div>
   <label>For<select value={eventId} onChange={e=>setEventId(e.target.value)}><option value="">General expense</option>{trip.events.map(e=><option key={e.id} value={e.id} disabled={!e.participants.length}>{e.title}{e.participants.length?'':' (nobody joining yet)'}</option>)}</select></label>
   {showNotes?<label>Notes (optional)<textarea rows={2} maxLength={2000} value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Tip included, paid by card" autoFocus/></label>
    :<button type="button" className="text-button add-note" onClick={()=>setShowNotes(true)}><Plus size={15}/> Add a note</button>}
   {eventId?<p className="helper">Shared by the people joining that plan, by their shares.</p>
    :showSplit?<SplitEditor trip={trip} people={trip.people} total={total} value={split} onChange={setSplit}/>
    :<div className="split-summary"><span><strong>Split equally between families</strong><small>{trip.families.length} {trip.families.length===1?'family':'families'}{Number.isSafeInteger(total)&&total?(Math.abs(total)%Math.max(1,trip.families.length)?` · about ${formatCurrency(Math.round(Math.abs(total)/trip.families.length),trip.currency)} each`:` · ${formatCurrency(Math.abs(total)/trip.families.length,trip.currency)} each`):''}</small></span><button type="button" className="text-button" onClick={()=>setShowSplit(true)}>Other split options</button></div>}
   <details className="advanced"><summary>Several payers or a refund <ChevronDown size={16}/></summary>
    <label className="check-label"><input type="checkbox" checked={refund} onChange={e=>setRefund(e.target.checked)}/> This is a refund received by the payer</label>
    <label className="check-label"><input type="checkbox" checked={multiPay} onChange={e=>setMultiPay(e.target.checked)}/> More than one family paid</label>
    {multiPay&&trip.families.map(f=><Fragment key={f.id}><label>{f.name} paid in {entryCurrency}<input inputMode="decimal" value={payAmounts[f.id]??''} onChange={e=>setPayAmounts({...payAmounts,[f.id]:e.target.value})} placeholder={money(0)}/></label><AmountRead value={payAmounts[f.id]??''} currency={entryCurrency}/></Fragment>)}
   </details>
   {(error||failure)&&<p className="form-error" role="alert">{error||failure}</p>}
   <Button type="submit" disabled={saving||busy||!trip.families.length||!trip.people.length}><Plus size={17}/> Save expense</Button>
  </form>
 </Sheet>;
}

/** Spend: a summary, receipts waiting for a look, and every expense by day. Adding opens a sheet. */
export function Expenses({trip,user,role,save,onScan,onReceiptAction,onCombine,busy,addRequested=null,onAddHandled}:{trip:Trip;user:User|null|undefined;role:string;save:Save;onScan:()=>void;onReceiptAction:(id:string,action:'retry'|'manual'|'dismiss')=>void;onCombine?:(ids:string[])=>Promise<boolean>;busy:boolean;addRequested?:{eventId?:string}|null;onAddHandled?:()=>void}){
 // Photos of one long receipt that were uploaded as separate receipts can be combined, in the order they are picked.
 const [combining,setCombining]=useState<string[]|null>(null);
 const [openExpense,setOpenExpense]=useState<string|null>(null),[showVoid,setShowVoid]=useState(false),[adding,setAdding]=useState<false|{eventId?:string}>(false),[filter,setFilter]=useState<Expense['category']|'all'>('all');
 const [review,setReview]=useState<string|null>(null);
 // "Add new → Add an expense" opens the form once.
 useEffect(()=>{if(addRequested){setAdding(addRequested);onAddHandled?.();}},[addRequested]);
 const writable=(role==='organizer'||role==='member')&&!trip.archived;
 useEffect(()=>{if(!writable){setAdding(false);setReview(null);setCombining(null);}},[writable]);

 const receipt=trip.receipts.find(r=>r.id===review);
 const posted=trip.expenses.filter(e=>e.status==='posted');
 const spent=posted.reduce((n,e)=>n+e.total,0);
 const byCategory=CATEGORIES.map(([c,label])=>({c,label,amount:posted.filter(e=>e.category===c).reduce((n,e)=>n+e.total,0)})).filter(x=>x.amount>0);
 const voided=trip.expenses.filter(e=>e.status==='void');
 const shown=trip.expenses.filter(e=>(showVoid||e.status!=='void')&&(filter==='all'||e.category===filter)).slice().sort((a,b)=>b.date.localeCompare(a.date));
 // Read receipts waiting for a check show in the overview on their day too, so nothing scanned goes unnoticed.
 // Once confirmed (even before the server has caught up), the expense stands for it.
 const confirmed=new Set(posted.flatMap(e=>e.receiptIds??[]));
 const waiting=trip.receipts.filter(r=>['queued','processing','review','failed'].includes(r.status)&&!confirmed.has(r.id)).map(r=>({...r,total:receiptCents(r.total)}));
 const toCheck=waiting.filter(r=>r.status==='review'&&(filter==='all'||filter==='food'));
 const checkDate=(r:Receipt)=>receiptDate(r.date);
 // A receipt waiting to be checked still holds the amounts PRINTED on it. Adding a dollar receipt's
 // cents to a euro one would be adding two different currencies, so the running "in receipts to
 // check" figure counts only the ones already in the trip's currency, and says how many it left out.
 const pendingReceipts=waiting.filter(r=>r.status==='review');
 const pendingTotal=pendingReceipts.filter(r=>(r.currency??trip.currency??'EUR')===(trip.currency??'EUR')).reduce((n,r)=>n+(r.total??0),0);
 const pendingForeign=pendingReceipts.length-pendingReceipts.filter(r=>(r.currency??trip.currency??'EUR')===(trip.currency??'EUR')).length;
 const days=[...new Set([...shown.map(e=>e.date),...toCheck.map(checkDate)])].sort((a,b)=>b.localeCompare(a));
 const payerName=(e:Expense)=>e.payers.length>1?`${e.payers.length} families`:trip.families.find(f=>f.id===e.payers[0]?.familyId)?.name??'Unknown';
 return <>
  <section className="card spend-summary" aria-label="Trip spending">
   <div className="spend-total"><span className="eyebrow">Spent so far</span><strong>{formatCurrency(spent,trip.currency)}</strong><small>{posted.length} expense{posted.length===1?'':'s'}{trip.people.length&&spent>0?` · about ${formatCurrency(Math.round(spent/trip.people.length),trip.currency)} per person`:''}{pendingTotal>0?` · ${formatCurrency(pendingTotal,trip.currency)} in receipts to check`:''}{pendingForeign>0?` · ${pendingForeign} receipt${pendingForeign===1?'':'s'} to check in another currency`:''}</small></div>
   {writable&&<div className="spend-actions"><Button onClick={()=>setAdding({})} disabled={!trip.families.length||!trip.people.length}><Plus size={17}/> Add expense</Button><Button kind="secondary" onClick={onScan}><Camera size={17}/> Scan a receipt</Button></div>}
   {byCategory.length>0&&<div className="spend-breakdown">
    <div className="spend-bar" aria-hidden="true">{byCategory.map(x=><span key={x.c} className={`cat-${x.c}`} style={{flexGrow:x.amount}}/>)}</div>
    <ul className="spend-legend">{byCategory.map(x=><li key={x.c}><i className={`cat-${x.c}`}/>{x.label} <b>{formatCurrency(x.amount,trip.currency)}</b></li>)}</ul>
   </div>}
   {(!trip.families.length||!trip.people.length)&&<p className="helper">Add families and people first, so costs can be shared.</p>}
  </section>
  {waiting.length>0&&<section className="card review-section inbox-first" aria-label="Receipt inbox"><div className="card-head"><div><span className="eyebrow">A human final look</span><h2>Receipt inbox</h2></div>{writable&&onCombine&&waiting.filter(r=>r.status!=='processing').length>1&&(combining?<button type="button" className="text-button" onClick={()=>setCombining(null)}>Cancel</button>:<button type="button" className="text-button" onClick={()=>setCombining([])}>Combine photos</button>)}</div>
  {writable&&combining&&<p className="helper">Tap the photos of one long receipt from top to bottom; they are read again together as one receipt.</p>}
  {waiting.map(r=><div className={`receipt-row${combining?.includes(r.id)?' picked':''}`} key={r.id}>{writable&&combining&&r.status!=='processing'?<label className="combine-pick"><input type="checkbox" aria-label={`Combine ${r.merchant||'receipt photo'}`} checked={combining.includes(r.id)} onChange={()=>setCombining(c=>c!.includes(r.id)?c!.filter(x=>x!==r.id):[...c!,r.id])}/>{combining.includes(r.id)&&<b>{combining.indexOf(r.id)+1}</b>}</label>:null}<img className="receipt-thumb" src={`/api/v1/trips/${trip.id}/receipts/${r.id}/image`} alt="" loading="lazy"/><span className="receipt-text"><strong>{r.merchant||'Receipt photo'}</strong><small>{(r.pages??1)>1?`${r.pages} photos · `:''}{r.status==='review'?`${r.items.length} items · ${r.total===null?'Total missing':formatCurrency(r.total,r.currency??trip.currency)} · ready for your check`:r.status==='failed'?`Could not read it${r.error?` (${errorText(r.error)})`:''}`:r.status==='processing'?'The fairy is reading it…':'Waiting to be read…'}</small></span><span className="receipt-actions-row" hidden={!!combining}>{writable&&r.status==='review'&&<Button kind="secondary" onClick={()=>setReview(r.id)}>Review</Button>}{writable&&r.status==='failed'&&<><Button kind="secondary" disabled={busy} onClick={()=>{setReview(r.id);onReceiptAction(r.id,'manual');}}>Edit manually</Button><Button kind="ghost" disabled={busy} onClick={()=>onReceiptAction(r.id,'retry')}>Retry</Button><Button kind="ghost" disabled={busy} onClick={()=>{if(window.confirm('Remove this receipt? You can still add the expense by hand.'))onReceiptAction(r.id,'dismiss');}}>Discard</Button></>}{(r.status==='queued'||r.status==='processing')&&<span className={`pill ${r.status}`}>{r.status==='queued'?'queued':'reading'}</span>}</span></div>)}
  {writable&&combining&&<Button disabled={busy||combining.length<2} onClick={async()=>{if(await onCombine!(combining))setCombining(null);}}>{combining.length<2?'Pick at least two photos':`Combine ${combining.length} photos into one receipt`}</Button>}</section>}
  <section className="card expense-list">
   <div className="card-head"><div><span className="eyebrow">The running story</span><h2>Expenses</h2></div></div>
   {trip.expenses.length>0&&<div className="filter-chips" role="group" aria-label="Show category">{[['all','All'] as const,...CATEGORIES.map(([c,l])=>[c,l] as const)].map(([c,l])=><button key={c} type="button" className={filter===c?'on':''} aria-pressed={filter===c} onClick={()=>setFilter(c)}>{l}</button>)}</div>}
   {days.map(d=>{const list=shown.filter(e=>e.date===d),sum=list.filter(e=>e.status==='posted').reduce((n,e)=>n+e.total,0);
    return <div className="expense-day" key={d}><h3 className="day-head"><span>{d?fmt(d):'Date missing'}</span><span>{formatCurrency(sum,trip.currency)}</span></h3>
     {toCheck.filter(r=>checkDate(r)===d).map(r=><button type="button" disabled={!writable} className="list-row row-button to-check" key={r.id} onClick={()=>setReview(r.id)} aria-label={`Review receipt ${r.merchant||'photo'}`}>
       <span className="list-icon"><ReceiptText size={19}/></span>
       <div><strong>{r.merchant||'Receipt'}</strong><small><span className="check-tag">To check</span> {r.items.length} items · not in the totals yet</small></div>
       <b className="row-amount">{r.total===null?'':formatCurrency(r.total,r.currency??trip.currency)}</b>{writable&&<span className="review-link">Review</span>}</button>)}
     {list.map(e=>{const [,label,Icon]=categoryOf(e.category);
      return <button type="button" className={`list-row row-button ${e.status==='void'?'voided':''}`} key={e.id} onClick={()=>setOpenExpense(e.id)} aria-label={`Open ${e.title}`}>
       <span className={`list-icon cat-${e.category}`} title={label}><Icon size={19}/></span>
       <div><strong>{e.title}</strong><small>{payerName(e)} paid · {describeSplit(trip,e)}{e.status==='void'?' · voided':''}</small></div>
       <b className={e.total<0?'row-amount refund':'row-amount'}>{e.total<0?`Refund ${formatCurrency(-e.total,trip.currency)}`:formatCurrency(e.total,trip.currency)}{e.entryCurrency&&e.entryTotal!==undefined&&<small>{formatCurrency(Math.abs(e.entryTotal),e.entryCurrency)} paid</small>}</b><ArrowRight size={16} aria-hidden="true"/></button>;})}
    </div>;})}
   {!shown.length&&(trip.expenses.length?<p className="helper">Nothing in this category yet.</p>:<Empty icon={<ReceiptText/>} heading="The slate is clean" body="Add a first purchase or scan a receipt to get going." action={writable&&<Button kind="secondary" onClick={()=>setAdding({})} disabled={!trip.people.length}><Plus size={17}/> Add expense</Button>}/>)}
   {voided.length>0&&<button type="button" className="text-button" onClick={()=>setShowVoid(v=>!v)}>{showVoid?'Hide voided expenses':`Show voided expenses (${voided.length})`}</button>}
  </section>
  {writable&&adding&&<ExpenseForm trip={trip} save={save} busy={busy} forEvent={adding.eventId} onClose={()=>setAdding(false)}/>}
  {(()=>{const e=trip.expenses.find(x=>x.id===openExpense);return e?<ExpenseSheet key={e.id} trip={trip} expense={e} editable={writable&&canChange(trip,user,role,e)} save={save} busy={busy} onClose={()=>setOpenExpense(null)}/>:null;})()}
  {writable&&receipt&&receipt.status==='review'&&<ReceiptReview key={receipt.id} trip={trip} receipt={receipt} today={today()} busy={busy} onClose={()=>setReview(null)} onDismiss={()=>{setReview(null);onReceiptAction(receipt.id,'dismiss');}} save={save}/>}
 </>;
}
