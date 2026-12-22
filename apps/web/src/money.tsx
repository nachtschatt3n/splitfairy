import {errorText,foreignClosed} from './i18n/errors.js';
import {api,type ExpenseRevision} from './api.js';
import {Fragment,useEffect,useRef,useState,type FormEvent} from 'react';
import {allocateExpense} from '../../../packages/domain/src/accounting.js';
import {AmountRead,expenseCents} from './amount.js';
import {deviceDateTime,number} from './format.js';
import {formatCurrency} from './currency.js';
import {SplitEditor,compileSplit,describeSplit,initialSplit,splitWho,type SplitState} from './split.js';
import {ArrowRight,Pencil,RotateCcw} from 'lucide-react';
import {convertCents,entryCurrencies,foreignEntryOpen,money as validCents,rate,type Currency,type Expense,type Payment,type Trip,type User} from '../../../packages/domain/src/model.js';
import {Button,Sheet,cents,fmt,money,today,uid,type Remove,type Save} from './common.js';

const CATEGORIES:[Expense['category'],string][]=[['food','Food'],['activity','Activity'],['transport','Transport'],['stay','Stay'],['other','Other']];
const familyName=(trip:Trip,id:string)=>trip.families.find(f=>f.id===id)?.name??'Removed family';
/** What currency an edit form is currently stating an amount in: null for the trip's own currency,
 *  'invalid' when a foreign currency is chosen but its rate cannot be used. Never guess a rate — a
 *  foreign amount read as trip currency would silently move the ledger total. */
export function readEntry(tripCurrency:Currency,entryCurrency:Currency,rateText:string):{currency:Currency;rate:number}|'invalid'|null{
 if(entryCurrency===tripCurrency)return null;
 const value=Number(rateText.replace(',','.'));
 return Number.isFinite(value)&&value>0&&rate.safeParse(value).success?{currency:entryCurrency,rate:value}:'invalid';
}
/** A rate as text for its field, empty when there is none. */
const rateField=(rate:number|null|undefined)=>rate===null||rate===undefined?'':number(rate);
export const canChange=(trip:Trip,user:User|null|undefined,role:string,item:{authorId:string})=>!trip.archived&&role!=='viewer'&&(role==='organizer'||(!!user&&item.authorId===user.id));

/** A single-line, single-split expense (not from a receipt) can be edited completely, split options included; anything richer keeps its split. */
function simpleSplit(e:Expense){const split=e.lines.length===1&&e.lines[0].splits.length===1?e.lines[0].splits[0]:null;return split&&!e.receiptIds.length?split:null;}

