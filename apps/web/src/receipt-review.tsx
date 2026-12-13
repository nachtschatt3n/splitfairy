import {t,locale} from './i18n.js';
import {useEffect,useMemo,useRef,useState} from 'react';
import {CalendarDays,Check,Plus,SlidersHorizontal,Trash2,User,Users,X} from 'lucide-react';
import type {Expense,Receipt,Trip} from '../../../packages/domain/src/model.js';
import {formatCurrency} from './currency.js';
import {useExpenseSave} from './use-expense-save.js';
import {fmt,useBackToClose,type Save} from './common.js';
import {CUSTOM,targetName,draftFromReceipt,expenseFromDraft,familyTarget,formatCents,parseCents,personTarget,reviewSummary,type CustomSplit,type ReceiptDraft} from './receipt-draft.js';
import {receiptDraftStorage} from './offline.js';
import {SplitEditor,compileSplit,initialSplit,type SplitState} from './split.js';
const shortDate=fmt;
type ReviewProps={trip:Trip;receipt:Receipt;today:string;busy:boolean;onClose:()=>void;save:Save;onDismiss:()=>void};
export function ReceiptReview(props:ReviewProps){
 const {trip,receipt}=props;
 return <ReceiptEditor key={`${trip.id}:${receipt.id}:${receipt.version}`} {...props}/>;
}
function ReceiptEditor({trip,receipt,today,busy,onClose,save,onDismiss}:ReviewProps){
 useBackToClose(onClose);
 const {submit,saving,failure}=useExpenseSave(save,onClose);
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
   baseline.current=saved;setDraft(saved.draft);setSplits(saved.splits);
  }).catch(()=>{if(active)setStorageError(true);}).finally(()=>{if(active)setLoading(false);});
  return ()=>{active=false;};
 },[storage]);
 useEffect(()=>{
  if(!loading&&(draft!==baseline.current.draft||splits!==baseline.current.splits)){
   void storage.save({draft,splits}).catch(()=>setStorageError(true));
  }
 },[draft,splits,loading,storage]);
 const addItem=(label='',amount='')=>setDraft(current=>({...current,items:[...current.items,{key:crypto.randomUUID(),label,amount,target:''}]}));
 const resolved=useMemo<ReceiptDraft>(()=>({...draft,items:draft.items.map(item=>{
  if(item.target!==CUSTOM)return item;
  const state=splits[item.key];if(!state)return {...item,custom:{error:t('finish its split.')}};
  const compiled=compileSplit(state,trip.people,parseCents(item.amount)??0,trip);
  if('error' in compiled)return {...item,custom:compiled};
  const who=new Set([...compiled.weights.filter(w=>w.weight>0).map(w=>w.id),...compiled.personFixed.map(f=>f.personId),...trip.people.filter(p=>compiled.fixed.some(f=>f.familyId===p.familyId)).map(p=>p.id)]);
  return {...item,custom:{...compiled,people:who.size} as CustomSplit};
 })}),[draft,splits,trip,locale()]);
 const summary=useMemo(()=>reviewSummary(resolved,trip),[resolved,trip]);
 const events=[...trip.events].sort((a,b)=>a.date.localeCompare(b.date));
 const setItem=(key:string,patch:Partial<ReceiptDraft['items'][number]>)=>setDraft(d=>({...d,items:d.items.map(i=>i.key===key?{...i,...patch}:i)}));
 // "Only <payer>": the family that paid keeps it (their own snacks, the toilet paper for their flat).
 const payerName=trip.families.find(f=>f.id===draft.payer)?.name,payerTarget=payerName?familyTarget(draft.payer):'';
 const [moreOpen,setMoreOpen]=useState<string[]>([]);
 const changeDate=(date:string)=>setDraft(d=>({...d,date,items:d.items.map(item=>item.suggested
  ?{...item,target:'',suggested:false,needsTarget:trip.people.length>1}:item)}));
 const setTarget=(key:string,target:string)=>{if(target===CUSTOM&&!splits[key])setSplits(s=>({...s,[key]:initialSplit(trip,trip.people)}));setItem(key,{target,suggested:false,needsTarget:false});};
 const confirm=()=>submit(expenseFromDraft(resolved,trip,receipt.id,()=>crypto.randomUUID()));
 // Everyone, a meal or activity (its people), or one family only, e.g. the croissants only the Schupps had.
 const families=trip.families.filter(f=>trip.people.some(p=>p.familyId===f.id));
 const targetChoices=<><option value="">{t('General · everyone')}</option>{families.length>1&&<optgroup label={t('Only one family')}>{families.map(f=><option key={f.id} value={familyTarget(f.id)}>{t('Only')} {f.name}</option>)}</optgroup>}{trip.people.length>1&&<optgroup label={t('Only one person')}>{trip.people.map(p=><option key={p.id} value={personTarget(p.id)}>{t('Only')} {p.name}</option>)}</optgroup>}{events.length>0&&<optgroup label={t('A meal or activity')}>{events.map(e=><option key={e.id} value={e.id} disabled={!e.participants.length}>{e.title} · {shortDate(e.date)}{e.participants.length?'':t(' (nobody joining)')}</option>)}</optgroup>}</>;
 // Per item there is one more choice: the full split editor.
 const targetOptions=<>{targetChoices}<optgroup label={t('Something else')}><option value={CUSTOM}>{t('Custom split…')}</option></optgroup></>;
 return <div className="modal-backdrop"><div className="modal receipt-modal" role="dialog" aria-modal="true" aria-labelledby="receipt-review-title">
  <div className="modal-head"><div><span className="eyebrow">{t('Check · Assign · Confirm')}</span><h2 id="receipt-review-title">{t('Review {name}',{name:receipt.merchant||t('receipt')})}</h2></div><button className="icon-button" onClick={onClose} aria-label={t('Close')}><X/></button></div>
  {loading?<p role="status">{t('Loading receipt draft…')}</p>:<div className="receipt-layout">
   <div className="receipt-photos">{Array.from({length:receipt.pages??1},(_,i)=>{const url=`/api/v1/trips/${trip.id}/receipts/${receipt.id}/image${i?`?page=${i+1}`:''}`;return <a key={i} className="receipt-photo" href={url} target="_blank" rel="noreferrer"><img src={url} alt={(receipt.pages??1)>1?t('Receipt photo {page} of {pages}',{page:i+1,pages:receipt.pages??1}):t('Original receipt photo')}/><small>{(receipt.pages??1)>1?t('Photo {page} of {pages} · open full size',{page:i+1,pages:receipt.pages??1}):t('Open full size')}</small></a>;})}</div>
   <div className="receipt-fields">
    <div className="form-row"><label>{t('Name')}<input value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></label><label>{t('Date')}<input type="date" value={draft.date} required onChange={e=>changeDate(e.target.value)}/></label></div>
    <div className="form-row"><label>{t('Paid by')}<select value={draft.payer} onChange={e=>setDraft({...draft,payer:e.target.value})}><option value="">{t('Choose family')}</option>{trip.families.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label><label>{t('Category')}<select value={draft.category} onChange={e=>setDraft({...draft,category:e.target.value as Expense['category']})}><option value="food">{t('Food')}</option><option value="activity">{t('Activity')}</option><option value="transport">{t('Transport')}</option><option value="stay">{t('Stay')}</option><option value="other">{t('Other')}</option></select></label><label>{t('Receipt total (')}{trip.currency??'EUR'})<input inputMode="decimal" value={draft.total} onChange={e=>setDraft({...draft,total:e.target.value})}/></label></div>
    <div className="receipt-bulk"><label>{t('Assign every item to')}<select value={bulk} onChange={e=>setBulk(e.target.value)}>{targetChoices}</select></label><button className="btn btn-secondary" type="button" onClick={()=>setDraft(d=>({...d,items:d.items.map(i=>({...i,target:bulk,suggested:false,needsTarget:false}))}))}>{t('Apply to all')}</button></div>
    <div className="receipt-items" role="group" aria-label={t('Receipt items')}>
     <div className="receipt-tally" role="group" aria-label={t('Running totals')}>{summary.groups.map(g=><span key={g.target||'general'}><b>{formatCurrency(g.amount,trip.currency)}</b> {g.target?g.name:t('Everyone')}</span>)}</div>
     {draft.items.map((item,i)=>{const other=item.target!==''&&item.target!==payerTarget;const more=item.needsTarget||other||moreOpen.includes(item.key);return <div className={`receipt-item ${summary.invalid.includes(item.key)?'invalid':''}`} key={item.key}>
      <input aria-label={t('Item {position}',{position:i+1})} value={item.label} onChange={e=>setItem(item.key,{label:e.target.value})}/>
      <input aria-label={t('Amount for item {position} in {currency}',{position:i+1,currency:trip.currency??'EUR'})} inputMode="decimal" value={item.amount} onChange={e=>setItem(item.key,{amount:e.target.value})}/>
      {/* The two everyday answers are one tap; everything else is behind More. */}
      <div className="receipt-target" role="group" aria-label={t('Who shares item {position}',{position:i+1})}>
       <button type="button" aria-pressed={!item.needsTarget&&item.target===''} onClick={()=>{setTarget(item.key,'');setMoreOpen(m=>m.filter(k=>k!==item.key));}}>{t('Everyone')}</button>
       {payerTarget&&<button type="button" aria-pressed={item.target===payerTarget} onClick={()=>{setTarget(item.key,payerTarget);setMoreOpen(m=>m.filter(k=>k!==item.key));}}>{t('Only')} {payerName}</button>}
       <button type="button" aria-pressed={other} aria-expanded={more} onClick={()=>setMoreOpen(m=>m.includes(item.key)?m.filter(k=>k!==item.key):[...m,item.key])}>{other?targetName(trip,item.target):t('More…')}</button>
      </div>
      {more&&<select aria-label={t('Assign item {position}',{position:i+1})} value={item.needsTarget?'unassigned':item.target} onChange={e=>setTarget(item.key,e.target.value)}>{item.needsTarget&&<option value="unassigned" disabled>{t('Choose who shares')}</option>}{targetOptions}</select>}
      <button type="button" className="icon-button" aria-label={t('Remove item {position}',{position:i+1})} onClick={()=>setDraft(d=>({...d,items:d.items.filter(x=>x.key!==item.key)}))}><Trash2 size={16}/></button>
      {item.target===CUSTOM&&splits[item.key]&&<div className="receipt-item-split"><SplitEditor trip={trip} people={trip.people} total={parseCents(item.amount)??0} value={splits[item.key]} onChange={next=>setSplits(s=>({...s,[item.key]:next}))} legend={t('How is {name} split?',{name:item.label.trim()||t('item {position}',{position:i+1})})}/></div>}
     </div>;})}
     <div className="receipt-item-actions">
      <button type="button" className="text-button" onClick={()=>addItem()}><Plus size={15}/> {t('Add item')}</button>
      {trip.currency==='USD'&&<><button type="button" className="text-button" onClick={()=>addItem(t('Sales tax'))}><Plus size={15}/> {t('Add sales tax')}</button><button type="button" className="text-button" onClick={()=>addItem(t('Tip'))}><Plus size={15}/> {t('Add tip')}</button></>}
      {summary.difference!==null&&summary.difference!==0&&<button type="button" className="text-button" onClick={()=>setDraft(d=>({...d,items:[...d.items,{key:crypto.randomUUID(),label:summary.difference!<0?t('Discount'):t('Deposit or other'),amount:formatCents(summary.difference!),target:''}]}))}><Plus size={15}/> {t('Add the')} {formatCurrency(Math.abs(summary.difference),trip.currency)} {t('difference as a line')}</button>}
     </div>
    </div>
    <div className="assignment-summary" aria-label={t('Totals by meal or activity')}>
     <span className="eyebrow">{t('Who shares what')}</span>
     {summary.groups.map(g=><div className={`assignment-row ${g.people?'':'empty'}`} key={g.target||'general'}><span className="list-icon">{g.target.startsWith(`${CUSTOM}:`)?<SlidersHorizontal size={16}/>:g.target.startsWith('person:')?<User size={16}/>:g.target&&!g.target.startsWith('family:')?<CalendarDays size={16}/>:<Users size={16}/>}</span><div><strong>{g.name}</strong><small>{t(g.items===1?'{count} item':'{count} items',{count:g.items})} · {g.people} {g.people===1?t('person'):t('people')}</small></div><b>{formatCurrency(g.amount,trip.currency)}</b></div>)}
    </div>
    <div className={`receipt-total ${summary.difference===0?'matched':'mismatch'}`} role="status"><span>{t('Items')} {formatCurrency(summary.reviewed,trip.currency)} {t('· Receipt')} {summary.total===null?'—':formatCurrency(summary.total,trip.currency)}</span><strong>{summary.difference===0?t('Totals match'):summary.difference===null?t('Total missing'):t('Difference {amount}',{amount:formatCurrency(summary.difference,trip.currency)})}</strong></div>
    {summary.problems.length>0&&<ul className="review-problems">{summary.problems.map(p=><li key={p}>{p}</li>)}</ul>}
    {failure&&<p className="form-error" role="alert">{failure}</p>}
    {storageError&&<p className="form-error" role="alert">{t('This device could not save or restore the review draft.')}</p>}
    <div className="receipt-actions"><button type="button" className="btn btn-ghost" disabled={saving||busy} onClick={()=>{if(window.confirm(t('Remove this receipt from the inbox? No expense will be created.')))onDismiss();}}>{t('Discard receipt')}</button><button type="button" className="btn btn-primary" onClick={confirm} disabled={saving||busy||!summary.ready}>{t('Confirm expense')} <Check size={17}/></button></div>
   </div>
  </div>}
 </div></div>;
}
