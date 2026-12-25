import {foreignClosed} from './i18n/errors.js';
import {useEffect,useMemo,useRef,useState} from 'react';
import {CalendarDays,Check,Plus,SlidersHorizontal,Trash2,User,Users,X} from 'lucide-react';
import type {Expense,Receipt,Trip,User as Account} from '../../../packages/domain/src/model.js';
import {currencyName,formatCurrency} from './currency.js';
import {convertCents,entryCurrencies,receiptReading,tripRate,PAID_CURRENCIES,type PaidCurrency} from '../../../packages/domain/src/model.js';
import {Question,beside,useQuestion,type Leads} from './twice.js';
import {useExpenseSave} from './use-expense-save.js';
import {AmountRead,FeedbackButton,fmt,money,number,useBackToClose,useScreen,type Save} from './common.js';
import {CUSTOM,creditLine,targetName,currencyChoices,draftFromReceipt,expenseFromDraft,familyTarget,parseCents,personTarget,printedSign,rateText,readingOf,restoreReview,reviewSummary,storedReview,withCurrency,type CustomSplit,type ReceiptDraft} from './receipt-draft.js';
import {ReceiptCredits} from './receipt-credits.js';
import {receiptDraftStorage} from './offline.js';
import {SplitEditor,compileSplit,initialSplit,type SplitState} from './split.js';
import {getLanguage} from './language.js';
import {t as common} from './i18n/common.js';
import {t as spend} from './i18n/expenses.js';
import {t} from './i18n/receipts.js';
const shortDate=fmt;
type ReviewProps={trip:Trip;user:Pick<Account,'id'>|null|undefined;receipt:Receipt;today:string;busy:boolean;onClose:()=>void;save:Save;onDismiss:()=>void}&Leads;
export function ReceiptReview(props:ReviewProps){
 const {trip,receipt}=props;
 return <ReceiptEditor key={`${trip.id}:${receipt.id}:${receipt.version}`} {...props}/>;
}
function ReceiptEditor({trip,user,receipt,today,busy,onClose,save,onDismiss,onCompare,onOpen}:ReviewProps){
 useBackToClose(onClose);useScreen('receipt');
 const {id,stored,submit,saving,failure}=useExpenseSave(save,onClose,trip.expenses);
 const [draft,setDraft]=useState<ReceiptDraft>(()=>draftFromReceipt(receipt,trip,today,()=>crypto.randomUUID()));
 const [bulk,setBulk]=useState('');
 // Items with "Custom split…" use the same split editor as a new expense; its result goes into the draft here.
 const [splits,setSplits]=useState<Record<string,SplitState>>({});
 const [storage]=useState(()=>receiptDraftStorage(trip.id,receipt.id,receipt.version));
 const [loading,setLoading]=useState(true),[storageError,setStorageError]=useState(false);
 const baseline=useRef({draft,splits});
 useEffect(()=>{
  let active=true;
  void storage.load().then(saved=>{
   if(!active||!saved)return;
   const restored={draft:restoreReview(saved,baseline.current.draft,receipt),splits:saved.splits};
   baseline.current=restored;setDraft(restored.draft);setSplits(restored.splits);
  }).catch(()=>{if(active)setStorageError(true);}).finally(()=>{if(active)setLoading(false);});
  return ()=>{active=false;};
 },[storage]);
 useEffect(()=>{
  if(!loading&&(draft!==baseline.current.draft||splits!==baseline.current.splits)){
   void storage.save(storedReview(draft,splits,receipt,trip)).catch(()=>setStorageError(true));
  }
 },[draft,splits,loading,storage]);
 const addItem=(label='',amount='')=>setDraft(current=>({...current,items:[...current.items,{key:crypto.randomUUID(),label,amount,target:''}]}));
 // What is missing is said in words, so both follow the language too.
 const language=getLanguage();
 const resolved=useMemo<ReceiptDraft>(()=>({...draft,items:draft.items.map(item=>{
  if(item.target!==CUSTOM)return item;
  const state=splits[item.key];if(!state)return {...item,custom:{error:t.finishSplit}};
  const compiled=compileSplit(state,trip.people,parseCents(item.amount)??0,trip,draft.currency);
  if('error' in compiled)return {...item,custom:compiled};
  const who=new Set([...compiled.weights.filter(w=>w.weight>0).map(w=>w.id),...compiled.personFixed.map(f=>f.personId),...trip.people.filter(p=>compiled.fixed.some(f=>f.familyId===p.familyId)).map(p=>p.id)]);
  return {...item,custom:{...compiled,people:who.size} as CustomSplit};
 })}),[draft,splits,trip,language]);
 const summary=useMemo(()=>reviewSummary(resolved,trip),[resolved,trip,language]);
 const tripCurrency=trip.currency??'EUR';
 // A receipt printed in another currency still shows as what it is: reading its amounts as the trip's
 // own money would be wrong. It waits here until the trip has a rate, or its currency is corrected.
 const closed=summary.foreign&&!!draft.currency&&tripRate(trip,draft.currency)===undefined;
 // What the scan read stays on screen, also after someone has said otherwise.
 const reading=receiptReading(receipt),read=readingOf(receipt,trip).currency,printed=printedSign(reading?.printed);
 const currencyField=useRef<HTMLSelectElement>(null),[answered,setAnswered]=useState(false);
 useEffect(()=>{if(answered)currencyField.current?.focus();},[answered]);
 const answer=(currency:PaidCurrency)=>{setDraft(d=>withCurrency(d,currency));setAnswered(true);};
 const choices=currencyChoices(printed,trip,read);
 const problems=closed&&draft.currency?[foreignClosed(draft.currency),...summary.problems.filter((_,i)=>i!==summary.missingRate)]:summary.problems;
 const events=[...trip.events].sort((a,b)=>a.date.localeCompare(b.date));
 const setItem=(key:string,patch:Partial<ReceiptDraft['items'][number]>)=>setDraft(d=>({...d,items:d.items.map(i=>i.key===key?{...i,...patch}:i)}));
 // "Only <payer>": the family that paid keeps it (their own snacks, the toilet paper for their flat).
 const payerName=trip.families.find(f=>f.id===draft.payer)?.name,payerTarget=payerName?familyTarget(draft.payer):'';
 const [moreOpen,setMoreOpen]=useState<string[]>([]);
 const changeDate=(date:string)=>setDraft(d=>({...d,date,items:d.items.map(item=>item.suggested
  ?{...item,target:'',suggested:false,needsTarget:trip.people.length>1}:item)}));
 /** Where the keyboard goes on after a button that is gone once it was pressed: a credit's question, or the total. */
 const fields=useRef<HTMLDivElement>(null),[next,setNext]=useState<{key:string}|null>(null);
 useEffect(()=>{if(next)fields.current?.querySelector<HTMLElement>(next.key?`[data-credit="${next.key}"] :is(button,input)`:'[data-total]')?.focus();},[next]);
 const addCredit=(cents:number)=>{const key=crypto.randomUUID();setDraft(d=>({...d,items:[...d.items,creditLine(key,t.discountOrCredit,money(cents))]}));setNext({key});};
 const removeItem=(key:string)=>setDraft(d=>({...d,items:d.items.filter(x=>x.key!==key)}));
 const setTarget=(key:string,target:string)=>{if(target===CUSTOM&&!splits[key])setSplits(s=>({...s,[key]:initialSplit(trip,trip.people)}));setItem(key,{target,suggested:false,needsTarget:false});};
 const question=useQuestion(trip,user,[draft.date,draft.payer,draft.category,draft.currency,draft.total,draft.rate,draft.items.map(item=>[item.amount,item.target])]);
 const expense=()=>({...expenseFromDraft(resolved,trip,receipt.id,()=>crypto.randomUUID()),id});
 const confirm=()=>{const value=expense();if(stored||!question.ask(value))void submit(value);};
 // Everyone, a meal or activity (its people), or one family only, e.g. the croissants only the Cedars had.
 const families=trip.families.filter(f=>trip.people.some(p=>p.familyId===f.id));
 const targets=(some:Trip['families'])=><>{some.length>0&&families.length>1&&<optgroup label={t.oneFamily}>{some.map(f=><option key={f.id} value={familyTarget(f.id)}>{t.only(f.name)}</option>)}</optgroup>}{trip.people.length>1&&<optgroup label={t.onePerson}>{trip.people.map(p=><option key={p.id} value={personTarget(p.id)}>{t.only(p.name)}</option>)}</optgroup>}{events.length>0&&<optgroup label={t.mealOrActivity}>{events.map(e=><option key={e.id} value={e.id} disabled={!e.participants.length}>{e.participants.length?`${e.title} · ${shortDate(e.date)}`:t.nobodyJoining(`${e.title} · ${shortDate(e.date)}`)}</option>)}</optgroup>}</>;
 const targetChoices=<><option value="">{t.general}</option>{targets(families)}</>;
 // Per item there is one more choice: the full split editor.
 const customOption=<optgroup label={t.somethingElse}><option value={CUSTOM}>{t.customChoice}</option></optgroup>,targetOptions=<>{targetChoices}{customOption}</>;
 const splitOf=(item:ReceiptDraft['items'][number],legend:string)=>item.target===CUSTOM&&splits[item.key]&&<div className="receipt-item-split"><SplitEditor trip={trip} people={trip.people} total={parseCents(item.amount)??0} currency={draft.currency} value={splits[item.key]} onChange={next=>setSplits(s=>({...s,[item.key]:next}))} legend={legend}/></div>;
 return <div className="modal-backdrop"><div className="modal receipt-modal" role="dialog" aria-modal="true" aria-labelledby="receipt-review-title">
  <div className="modal-head"><div><span className="eyebrow">{t.eyebrow}</span><h2 id="receipt-review-title">{t.title(receipt.merchant)}</h2></div><div className="modal-actions"><button className="icon-button" onClick={onClose} aria-label={common.close}><X/></button><FeedbackButton/></div></div>
  {loading?<p role="status">{t.loading}</p>:<div className="receipt-layout">
   <div className="receipt-photos">{Array.from({length:receipt.pages??1},(_,i)=>{const url=`/api/v1/trips/${trip.id}/receipts/${receipt.id}/image${i?`?page=${i+1}`:''}`;return <a key={i} className="receipt-photo" href={url} target="_blank" rel="noreferrer"><img src={url} alt={t.photoAlt(i+1,receipt.pages??1)}/><small>{t.openPhoto(i+1,receipt.pages??1)}</small></a>;})}</div>
   <div className="receipt-fields" ref={fields}>
    {!draft.currency&&<fieldset className="currency-question"><legend>{read?t.typedBefore:printed?t.whichCurrency(printed):t.noCurrency}</legend>
     <div className="currency-choices">{choices.likely.map(c=><button key={c} type="button" className="btn btn-secondary" onClick={()=>answer(c)}><b>{c}</b> {currencyName(c)}</button>)}</div>
     <label>{t.otherCurrency}<select value="" onChange={e=>answer(e.target.value as PaidCurrency)}><option value="" disabled>{t.choose}</option>{choices.others.map(c=><option key={c} value={c}>{c} · {currencyName(c)}</option>)}</select></label>
     <p className="helper">{t.unknownCurrency(tripCurrency)}</p>
    </fieldset>}
    <div className="form-row"><label>{common.name}<input value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></label><label>{common.date}<input type="date" value={draft.date} required onChange={e=>changeDate(e.target.value)}/></label></div>
    <div className="form-row"><label>{spend.paidBy}<select value={draft.payer} onChange={e=>setDraft({...draft,payer:e.target.value})}><option value="">{spend.chooseFamily}</option>{trip.families.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label><label>{spend.category}<select value={draft.category} onChange={e=>setDraft({...draft,category:e.target.value as Expense['category']})}>{(['food','activity','transport','stay','other'] as const).map(c=><option key={c} value={c}>{spend.categories[c]}</option>)}</select></label>{draft.currency&&<label>{t.printedIn}<select ref={currencyField} value={draft.currency} onChange={e=>setDraft(d=>withCurrency(d,e.target.value as PaidCurrency))}>{(read?entryCurrencies(trip,read,draft.currency):PAID_CURRENCIES).map(c=><option key={c} value={c}>{c}</option>)}</select></label>}<label>{t.total(draft.currency)}<input data-total aria-describedby="receipt-charged" inputMode="decimal" value={draft.total} onChange={e=>setDraft({...draft,total:e.target.value})}/></label></div>
    <AmountRead value={draft.total} currency={draft.currency} read={parseCents}/>
    <p className="helper" id="receipt-charged">{t.charged}</p>
    {draft.currency&&(reading||draft.currency!==read)&&<p className="helper currency-read">{printed&&`${t.shows(printed)} `}{read?t.readAs(read,currencyName(read)):t.notRead}{draft.currency!==read&&` ${t.youChose(draft.currency)}`}</p>}
    {/* Another family's credit, a person, a plan or a split: everyone and the payer have their own buttons. */}
    <ReceiptCredits draft={resolved} trip={trip} summary={summary} options={item=><>{targets(families.filter(f=>f.id!==draft.payer||item.target===familyTarget(f.id)))}{customOption}</>} split={item=>splitOf(item,t.howSplit(item.label.trim()||t.discountOrCredit,0))}
     onChange={setItem} onTarget={setTarget} onRemove={key=>{removeItem(key);setNext({key:''});}} onTotal={cents=>{setDraft(d=>({...d,total:money(cents)}));setNext({key:''});}}/>
    <div className="receipt-bulk"><label>{t.assignEvery}<select value={bulk} onChange={e=>setBulk(e.target.value)}>{targetChoices}</select></label><button className="btn btn-secondary" type="button" onClick={()=>setDraft(d=>({...d,items:d.items.map(i=>i.credit?i:{...i,target:bulk,suggested:false,needsTarget:false})}))}>{t.applyAll}</button></div>
    <div className="receipt-items" role="group" aria-label={t.items}>
     <div className="receipt-tally" role="group" aria-label={t.runningTotals}>{summary.groups.map(g=><span key={g.target||'general'}><b>{formatCurrency(g.amount,draft.currency)}</b> {g.target?g.name:t.everyone}</span>)}</div>
     {draft.items.filter(i=>!i.credit).map((item,i)=>{const other=item.target!==''&&item.target!==payerTarget;const more=item.needsTarget||other||moreOpen.includes(item.key);return <div className={`receipt-item ${summary.invalid.includes(item.key)?'invalid':''}`} key={item.key}>
      <input aria-label={t.item(i+1)} value={item.label} onChange={e=>setItem(item.key,{label:e.target.value})}/>
      <input aria-label={t.itemAmount(i+1,draft.currency)} inputMode="decimal" value={item.amount} onChange={e=>setItem(item.key,{amount:e.target.value})}/>
      {/* The two everyday answers are one tap; everything else is behind More. */}
      <div className="receipt-target" role="group" aria-label={t.whoShares(i+1)}>
       <button type="button" aria-pressed={!item.needsTarget&&item.target===''} onClick={()=>{setTarget(item.key,'');setMoreOpen(m=>m.filter(k=>k!==item.key));}}>{t.everyone}</button>
       {payerName&&<button type="button" aria-pressed={item.target===payerTarget} onClick={()=>{setTarget(item.key,payerTarget);setMoreOpen(m=>m.filter(k=>k!==item.key));}}>{t.only(payerName)}</button>}
       <button type="button" aria-pressed={other} aria-expanded={more} onClick={()=>setMoreOpen(m=>m.includes(item.key)?m.filter(k=>k!==item.key):[...m,item.key])}>{other?targetName(trip,item.target):t.more}</button>
      </div>
      {more&&<select aria-label={t.assign(i+1)} value={item.needsTarget?'unassigned':item.target} onChange={e=>setTarget(item.key,e.target.value)}>{item.needsTarget&&<option value="unassigned" disabled>{t.chooseSharers}</option>}{targetOptions}</select>}
      <button type="button" className="icon-button" aria-label={t.remove(i+1)} onClick={()=>removeItem(item.key)}><Trash2 size={16}/></button>
      <AmountRead value={item.amount} currency={draft.currency} read={parseCents}/>
      {splitOf(item,t.howSplit(item.label.trim(),i+1))}
     </div>;})}
     <div className="receipt-item-actions">
      <button type="button" className="text-button" onClick={()=>addItem()}><Plus size={15}/> {t.addItem}</button>
      {draft.currency==='USD'&&<><button type="button" className="text-button" onClick={()=>addItem(t.salesTax)}><Plus size={15}/> {t.addTax}</button><button type="button" className="text-button" onClick={()=>addItem(t.tip)}><Plus size={15}/> {t.addTip}</button></>}
      {summary.gap==='credit'&&<button type="button" className="text-button" onClick={()=>addCredit(summary.difference!)}><Plus size={15}/> {t.addCredit(formatCurrency(-summary.difference!,draft.currency))}</button>}
      {summary.gap==='deposit'&&<button type="button" className="text-button" onClick={()=>addItem(t.deposit,money(summary.difference!))}><Plus size={15}/> {t.addDifference(formatCurrency(summary.difference!,draft.currency))}</button>}
     </div>
    </div>
    <div className="assignment-summary" aria-label={t.totals}>
     <span className="eyebrow">{t.whoSharesWhat}</span>
     {summary.groups.map(g=><div className={`assignment-row ${g.people===0?'empty':''}`} key={g.target||'general'}><span className="list-icon">{g.target.startsWith(`${CUSTOM}:`)?<SlidersHorizontal size={16}/>:g.target.startsWith('person:')?<User size={16}/>:g.target&&g.people!==null&&!g.target.startsWith('family:')?<CalendarDays size={16}/>:<Users size={16}/>}</span><div><strong>{g.name}</strong>{g.people!==null&&<small>{t.groupCount(g.items,g.people)}</small>}</div><b>{formatCurrency(g.amount,draft.currency)}</b></div>)}
    </div>
    {summary.foreign&&!closed&&<div className="form-row receipt-foreign"><label>{t.paidAtRate(draft.currency)}<input inputMode="decimal" aria-describedby="receipt-rate-help" value={rateText(draft,trip)} onChange={e=>setDraft({...draft,rate:e.target.value})}/></label>
     <p className="helper" id="receipt-rate-help">{t.rateHelp(draft.currency,tripCurrency)}</p></div>}
    <div className={`receipt-total ${summary.difference===0?'matched':'mismatch'}`} role="status"><span>{t.compare(formatCurrency(summary.reviewed,draft.currency),summary.total===null?'—':formatCurrency(summary.total,draft.currency))}</span><strong>{summary.difference===0?t.match:summary.difference===null?t.totalMissing:t.difference(formatCurrency(summary.difference,draft.currency))}</strong></div>
    {summary.foreign&&!closed&&summary.rate!==null&&summary.total!==null&&summary.difference===0&&<p className="helper" role="status">{t.thatIs(formatCurrency(convertCents(summary.total,summary.rate),tripCurrency),number(summary.rate))}</p>}
    {problems.length>0&&<ul className="review-problems">{problems.map(p=><li key={p}>{p}</li>)}</ul>}
    {failure&&<p className="form-error" role="alert">{failure}</p>}
    {storageError&&<p className="form-error" role="alert">{t.storageFailed}</p>}
    <Question trip={trip} question={question} kind="receipt" busy={saving||busy||closed||!summary.ready} onTwo={shown=>void submit(expense(),{notDuplicateOf:beside(shown)})} onOne={first=>void submit(expense(),{then:id=>onCompare([first.id,id])})} onShow={first=>{onClose();onOpen(first.id);}}/>
    <div className="receipt-actions"><button type="button" className="btn btn-ghost" disabled={saving||busy} onClick={()=>{if(window.confirm(t.confirmDiscard))onDismiss();}}>{t.discard}</button>{!question.matches.length&&<button type="button" className="btn btn-primary" onClick={confirm} disabled={saving||busy||closed||!summary.ready}>{t.confirm} <Check size={17}/></button>}</div>
   </div>
  </div>}
 </div></div>;
}