export function ExpenseSheet({trip,expense:latest,editable,save,busy,onClose}:{trip:Trip;expense:Expense;editable:boolean;save:Save;busy:boolean;onClose:()=>void}){
 const [editing,setEditing]=useState(false),[opened,setOpened]=useState(latest);
 // An edit is checked against the expense as it was opened, not against a newer one this form never showed.
 const expense=editing?opened:latest;
 const split=simpleSplit(expense),singlePayer=expense.payers.length===1;
 const [failure,setFailure]=useState('');
 const [notes,setNotes]=useState(expense.notes??''),[title,setTitle]=useState(expense.title),[date,setDate]=useState(expense.date),[category,setCategory]=useState(expense.category);
 const [amount,setAmount]=useState(money(Math.abs(expense.entryTotal??expense.total))),[payer,setPayer]=useState(expense.payers[0]?.familyId??'');
 const [eventId,setEventId]=useState(split?.eventId??''),[splitState,setSplitState]=useState<SplitState>(()=>initialSplit(trip,trip.people,split));
 const [originalSplit,setOriginalSplit]=useState(splitState);
 const [editSplit,setEditSplit]=useState(false),[editPayers,setEditPayers]=useState(!singlePayer);
 const sign=Math.sign(expense.total)||1,currency=trip.currency??'EUR';
 // An expense is edited in the currency it was paid in. The currency and rate are editable, so an
 // amount entered in the wrong currency can be re-stated later; the conversion still happens once,
 // on save, and the stored trip-currency total is always what the foreign amount converts to.
 const [entryCurrency,setEntryCurrency]=useState<Currency>(expense.entryCurrency??currency);
 const [rateText,setRateText]=useState(rateField(expense.entryRate??trip.foreignRate));
 const reading=readEntry(currency,entryCurrency,rateText);
 const foreign=reading!==null;
 const entry=reading==='invalid'?null:reading;
 // Without a trip rate the server takes no new reading, so an expense keeps the one it has: its amount
 // and rate are shown but not editable, and the only other choice is the trip's own currency.
 const open=foreignEntryOpen(trip),choices=entryCurrencies(trip,expense.entryCurrency,entryCurrency);
 const typedCents=expenseCents(amount);
 const recorded=!!entry&&entry.currency===expense.entryCurrency&&entry.rate===expense.entryRate&&typedCents!==null&&sign*typedCents===expense.entryTotal;
 const chooseCurrency=(next:Currency)=>{
  setEntryCurrency(next);
  // Back to the currency it was recorded in, the trip's own included: what was typed meanwhile was in
  // the other currency, and nothing can convert it now.
  if(!open&&next===(expense.entryCurrency??currency)){setAmount(money(Math.abs(expense.entryTotal??expense.total)));setRateText(rateField(expense.entryRate));}
 };
 const initialContributions=()=>Object.fromEntries(trip.families.map(f=>[f.id,money(sign*paidBy(expense,f.id))]));
 // The payer contributions below are in the TRIP currency, so seeding them from the amount box means
 // converting first — a foreign figure dropped in as-is would label dollars as euros. Null when there
 // is nothing trustworthy to seed with (unreadable amount, or a foreign currency with no usable rate).
 const editedTotal=()=>{
  if(reading==='invalid')return null;
  const parsed=expenseCents(amount);
  return parsed===null?null:entry?convertCents(sign*parsed,entry.rate):sign*parsed;
 };
 const [contributions,setContributions]=useState(initialContributions);
 const startEdit=()=>{
  setNotes(expense.notes??'');setTitle(expense.title);setDate(expense.date);setCategory(expense.category);
  setAmount(money(Math.abs(expense.entryTotal??expense.total)));setPayer(expense.payers[0]?.familyId??'');setContributions(initialContributions());
  setEntryCurrency(expense.entryCurrency??currency);setRateText(rateField(expense.entryRate??trip.foreignRate));
  const original=initialSplit(trip,trip.people,split);
  setEventId(split?.eventId??'');setSplitState(original);setOriginalSplit(original);setEditSplit(false);setEditPayers(!singlePayer);
  setOpened(expense);setEditing(true);
 };
 // Use the same candidate for the inline preview and for the submitted command.
 const changes=()=>{
  if(foreign&&!open&&!recorded)return {error:foreignClosed(entryCurrency)};
  if(reading==='invalid')return {error:`Enter how many ${currency} one ${entryCurrency} is worth.`};
  const parsedAmount=expenseCents(amount);
  const typedTotal=split&&parsedAmount!==null?sign*parsedAmount:(expense.entryTotal??expense.total);
  const total=split&&parsedAmount!==null?(entry?convertCents(sign*parsedAmount,entry.rate):sign*parsedAmount):expense.total;
  const splitChanged=editSplit||eventId!==(split?.eventId??'')||(!eventId&&JSON.stringify(splitState)!==JSON.stringify(originalSplit));
  const recalculate=!!split&&(splitChanged||total!==expense.total);
  if(split&&(parsedAmount===null||parsedAmount<0||(recalculate&&!parsedAmount)||!validCents.safeParse(total).success))return {error:'Enter a valid amount with at most two decimal places.'};
  let payersChanged=false;
  let payers=expense.payers;
  if(editPayers){
   const entered:Expense['payers']=[];
   for(const family of trip.families){
    const field=contributions[family.id]?.trim();
    const value=field?expenseCents(field):0;
    if(value===null||!validCents.safeParse(value).success)return {error:'Enter each contribution with at most two decimal places.'};
    const paid=sign*value;
    if(paid)entered.push({familyId:family.id,amount:paid});
    if(paid!==paidBy(expense,family.id))payersChanged=true;
   }
   if(payersChanged)payers=entered;
  }else if(payer!==expense.payers[0].familyId||total!==expense.total){
   payersChanged=true;
   payers=[{familyId:payer,amount:total}];
  }
  if((payersChanged||total!==expense.total)&&(!payers.length||payers.reduce((n,row)=>n+row.amount,0)!==total))return {error:`Payer contributions must add up to ${formatCurrency(Math.abs(total),currency)}.`};
  if(!recalculate)return {total,entryTotal:typedTotal,payers,lines:expense.lines,allocations:expense.allocations,changed:payersChanged};
  const event=trip.events.find(item=>item.id===eventId);
  if(eventId&&!event?.participants.length)return {error:'Choose a plan that has participants.'};
  const compiled=event?{weights:event.participants,fixed:[],personFixed:[]}:compileSplit(splitState,trip.people,total,trip);
  if('error' in compiled)return {error:compiled.error};
  const nextSplit={...compiled,amount:total,eventId:event?.id??null,eventVersion:event?.version};
  const original=expense.lines[0].splits[0];
  const sameSplit=original.amount===nextSplit.amount&&original.eventId===nextSplit.eventId&&original.eventVersion===nextSplit.eventVersion
   &&original.mode===('mode' in nextSplit?nextSplit.mode:undefined)&&JSON.stringify(original.weights)===JSON.stringify(nextSplit.weights)
   &&JSON.stringify(original.fixed)===JSON.stringify(nextSplit.fixed)&&JSON.stringify(original.personFixed??[])===JSON.stringify(nextSplit.personFixed);
  if(sameSplit)return {total,entryTotal:typedTotal,payers,lines:expense.lines,allocations:expense.allocations,changed:payersChanged};
  try{
   const allocations=allocateExpense({total,payers,splits:[nextSplit]},trip.people);
   return {total,entryTotal:typedTotal,payers,allocations,lines:[{...expense.lines[0],amount:total,splits:[nextSplit]}],changed:true};
  }catch(error){return {error:errorText(error,'Could not recalculate the split.')};}
 };
 const candidate=editing?changes():null;
 // Who in each family owes what (family-level amounts, e.g. "by family", have no person).
 const perPerson=trip.people.map(p=>({name:p.name,familyId:p.familyId,amount:(expense.allocations??[]).filter(a=>a.personId===p.id).reduce((n,a)=>n+a.amount,0)})).filter(p=>p.amount);
 const shares=trip.families.map(f=>({id:f.id,amount:shareOf(expense,f.id)})).filter(s=>s.amount);
 const submit=async(e:FormEvent)=>{
  e.preventDefault();
  if(!editable||!candidate||'error' in candidate)return;
  const {allocations:_a,authorId:_b,entryCurrency:_c,entryRate:_d,entryTotal:_e,...value}=expense;
  await persist({...value,title:title.trim()||expense.title,date,category,notes:notes.trim(),
   total:candidate.total,payers:candidate.payers,lines:candidate.lines,
   ...(entry?{entryCurrency:entry.currency,entryRate:entry.rate,entryTotal:candidate.entryTotal}:{})});
 };
 const persist=async(value:unknown)=>{
  if(!editable)return;
  setFailure('');
  try{await save('expense',value,expense,{requireSuccess:true});onClose();}
  catch(error){setFailure(errorText(error,'Could not save this expense.'));}
 };
 const setStatus=async(status:Expense['status'])=>{const {allocations:_a,authorId:_b,...value}=expense;await persist({...value,status});};
 return <Sheet title={expense.title} eyebrow={expense.status==='void'?'Voided expense':'Expense'} onClose={onClose}>
  {failure&&<p role="alert">{failure}</p>}
  {expense.status==='posted'&&!expense.allocations?.length&&<p role="alert">Missing historical shares. Ask an organizer to check the previous version before editing.</p>}
  {!editing||!editable?<div className="detail">
   <dl className="facts"><div><dt>Amount</dt><dd>{formatCurrency(expense.total,trip.currency)}</dd></div>{expense.entryCurrency&&expense.entryRate&&expense.entryTotal!==undefined&&<div><dt>Paid in {expense.entryCurrency}</dt><dd>{formatCurrency(expense.entryTotal,expense.entryCurrency)} <small>at {expense.entryRate}</small></dd></div>}<div><dt>Date</dt><dd>{fmt(expense.date)}</dd></div><div><dt>Paid by</dt><dd>{expense.payers.map(p=>`${familyName(trip,p.familyId)}${expense.payers.length>1?` ${formatCurrency(p.amount,trip.currency)}`:''}`).join(', ')}</dd></div><div><dt>Category</dt><dd>{CATEGORIES.find(([c])=>c===expense.category)?.[1]}</dd></div><div className="wide"><dt>Split</dt><dd>{describeSplit(trip,expense).replace(/^./,c=>c.toUpperCase())}</dd></div></dl>
   {expense.notes&&<p className="event-notes expense-notes">{expense.notes}</p>}
   {expense.lines.length>1&&<div className="detail-block"><h3>Items</h3>{expense.lines.map(l=><div className="detail-row" key={l.id}><span>{l.label}<small>{l.splits.map(s=>splitWho(trip,s).replace(/^./,c=>c.toUpperCase())).join(', ')}</small></span><b>{formatCurrency(l.amount,trip.currency)}</b></div>)}</div>}
   {expense.status!=='void'&&<div className="detail-block"><h3>Who pays what</h3>{shares.map(s=>{const members=perPerson.filter(p=>p.familyId===s.id);return <div className="detail-row" key={s.id}><span>{familyName(trip,s.id)}{members.length>0&&<small>{members.map(m=>`${m.name} ${formatCurrency(m.amount,trip.currency)}`).join(' · ')}</small>}</span><b>{formatCurrency(s.amount,trip.currency)}</b></div>;})}</div>}
   {expense.version>1&&<RevisionHistory key={JSON.stringify([trip.id,expense.id,expense.version])} trip={trip} expenseId={expense.id}/>}
   {editable?<div className="sheet-actions">
    {expense.status!=='void'&&<Button onClick={startEdit}><Pencil size={16}/> Edit</Button>}
    {expense.status!=='void'?<Button kind="ghost" disabled={busy} onClick={()=>{if(window.confirm(`Void ${expense.title}? It leaves the balances but stays in the history, and you can restore it.`))void setStatus('void');}}>Void expense</Button>
     :<Button disabled={busy} onClick={()=>void setStatus('posted')}><RotateCcw size={16}/> Restore expense</Button>}
   </div>:<p className="helper">Only the person who added it or an organizer can change it.</p>}
  </div>:<form className="form-stack" onSubmit={submit}>
   <label>What was it?<input value={title} onChange={e=>setTitle(e.target.value)} required/></label>
   <div className="form-row"><label>Date<input type="date" value={date} onChange={e=>setDate(e.target.value)} required/></label><label>Category<select value={category} onChange={e=>setCategory(e.target.value as Expense['category'])}>{CATEGORIES.map(([c,l])=><option key={c} value={c}>{l}</option>)}</select></label></div>
   <label>Notes (optional)<textarea rows={2} maxLength={2000} value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Tip included, paid by card"/></label>
   {split&&<><label>Amount in {entryCurrency}{expense.total<0?' (refund)':''}<input inputMode="decimal" value={amount} readOnly={!open&&recorded} onChange={e=>setAmount(e.target.value)} required/></label>
    <AmountRead value={amount} currency={entryCurrency} read={expenseCents}/>
    {choices.length>1&&<label>Paid in<select value={entryCurrency} onChange={e=>chooseCurrency(e.target.value as Currency)}>{choices.map(c=><option key={c} value={c}>{c===currency?`${c} · the trip currency`:c}</option>)}</select></label>}
    {foreign&&<><label>One {entryCurrency} is worth, in {currency}<input inputMode="decimal" value={rateText} readOnly={!open&&recorded} onChange={e=>setRateText(e.target.value)} placeholder="0.92" required/></label>
     <p className="helper">{entry?<>Counts as <strong>{formatCurrency(convertCents(sign*(expenseCents(amount)??0),entry.rate),currency)}</strong> in the trip's balances, converted once at {entry.rate}. Contributions below are in {currency}.</>:<>Enter how many {currency} one {entryCurrency} is worth, for example 0.92.</>}</p>
     {!open&&recorded&&<p className="helper">This trip has no exchange rate set, so the {entryCurrency} amount stays as it was recorded. Everything else can be edited.</p>}</>}</>}
   {editPayers?<fieldset className="split-editor"><legend>Payer contributions</legend>
    {trip.families.map(f=><Fragment key={f.id}><label>{f.name} paid in {currency}<input inputMode="decimal" value={contributions[f.id]??''} onChange={e=>setContributions({...contributions,[f.id]:e.target.value})} placeholder={money(0)}/></label><AmountRead value={contributions[f.id]??''} currency={currency} read={expenseCents}/></Fragment>)}
   </fieldset>:<><label>Paid by<select value={payer} onChange={e=>setPayer(e.target.value)}>{trip.families.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
    {trip.families.length>1&&<Button kind="ghost" onClick={()=>{const seed=editedTotal();setContributions({...initialContributions(),[expense.payers[0].familyId]:'',[payer]:seed===null?'':money(Math.abs(seed))});setEditPayers(true);}}>Edit payer contributions</Button>}</>}
   {split&&<><label>For<select value={eventId} onChange={e=>setEventId(e.target.value)}><option value="">General expense</option>{trip.events.map(x=><option key={x.id} value={x.id} disabled={!x.participants.length}>{x.title} · {fmt(x.date)}</option>)}</select></label>
    {eventId?<Button kind="ghost" onClick={()=>setEditSplit(true)}>Use current plan participants</Button>:<>
     <SplitEditor trip={trip} people={trip.people} total={entry?convertCents(sign*(expenseCents(amount)??0),entry.rate):sign*(expenseCents(amount)??0)} value={splitState} onChange={setSplitState}/>
     <Button kind="ghost" onClick={()=>{setSplitState(initialSplit(trip,trip.people,null,'shares'));setEditSplit(true);}}>Use current trip shares</Button>
    </>}</>}
   {!split&&<p className="helper">{expense.receiptIds.length?(expense.entryCurrency&&!open?`Items from a scanned receipt keep their split. This trip has no exchange rate, so the ${expense.entryCurrency} receipt could not be confirmed again after voiding. To change the items, ask an organizer to set an exchange rate in trip settings first.`:'Items from a scanned receipt keep their split. To change them, void this expense and review the receipt again.'):'This expense has several items. To change their split, void it and add it again.'}</p>}
   {candidate&&'error' in candidate&&<p className="form-error" role="alert">{candidate.error}</p>}
   {candidate&&'changed' in candidate&&candidate.changed&&<ExpenseChangePreview trip={trip} before={expense} after={candidate}/>}
   <Button type="submit" disabled={busy||!candidate||'error' in candidate}>Save changes <ArrowRight size={17}/></Button>
   <Button kind="ghost" onClick={()=>setEditing(false)}>Cancel</Button>
  </form>}
 </Sheet>;
}

function RevisionHistory({trip,expenseId}:{trip:Trip;expenseId:string}){
 const [open,setOpen]=useState(false);
 const [rows,setRows]=useState<ExpenseRevision[]|null>(null);
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  if(!open)return;
  let live=true;
  api.revisions(trip.id,expenseId).then(result=>{
   if(live){if(Array.isArray(result))setRows(result);else setFailed(true);}
  }).catch(()=>{if(live)setFailed(true);});
  return()=>{live=false;};
 },[open,trip.id,expenseId]);
 return <section className="detail-block">
  <Button kind="ghost" onClick={()=>{setOpen(!open);setRows(null);setFailed(false);}}>{open?'Hide history':'View history'}</Button>
  {open&&(failed?<p role="alert">History unavailable. Check your connection and trip access.</p>:
   !rows?<p role="status">Loading history…</p>:!rows.length?<p>No earlier versions saved.</p>:
   rows.map(({expense:e,changedAt,changedBy})=><details key={e.version}>
    <summary>Version {e.version} · {e.status} · {formatCurrency(e.total,trip.currency)}{e.entryCurrency?` · paid in ${e.entryCurrency}`:''}</summary>
    <p>{e.title} · {fmt(e.date)} · {e.category}</p>
    {e.entryCurrency&&e.entryRate&&e.entryTotal!==undefined&&<p>Paid in {e.entryCurrency} · {formatCurrency(e.entryTotal,e.entryCurrency)} <small>at {e.entryRate}</small></p>}
    {e.notes&&<p>{e.notes}</p>}
    <p className="helper">Replaced by {changedBy} on {deviceDateTime(changedAt)}</p>
    {e.payers.map((p,i)=><div className="detail-row" key={i}><span>{familyName(trip,p.familyId)} paid</span><b>{formatCurrency(p.amount,trip.currency)}</b></div>)}
    {Array.from(new Set((e.allocations??[]).map(a=>a.familyId))).map(id=><div className="detail-row" key={id}><span>{familyName(trip,id)} share</span><b>{formatCurrency(shareOf(e,id),trip.currency)}</b></div>)}
   </details>))}
 </section>;
}

