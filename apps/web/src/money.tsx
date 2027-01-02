import {errorText,foreignClosed,payerHasCredit} from './i18n/errors.js';
import {t as common} from './i18n/common.js';
import {t as spend} from './i18n/expenses.js';
import {t} from './i18n/money.js';
import {api,type ExpenseRevision} from './api.js';
import {Fragment,useEffect,useRef,useState,type FormEvent} from 'react';
import {allocateExpense} from '../../../packages/domain/src/accounting.js';
import {payerCredit} from '../../../packages/domain/src/credits.js';
import {AmountRead,expenseCents} from './amount.js';
import {deviceDateTime,number} from './format.js';
import {formatCurrency} from './currency.js';
import {rateExample,rateField} from './paid-in.js';
import {SplitEditor,compileSplit,describeSplit,initialSplit,splitWho,type SplitState} from './split.js';
import {ArrowRight,Pencil,RotateCcw} from 'lucide-react';
import {convertCents,entryCurrencies,entryFields,entryOf,sameExpenseSplit,money as validCents,rate,tripRate,type Currency,type Expense,type ExpenseInput,type PaidCurrency,type Payment,type Trip,type User} from '../../../packages/domain/src/model.js';
import {ItemsSplit,draftFromExpense,lineId,resolveDraft,splitActions} from './receipt-split.js';
import {expenseFromDraft,reviewSummary} from './receipt-draft.js';
import {Question,beside,useQuestion,type Leads} from './twice.js';
import {WiseMark} from './wise.js';
import {useNewItem} from './new-item.js';
import {Button,Sheet,cents,fmt,list,money,today,uid,type Remove,type Save,type SaveOptions} from './common.js';

const CATEGORIES:Expense['category'][]=['food','activity','transport','stay','other'];
const familyName=(trip:Trip,id:string)=>trip.families.find(f=>f.id===id)?.name??common.removedFamily;
/** What currency an edit form is currently stating an amount in: null for the trip's own currency,
 *  'invalid' when a foreign currency is chosen but its rate cannot be used. Never guess a rate — a
 *  foreign amount read as trip currency would silently move the ledger total. */
export function readEntry(tripCurrency:Currency,entryCurrency:PaidCurrency,rateText:string):{currency:PaidCurrency;rate:number}|'invalid'|null{
 if(entryCurrency===tripCurrency)return null;
 const value=Number(rateText.replace(',','.'));
 return Number.isFinite(value)&&value>0&&rate.safeParse(value).success?{currency:entryCurrency,rate:value}:'invalid';
}
/** Whoever added it or an organizer. What is only queued on this device has no author yet: it is the user's own. */
export const canChange=(trip:Trip,user:Pick<User,'id'>|null|undefined,role:string,item:{authorId?:string})=>!trip.archived&&role!=='viewer'&&(role==='organizer'||(!!user&&(item.authorId??user.id)===user.id));

/** A single-line, single-split expense (not from a receipt) can be edited completely, split options included. Of anything richer the split can be changed, but not the amounts. */
function simpleSplit(e:Expense){const split=e.lines.length===1&&e.lines[0].splits.length===1?e.lines[0].splits[0]:null;return split&&!e.receiptIds.length?split:null;}

