import {useId,useMemo,useState,type ReactNode} from 'react';
import {Trash2} from 'lucide-react';
import type {Trip} from '../../../packages/domain/src/model.js';
import {AmountRead} from './common.js';
import {formatCurrency} from './currency.js';
import {getLanguage} from './language.js';
import {CREDIT_PAYER,CREDIT_SHARED,asksForCredits,creditOutcome,parseCents,targetName,type DraftItem,type ReceiptDraft,type reviewSummary} from './receipt-draft.js';
import {t} from './i18n/receipts.js';

type Props={draft:ReceiptDraft;trip:Trip;summary:ReturnType<typeof reviewSummary>;options:(item:DraftItem)=>ReactNode;split:(item:DraftItem)=>ReactNode;
 onChange:(key:string,patch:Partial<DraftItem>)=>void;onTarget:(key:string,target:string)=>void;onRemove:(key:string)=>void;onTotal:(cents:number)=>void};
/** Rewards, gift cards and the like, each with its own question: nobody guesses who gets it. `draft` has its custom splits worked out. */
export function ReceiptCredits(props:Props){
 const {draft,trip,summary}=props,credits=draft.items.filter(i=>i.credit),payer=trip.families.find(f=>f.id===draft.payer)?.name;
 const [open,setOpen]=useState<string[]>([]);
 const language=getLanguage(),money=(cents:number)=>formatCurrency(Math.abs(cents),draft.currency);
 /** What the others pay with this answer, shown before it is pressed. */
 const outcomes=useMemo(()=>new Map(draft.items.filter(i=>i.credit).flatMap(i=>[CREDIT_SHARED,CREDIT_PAYER].map(target=>
  [i.key+target,creditOutcome(draft,trip,i.key,target).map(f=>t.pays(f.name,formatCurrency(f.amount,trip.currency))).join(' · ')] as const))),[draft,trip,language]);
 if(!credits.length)return null;
 return <div className="receipt-credits" role="group" aria-label={t.credits}>
  {credits.map((item,i)=>{
   const answered=!summary.unanswered.includes(item.key),other=answered&&!!item.target&&item.target!==CREDIT_SHARED&&item.target!==CREDIT_PAYER,cents=parseCents(item.amount);
   const answer=(target:string,text:string)=>{
    const outcome=outcomes.get(item.key+target);
    return <button type="button" aria-pressed={answered&&item.target===target} onClick={()=>{props.onTarget(item.key,target);setOpen(o=>o.filter(k=>k!==item.key));}}><strong>{text}</strong>{outcome&&<> <small>{outcome}</small></>}</button>;
   };
   return <div className={`receipt-credit ${summary.invalid.includes(item.key)?'invalid':''}`} data-credit={item.key} key={item.key}>
    {asksForCredits(trip)&&<Ask text={<>{item.label.trim()&&cents!==null&&<b>{`${item.label.trim()}, ${money(cents)}.`} </b>}{payer?t.whoGets(payer,money(cents??0)):t.chooseCredit(money(cents??0))}</>}>{id=><>
     <div className="credit-choices" role="group" aria-labelledby={id}>
      {summary.canShare&&answer(CREDIT_SHARED,t.everyoneLess)}
      {payer&&answer(CREDIT_PAYER,t.onlyLess(payer))}
      <button type="button" aria-pressed={other} aria-expanded={other||open.includes(item.key)} onClick={()=>setOpen(o=>o.includes(item.key)?o.filter(k=>k!==item.key):[...o,item.key])}><strong>{other?targetName(trip,item.target):t.more}</strong></button>
     </div>
     {(other||open.includes(item.key))&&<select aria-labelledby={id} value={other?item.target:''} onChange={e=>props.onTarget(item.key,e.target.value)}><option value="" disabled>{t.choose}</option>{props.options(item)}</select>}
    </>}</Ask>}
    {/* The minus belongs to the line, not to what is typed. */}
    <div className="receipt-credit-fields">
     <input aria-label={t.credit(i+1)} value={item.label} onChange={e=>props.onChange(item.key,{label:e.target.value})}/>
     <input aria-label={t.creditAmount(i+1,draft.currency)} inputMode="decimal" value={item.amount.replace(/^-/,'')} onChange={e=>{const typed=e.target.value.replace(/^[\s\-−]+/,'');props.onChange(item.key,{amount:typed&&`-${typed}`});}}/>
     <button type="button" className="icon-button" aria-label={t.removeCredit(i+1)} onClick={()=>props.onRemove(item.key)}><Trash2 size={16}/></button>
     <AmountRead value={item.amount.replace(/^-/,'')} currency={draft.currency} read={parseCents}/>
    </div>
    {props.split(item)}
   </div>;})}
  {summary.gap==='choose'&&<div className="credit-gap"><p className="helper">{t.charged}</p><div>
   {summary.reviewed>0&&<button type="button" className="btn btn-secondary" onClick={()=>props.onTotal(summary.reviewed)}>{t.useTotal(money(summary.reviewed))}</button>}
   {credits.map(item=><button type="button" className="btn btn-secondary" key={item.key} onClick={()=>props.onRemove(item.key)}>{t.notCredit}{credits.length>1&&` (${item.label.trim()||money(parseCents(item.amount)??0)})`}</button>)}
  </div></div>}
 </div>;
}
function Ask({text,children}:{text:ReactNode;children:(id:string)=>ReactNode}){const id=useId();return <><p className="credit-question" id={id}>{text}</p>{children(id)}</>;}