type PayerAmounts=Pick<Expense,'payers'>;
type AllocatedAmounts=Pick<Expense,'allocations'>;
const paidBy=(data:PayerAmounts,id:string)=>data.payers.filter(row=>row.familyId===id).reduce((n,row)=>n+row.amount,0);
const shareOf=(data:AllocatedAmounts,id:string)=>(data.allocations??[]).filter(row=>row.familyId===id).reduce((n,row)=>n+row.amount,0);
const personShare=(data:AllocatedAmounts,id:string)=>(data.allocations??[]).filter(row=>row.personId===id).reduce((n,row)=>n+row.amount,0);

function ExpenseChangePreview({trip,before,after}:{trip:Trip;before:Expense;after:Pick<Expense,'total'|'payers'|'allocations'>}){
 const format=(value:number)=>formatCurrency(value,trip.currency);
 const families=trip.families.map(f=>({family:f,paid:paidBy(before,f.id),newPaid:paidBy(after,f.id),share:shareOf(before,f.id),newShare:shareOf(after,f.id)}))
  .filter(row=>row.paid!==row.newPaid||row.share!==row.newShare);
 const people=trip.people.map(person=>({person,share:personShare(before,person.id),newShare:personShare(after,person.id)})).filter(row=>row.share!==row.newShare);
 return <section className="detail-block" aria-label="Preview changes" aria-live="polite">
  <h3>Preview changes</h3>
  {before.total!==after.total&&<p>Total {format(before.total)} → {format(after.total)}</p>}
  {families.map(({family,paid,newPaid,share,newShare})=><div className="detail-row" key={family.id}><span>{family.name}
   {paid!==newPaid&&<small>Paid {format(paid)} → {format(newPaid)}</small>}{share!==newShare&&<small>Share {format(share)} → {format(newShare)}</small>}</span></div>)}
  {people.map(({person,share,newShare})=><div className="detail-row" key={person.id}><span>{person.name}<small>Share {format(share)} → {format(newShare)}</small></span></div>)}
  {!families.length&&!people.length&&<p>No amounts change with this split.</p>}
 </section>;
}