export function ExpenseSheet({trip,user,expense:latest,editable,save,busy,onClose,onCompare,onOpen}:{trip:Trip;user:Pick<User,'id'>|null|undefined;expense:Expense;editable:boolean;save:Save;busy:boolean;onClose:()=>void}&Leads){
 const [editing,setEditing]=useState(false),[opened,setOpened]=useState(latest);
 // An edit is checked against the expense as it was opened, not against a newer one this form never showed.
 const expense=editing?opened:latest;
 const split=simpleSplit(expense),singlePayer=expense.payers.length===1;
 const [failure,setFailure]=useState('');
 const [notes,setNotes]=useState(expense.notes??''),[title,setTitle]=useState(expense.title),[date,setDate]=useState(expense.date),[category,setCategory]=useState(expense.category);
 // What was handed over, if that was not the trip currency.
 const stated=entryOf(expense),recordedAmount=()=>money(Math.abs((stated??expense).total));
 const [amount,setAmount]=useState(recordedAmount),[payer,setPayer]=useState(expense.payers[0]?.familyId??'');
 const [eventId,setEventId]=useState(split?.eventId??''),[splitState,setSplitState]=useState<SplitState>(()=>initialSplit(trip,trip.people,split));
 const [originalSplit,setOriginalSplit]=useState(splitState);
 // The items of a receipt and the split behind them. Until something is chosen there, the recorded split stays as it is.
 const [several,setSeveral]=useState(()=>({...draftFromExpense(expense,trip),touched:false}));
 const [editSplit,setEditSplit]=useState(false),[editPayers,setEditPayers]=useState(!singlePayer);
 const sign=Math.sign(expense.total)||1,currency=trip.currency??'EUR';
 // An expense is edited in the currency it was paid in. The currency and rate are editable, so an
 // amount entered in the wrong currency can be re-stated later; the conversion still happens once,
 // on save, and the stored trip-currency total is always what the foreign amount converts to.
 const [entryCurrency,setEntryCurrency]=useState<PaidCurrency>(stated?.currency??currency);
 // Each currency keeps the rate typed for it. Before that, it is the recorded one or the trip's, never that of another currency.
 const [rates,setRates]=useState<Partial<Record<PaidCurrency,string>>>({});
 const rateText=rates[entryCurrency]??rateField(stated?.currency===entryCurrency?stated.rate:tripRate(trip,entryCurrency));
 const reading=readEntry(currency,entryCurrency,rateText);
 const foreign=reading!==null;
 const entry=reading==='invalid'?null:reading;
 // Without a trip rate for a currency the server takes no new reading in it, so an expense keeps the one
 // it has: its amount and rate are shown but not editable, and only the other currencies can be chosen.
 const takes=(c:PaidCurrency)=>c===currency||tripRate(trip,c)!==undefined;
 const open=takes(entryCurrency),choices=entryCurrencies(trip,stated?.currency,entryCurrency);
 const typedCents=expenseCents(amount);
 const recorded=!!entry&&entry.currency===stated?.currency&&entry.rate===stated.rate&&typedCents!==null&&sign*typedCents===stated.total;
 const chooseCurrency=(next:PaidCurrency)=>{
  setEntryCurrency(next);
  // Back to the currency it was recorded in, the trip's own included: what was typed meanwhile was in
  // the other currency, and nothing can convert it now.
  if((!open||!takes(next))&&next===(stated?.currency??currency)){setAmount(recordedAmount());setRates({...rates,[next]:undefined});}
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
  setAmount(recordedAmount());setPayer(expense.payers[0]?.familyId??'');setContributions(initialContributions());
  setEntryCurrency(stated?.currency??currency);setRates({});
  const original=initialSplit(trip,trip.people,split);
  setEventId(split?.eventId??'');setSplitState(original);setOriginalSplit(original);setEditSplit(false);setEditPayers(!singlePayer);setSeveral({...draftFromExpense(expense,trip),touched:false});
  setOpened(expense);setEditing(true);
 };
 // Use the same candidate for the inline preview and for the submitted command.
 const changes=()=>{
  if(foreign&&!open&&!recorded)return {error:foreignClosed(entryCurrency)};
  if(reading==='invalid')return {error:spend.enterRate(currency,entryCurrency)};
  const parsedAmount=expenseCents(amount);
  const typedTotal=split&&parsedAmount!==null?sign*parsedAmount:(stated??expense).total;
  const total=split&&parsedAmount!==null?(entry?convertCents(sign*parsedAmount,entry.rate):sign*parsedAmount):expense.total;
  const splitChanged=editSplit||eventId!==(split?.eventId??'')||(!eventId&&JSON.stringify(splitState)!==JSON.stringify(originalSplit));
  const recalculate=!!split&&(splitChanged||total!==expense.total);
  if(split&&(parsedAmount===null||parsedAmount<0||(recalculate&&!parsedAmount)||!validCents.safeParse(total).success))return {error:t.enterAmount};
  let payersChanged=false;
  let payers=expense.payers;
  if(editPayers){
   const entered:Expense['payers']=[];
   for(const family of trip.families){
    const field=contributions[family.id]?.trim();
    const value=field?expenseCents(field):0;
    if(value===null||!validCents.safeParse(value).success)return {error:t.enterContributions};
    const paid=sign*value;
    if(paid)entered.push({familyId:family.id,amount:paid});
    if(paid!==paidBy(expense,family.id))payersChanged=true;
   }
   if(payersChanged)payers=entered;
  }else if(payer!==expense.payers[0].familyId||total!==expense.total){
   payersChanged=true;
   payers=[{familyId:payer,amount:total}];
  }
  const credited=payersChanged&&payerCredit(expense,payers);
  if(credited)return {error:payerHasCredit(familyName(trip,credited))};
  if((payersChanged||total!==expense.total)&&(!payers.length||payers.reduce((n,row)=>n+row.amount,0)!==total))return {error:t.contributionsMustBe(formatCurrency(Math.abs(total),currency))};
  if(!split&&several.touched){
   const resolved=resolveDraft(several.draft,several.splits,trip),missing=reviewSummary(resolved,trip).problems[0];
   if(missing)return {error:missing};
   try{
    const {lines,split:entered}=expenseFromDraft(resolved,trip,'',lineId),made={...expense,lines};
    if(!sameExpenseSplit(expense,made))return {total,entryTotal:typedTotal,payers,lines,split:entered,allocations:allocateExpense({total,payers,splits:lines.flatMap(l=>l.splits)},trip.people),changed:true};
   }catch(error){return {error:errorText(error,t.couldNotRecalculate)};}
  }
  if(!recalculate)return {total,entryTotal:typedTotal,payers,lines:expense.lines,split:expense.split,allocations:expense.allocations,changed:payersChanged};
  const event=trip.events.find(item=>item.id===eventId);
  if(eventId&&!event?.participants.length)return {error:t.choosePlan};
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
  }catch(error){return {error:errorText(error,t.couldNotRecalculate)};}
 };
 const candidate=editing?changes():null;
 const moved=(expense.allocations??[]).some(a=>a.personId&&trip.people.some(p=>p.id===a.personId&&p.familyId!==a.familyId));
 // Who in each family owes what (family-level amounts, e.g. "by family", have no person).
 const perPerson=trip.people.map(p=>({name:p.name,familyId:p.familyId,amount:(expense.allocations??[]).filter(a=>a.personId===p.id).reduce((n,a)=>n+a.amount,0)})).filter(p=>p.amount);
 const shares=trip.families.map(f=>({id:f.id,amount:shareOf(expense,f.id)})).filter(s=>s.amount);
 /** The expense as edited, or nothing while the form says what is wrong. */
 const read=():ExpenseInput|undefined=>{
  if(!editable||!candidate||'error' in candidate)return;
  const {allocations:_a,authorId:_b,entryCurrency:_c,entryRate:_d,entryTotal:_e,paid,...value}=expense,fields=entryFields(entry?{...entry,total:candidate.entryTotal}:undefined);
  return {...value,title:title.trim()||expense.title,date,category,notes:notes.trim(),
   total:candidate.total,payers:candidate.payers,lines:candidate.lines,split:'split' in candidate?candidate.split:undefined,
   // Left out, the server would take the recorded one as still true. Null says it no longer is.
   ...(paid?{paid:null}:{}),...fields};
 };
 const question=useQuestion(trip,user,editing?[amount,entryCurrency,rateText,date,category,eventId,editPayers?contributions:payer]:[expense.version]);
 const submit=(e:FormEvent)=>{e.preventDefault();const value=read();if(value&&!question.ask(value,expense))void persist(value);};
 const persist=async(value:unknown,{then,...options}:Pick<SaveOptions,'notDuplicateOf'>&{then?:()=>void}={})=>{
  if(!editable)return;
  setFailure('');
  try{const saved=await save('expense',value,expense,{requireSuccess:true,...options});onClose();if(saved)then?.();}
  catch(error){setFailure(errorText(error,t.couldNotSave));}
 };
 const withStatus=(status:Expense['status'])=>{const {allocations:_a,authorId:_b,...value}=expense;return {...value,status};};
 const restore=()=>{const value=withStatus('posted');if(!question.ask(value))void persist(value);};
 /** The question, in the edit form and when a voided expense is restored. */
 const asking=(value:()=>ExpenseInput|undefined,kind:'expense'|'restore')=>{
  const answer=(how:Parameters<typeof persist>[1])=>{const now=value();if(now)void persist(now,how);};
  return <Question trip={trip} question={question} kind={kind} busy={busy} onTwo={shown=>answer({notDuplicateOf:beside(shown)})} onOne={first=>answer({then:()=>onCompare([first.id,expense.id])})} onShow={first=>{onClose();onOpen(first.id);}}/>;
 };
 return <Sheet title={expense.title} eyebrow={expense.status==='void'?t.voidedExpense:t.expense} screen="expense" onClose={onClose}>
  {failure&&<p role="alert">{failure}</p>}
  {expense.status==='posted'&&!expense.allocations?.length&&<p role="alert">{t.missingShares}</p>}
  {!editing||!editable?<div className="detail">
   <dl className="facts"><div><dt>{t.amount}</dt><dd>{formatCurrency(expense.total,trip.currency)}</dd></div>{stated&&<div><dt>{t.paidIn(stated.currency)}</dt><dd>{formatCurrency(stated.total,stated.currency)} <small>{t.atRate(number(stated.rate))}</small></dd></div>}<div><dt>{common.date}</dt><dd>{fmt(expense.date)}</dd></div><div><dt>{spend.paidBy}</dt><dd>{list(expense.payers.map(p=>`${familyName(trip,p.familyId)}${expense.payers.length>1?` ${formatCurrency(p.amount,trip.currency)}`:''}`))}</dd></div><div><dt>{spend.category}</dt><dd>{spend.categories[expense.category]}</dd></div><div className="wide"><dt>{t.split}</dt><dd>{describeSplit(trip,expense,true)}</dd></div></dl>
   {expense.notes&&<p className="event-notes expense-notes">{expense.notes}</p>}
   <WiseMark tripId={trip.id} expenseId={expense.id}/>
   {expense.lines.length>1&&<div className="detail-block"><h3>{t.items}</h3>{expense.lines.map(l=><div className="detail-row" key={l.id}><span>{l.label}<small>{(l.whole&&expense.split?[expense.split]:l.splits).map(s=>splitWho(trip,s,true)).join(', ')}</small></span><b>{formatCurrency(l.amount,trip.currency)}</b></div>)}</div>}
   {expense.status!=='void'&&<div className="detail-block"><h3>{t.whoPays}</h3>{shares.map(s=>{const members=perPerson.filter(p=>p.familyId===s.id);return <div className="detail-row" key={s.id}><span>{familyName(trip,s.id)}{members.length>0&&<small>{members.map(m=>`${m.name} ${formatCurrency(m.amount,trip.currency)}`).join(' · ')}</small>}</span><b>{formatCurrency(s.amount,trip.currency)}</b></div>;})}</div>}
   {expense.version>1&&<RevisionHistory key={JSON.stringify([trip.id,expense.id,expense.version])} trip={trip} expenseId={expense.id}/>}
   {expense.status==='void'&&asking(()=>withStatus('posted'),'restore')}
   {editable?<div className="sheet-actions">
    {expense.status!=='void'&&<Button onClick={startEdit}><Pencil size={16}/> {common.edit}</Button>}
    {expense.status!=='void'?<Button kind="ghost" disabled={busy} onClick={()=>{if(window.confirm(t.confirmVoid(expense.title)))void persist(withStatus('void'));}}>{t.void}</Button>
     :!question.matches.length&&<Button disabled={busy} onClick={restore}><RotateCcw size={16}/> {t.restore}</Button>}
   </div>:<p className="helper">{t.onlyAuthor}</p>}
  </div>:<form className="form-stack" onSubmit={submit}>
   <label>{spend.whatWasIt}<input value={title} onChange={e=>setTitle(e.target.value)} required/></label>
   <div className="form-row"><label>{common.date}<input type="date" value={date} onChange={e=>setDate(e.target.value)} required/></label><label>{spend.category}<select value={category} onChange={e=>setCategory(e.target.value as Expense['category'])}>{CATEGORIES.map(c=><option key={c} value={c}>{spend.categories[c]}</option>)}</select></label></div>
   <label>{common.notesOptional}<textarea rows={2} maxLength={2000} value={notes} onChange={e=>setNotes(e.target.value)} placeholder={spend.notesExample}/></label>
   {split&&<><label>{expense.total<0?t.refundIn(entryCurrency):spend.amountIn(entryCurrency)}<input inputMode="decimal" value={amount} readOnly={!open&&recorded} onChange={e=>setAmount(e.target.value)} required/></label>
    <AmountRead value={amount} currency={entryCurrency} read={expenseCents}/>
    {choices.length>1&&<label>{spend.paidIn}<select value={entryCurrency} onChange={e=>chooseCurrency(e.target.value as PaidCurrency)}>{choices.map(c=><option key={c} value={c}>{c===currency?spend.tripCurrency(c):c}</option>)}</select></label>}
    {foreign&&<><label>{spend.oneIsWorth(entryCurrency,currency)}<input inputMode="decimal" value={rateText} readOnly={!open&&recorded} onChange={e=>setRates({...rates,[entryCurrency]:e.target.value})} placeholder={rateExample(trip,entryCurrency)} required/></label>
     <p className="helper">{entry?t.countsAs(formatCurrency(convertCents(sign*(expenseCents(amount)??0),entry.rate),currency),number(entry.rate),currency):spend.enterRateExample(currency,entryCurrency,rateExample(trip,entryCurrency))}</p>
     {!open&&recorded&&<p className="helper">{t.noRate(entryCurrency)}</p>}</>}</>}
   {editPayers?<fieldset className="split-editor"><legend>{t.contributions}</legend>
    {trip.families.map(f=><Fragment key={f.id}><label>{spend.familyPaidIn(f.name,currency)}<input inputMode="decimal" value={contributions[f.id]??''} onChange={e=>setContributions({...contributions,[f.id]:e.target.value})} placeholder={money(0)}/></label><AmountRead value={contributions[f.id]??''} currency={currency} read={expenseCents}/></Fragment>)}
   </fieldset>:<><label>{spend.paidBy}<select value={payer} onChange={e=>setPayer(e.target.value)}>{trip.families.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
    {trip.families.length>1&&<Button kind="ghost" onClick={()=>{const seed=editedTotal();setContributions({...initialContributions(),[expense.payers[0].familyId]:'',[payer]:seed===null?'':money(Math.abs(seed))});setEditPayers(true);}}>{t.editContributions}</Button>}</>}
   {split&&<><label>{spend.for}<select value={eventId} onChange={e=>setEventId(e.target.value)}><option value="">{spend.generalExpense}</option>{trip.events.map(x=><option key={x.id} value={x.id} disabled={!x.participants.length}>{x.title} · {fmt(x.date)}</option>)}</select></label>
    {eventId?<Button kind="ghost" onClick={()=>setEditSplit(true)}>{t.useParticipants}</Button>:<>
     <SplitEditor trip={trip} people={trip.people} total={entry?convertCents(sign*(expenseCents(amount)??0),entry.rate):sign*(expenseCents(amount)??0)} value={splitState} onChange={setSplitState}/>
     <Button kind="ghost" onClick={()=>{setSplitState(initialSplit(trip,trip.people,null,'shares'));setEditSplit(true);}}>{t.useShares}</Button>
    </>}</>}
   {!split&&(()=>{const resolved=resolveDraft(several.draft,several.splits,trip);
    return <ItemsSplit trip={trip} draft={resolved} splits={several.splits} summary={reviewSummary(resolved,trip)} actions={splitActions(trip,several.draft,several.splits,next=>setSeveral({...next,touched:true}))}/>;})()}
   {!split&&<p className="helper">{expense.receiptIds.length?(stated&&!takes(stated.currency)?t.receiptNoRate(stated.currency):t.receiptItems):t.severalItems}</p>}
   {candidate&&'error' in candidate&&<p className="form-error" role="alert">{candidate.error}</p>}
   {candidate&&'changed' in candidate&&candidate.changed&&candidate.allocations!==expense.allocations&&moved&&<p className="helper">{t.familiesToday}</p>}
   {candidate&&'changed' in candidate&&candidate.changed&&<ExpenseChangePreview trip={trip} before={expense} after={candidate}/>}
   {question.matches.length?asking(read,'expense'):<Button type="submit" disabled={busy||!candidate||'error' in candidate}>{common.saveChanges} <ArrowRight size={17}/></Button>}
   <Button kind="ghost" onClick={()=>setEditing(false)}>{common.cancel}</Button>
  </form>}
 </Sheet>;
}