export function RepaymentSheet({trip,payment,preset,save,remove,busy,onClose}:{trip:Trip;payment?:Payment;preset?:{from:string;to:string;amount:number};save:Save;remove:Remove;busy:boolean;onClose:()=>void}){
 const start=payment??preset;
 const [paymentId]=useState(()=>payment?.id??uid());
 const attempt=useRef<{body:string;mutationId:string}|null>(null);
 const saving=useRef(false);
 const [pending,setPending]=useState(false);
 const [from,setFrom]=useState(start?.from??''),[to,setTo]=useState(start?.to??''),[amount,setAmount]=useState(start?money(start.amount):''),[date,setDate]=useState(payment?.date??today()),[error,setError]=useState('');
 const submit=async(e:FormEvent)=>{
  e.preventDefault();
  if(saving.current||busy)return;
  const value=cents(amount);
  if(!from||!to||from===to){setError('Choose two different families.');return;}
  if(!Number.isSafeInteger(value)||value<=0){setError('Enter an amount above zero.');return;}
  const repayment={id:paymentId,from,to,amount:value,date,version:payment?.version??0};
  const body=JSON.stringify(repayment);
  if(attempt.current?.body!==body)attempt.current={body,mutationId:uid()};
  const options={quiet:false,mutationId:attempt.current.mutationId};
  saving.current=true;setPending(true);setError('');
  try{await save('payment',repayment,payment,options);onClose();}
  catch(error){
   saving.current=false;setPending(false);
   setError(errorText(error,'Could not save repayment. Try again.'));
  }
 };
 return <Sheet title={payment?'Edit repayment':'Record a repayment'} eyebrow="Settle up" onClose={()=>{if(!saving.current)onClose();}}>
  <form className="form-stack" onSubmit={submit}>
   <div className="form-row"><label>From<select value={from} onChange={e=>setFrom(e.target.value)} required><option value="">Choose family</option>{trip.families.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
    <label>To<select value={to} onChange={e=>setTo(e.target.value)} required><option value="">Choose family</option>{trip.families.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label></div>
   <div className="form-row"><label>Amount in {trip.currency??'EUR'}<input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} placeholder={money(2500)} required/></label><label>Date<input type="date" value={date} onChange={e=>setDate(e.target.value)} required/></label></div>
   <AmountRead value={amount} currency={trip.currency}/>
   {error&&<p className="form-error" role="alert">{error}</p>}
   <Button type="submit" disabled={busy||pending}>{pending?'Saving…':payment?'Save changes':'Record payment'} <ArrowRight size={17}/></Button>
   {payment&&<Button kind="delete" disabled={busy||pending} onClick={async()=>{if(!window.confirm('Delete this repayment? The balances go back to before it was paid.'))return;if(!await remove('payment',payment))return;onClose();}}>Delete repayment</Button>}
  </form>
 </Sheet>;
}

export function RepaymentList({trip,user,role,onOpen}:{trip:Trip;user:User|null|undefined;role:string;onOpen:(p:Payment)=>void}){
 if(!trip.payments.length)return <p className="helper">No repayments recorded yet.</p>;
 return <>{[...trip.payments].sort((a,b)=>b.date.localeCompare(a.date)).map(p=>{const editable=canChange(trip,user,role,p);const body=<><div><strong>{familyName(trip,p.from)} paid {familyName(trip,p.to)}</strong><small>{fmt(p.date)}</small></div><b className="row-amount">{formatCurrency(p.amount,trip.currency)}</b>{editable&&<Pencil size={16} aria-hidden="true"/>}</>;
  return editable?<button type="button" className="list-row row-button" key={p.id} onClick={()=>onOpen(p)} aria-label={`Edit repayment from ${familyName(trip,p.from)} to ${familyName(trip,p.to)}`}>{body}</button>:<div className="list-row" key={p.id}>{body}</div>;})}</>;
}