/** What the server calls someone who left the trip. */
const FORMER='Former member';// i18n-ignore: compared with the server's text, shown as t.formerMember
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
  <Button kind="ghost" onClick={()=>{setOpen(!open);setRows(null);setFailed(false);}}>{open?t.hideHistory:t.viewHistory}</Button>
  {open&&(failed?<p role="alert">{t.historyUnavailable}</p>:
   !rows?<p role="status">{t.loadingHistory}</p>:!rows.length?<p>{t.noHistory}</p>:
   rows.map(({expense:e,changedAt,changedBy})=>{const paid=entryOf(e);return <details key={e.version}>
    <summary>{t.version(e.version)} · {t.status[e.status]} · {formatCurrency(e.total,trip.currency)}{paid?` · ${t.wasPaidIn(paid.currency)}`:''}</summary>
    <p>{e.title} · {fmt(e.date)} · {t.categories[e.category]}</p>
    {paid&&<p>{t.paidIn(paid.currency)} · {formatCurrency(paid.total,paid.currency)} <small>{t.atRate(number(paid.rate))}</small></p>}
    {e.notes&&<p>{e.notes}</p>}
    <p className="helper">{t.replaced(changedBy===FORMER?t.formerMember:changedBy,deviceDateTime(changedAt))}</p>
    {e.payers.map((p,i)=><div className="detail-row" key={i}><span>{t.paid(familyName(trip,p.familyId))}</span><b>{formatCurrency(p.amount,trip.currency)}</b></div>)}
    {Array.from(new Set((e.allocations??[]).map(a=>a.familyId))).map(id=><div className="detail-row" key={id}><span>{t.share(familyName(trip,id))}</span><b>{formatCurrency(shareOf(e,id),trip.currency)}</b></div>)}
   </details>;}))}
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
 return <section className="detail-block" aria-label={t.preview} aria-live="polite">
  <h3>{t.preview}</h3>
  {before.total!==after.total&&<p>{t.totalChange(format(before.total),format(after.total))}</p>}
  {families.map(({family,paid,newPaid,share,newShare})=><div className="detail-row" key={family.id}><span>{family.name}
   {paid!==newPaid&&<small>{t.paidChange(format(paid),format(newPaid))}</small>}{share!==newShare&&<small>{t.shareChange(format(share),format(newShare))}</small>}</span></div>)}
  {people.map(({person,share,newShare})=><div className="detail-row" key={person.id}><span>{person.name}<small>{t.shareChange(format(share),format(newShare))}</small></span></div>)}
  {!families.length&&!people.length&&<p>{t.noChange}</p>}
 </section>;
}

export function RepaymentSheet({trip,payment,preset,save,remove,busy,onClose}:{trip:Trip;payment?:Payment;preset?:{from:string;to:string;amount:number};save:Save;remove:Remove;busy:boolean;onClose:()=>void}){
 const start=payment??preset;
 const added=useNewItem('payment');
 const attempt=useRef<{body:string;mutationId:string}|null>(null);
 const saving=useRef(false);
 const [pending,setPending]=useState(false);
 const [from,setFrom]=useState(start?.from??''),[to,setTo]=useState(start?.to??''),[amount,setAmount]=useState(start?money(start.amount):''),[date,setDate]=useState(payment?.date??today()),[error,setError]=useState('');
 const submit=async(e:FormEvent)=>{
  e.preventDefault();
  if(saving.current||busy)return;
  const value=cents(amount);
  if(!from||!to||from===to){setError(t.differentFamilies);return;}
  if(!Number.isSafeInteger(value)||value<=0){setError(t.aboveZero);return;}
  const repayment={from,to,amount:value,date};
  const body=JSON.stringify(repayment);
  if(attempt.current?.body!==body)attempt.current={body,mutationId:uid()};
  const {mutationId}=attempt.current;
  saving.current=true;setPending(true);setError('');
  try{await (payment?save('payment',{...repayment,id:payment.id,version:payment.version},payment,{mutationId}):added.save(save,repayment));onClose();}
  catch(error){
   saving.current=false;setPending(false);
   setError(errorText(error,t.couldNotSaveRepayment));
  }
 };
 return <Sheet title={payment?t.editRepayment:t.recordRepayment} eyebrow={t.settleUp} screen="repayment" onClose={()=>{if(!saving.current)onClose();}}>
  <form className="form-stack" onSubmit={submit}>
   <div className="form-row"><label>{t.from}<select value={from} onChange={e=>setFrom(e.target.value)} required><option value="">{spend.chooseFamily}</option>{trip.families.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
    <label>{t.to}<select value={to} onChange={e=>setTo(e.target.value)} required><option value="">{spend.chooseFamily}</option>{trip.families.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label></div>
   <div className="form-row"><label>{spend.amountIn(trip.currency??'EUR')}<input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} placeholder={money(2500)} required/></label><label>{common.date}<input type="date" value={date} onChange={e=>setDate(e.target.value)} required/></label></div>
   <AmountRead value={amount} currency={trip.currency}/>
   {error&&<p className="form-error" role="alert">{error}</p>}
   <Button type="submit" disabled={busy||pending}>{pending?common.saving:payment?common.saveChanges:t.record} <ArrowRight size={17}/></Button>
   {payment&&<Button kind="delete" disabled={busy||pending} onClick={async()=>{if(!window.confirm(t.confirmDelete))return;if(!await remove('payment',payment))return;onClose();}}>{t.deleteRepayment}</Button>}
  </form>
 </Sheet>;
}

export function RepaymentList({trip,user,role,onOpen}:{trip:Trip;user:User|null|undefined;role:string;onOpen:(p:Payment)=>void}){
 if(!trip.payments.length)return <p className="helper">{t.noRepayments}</p>;
 return <>{[...trip.payments].sort((a,b)=>b.date.localeCompare(a.date)).map(p=>{const editable=canChange(trip,user,role,p);const body=<><div><strong>{t.repaid(familyName(trip,p.from),familyName(trip,p.to))}</strong><small>{fmt(p.date)}</small></div><b className="row-amount">{formatCurrency(p.amount,trip.currency)}</b>{editable&&<Pencil size={16} aria-hidden="true"/>}</>;
  return editable?<button type="button" className="list-row row-button" key={p.id} onClick={()=>onOpen(p)} aria-label={t.editRepaymentOf(familyName(trip,p.from),familyName(trip,p.to))}>{body}</button>:<div className="list-row" key={p.id}>{body}</div>;})}</>;
}
