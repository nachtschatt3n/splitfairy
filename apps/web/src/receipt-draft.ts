import {convertAmounts,convertCents,CURRENCIES,isoDate,money as validCents,rate as rateSchema,type Currency,type Expense,type ExpenseInput,type Receipt,type SplitMode,type Trip} from '../../../packages/domain/src/model.js';
import {formatCurrency} from './currency.js';
/** A split made with the split editor (equally, exact, percent, shares, adjust, by family), or why it is not complete. */
export type CustomSplit={mode:SplitMode;weights:{id:string;weight:number}[];fixed:{familyId:string;amount:number}[];personFixed:{personId:string;amount:number}[];people:number}|{error:string};
/** `target`: '' for everyone, an event (meal or activity) ID, 'family:<id>', 'person:<id>', or 'custom' (then `custom` holds the split). */
export type DraftItem={key:string;label:string;amount:string;target:string;needsTarget?:boolean;suggested?:boolean;custom?:CustomSplit};
/** `currency` is what the receipt is PRINTED in, which need not be the trip's. Every amount in the
 *  draft — items and total alike — is in that currency, exactly as typed, and is converted once when
 *  the expense is built. `rate` is how many trip-currency units one of them buys, as typed. */
export type ReceiptDraft={title:string;date:string;category:Expense['category'];payer:string;total:string;currency:Currency;rate:string;items:DraftItem[]};
export type TargetTotal={target:string;name:string;people:number;amount:number;items:number};
export function parseCents(value:string):number|null{
 const normalized=value.trim().replace(/\s/g,'').replace(',','.');
 if(!/^-?\d+(\.\d{0,2})?$/.test(normalized))return null;
 const cents=Math.round(Number(normalized)*100);
 return validCents.safeParse(cents).success?cents:null;
}
export function parseRate(value:string):number|null{
 const normalized=value.trim().replace(',','.');
 // '.92' is accepted everywhere else a rate is typed; refusing it only here would be a trap.
 if(!/^\d*(\.\d+)?$/.test(normalized)||normalized===''||normalized==='.')return null;
 const parsed=Number(normalized);
 return rateSchema.safeParse(parsed).success?parsed:null;
}
/** The trip's rate as text, empty when there is none. A rate cleared offline is null, not undefined. */
const tripRate=(trip:Trip)=>String(trip.foreignRate??'');
export const formatCents=(n:number)=>(n/100).toFixed(2);
export const receiptCents=(value:number|null)=>validCents.safeParse(value).success?value:null;
const extractedAmount=(value:number|null)=>value!==null&&receiptCents(value)!==null?formatCents(value):'';
export const receiptDate=(date:string)=>isoDate.safeParse(date).success?date:'';
export function draftFromReceipt(receipt:Receipt,trip:Trip,_fallbackDate:string,makeKey:()=>string):ReceiptDraft{
 const date=receiptDate(receipt.date);
 const tripCurrency=trip.currency??'EUR';
 // Receipts scanned before the printed currency was recorded carry none, and are read as the trip's
 // — which is exactly how they were read at the time, so nothing changes under them.
 const currency=receipt.currency??tripCurrency;
 const sameDay=trip.events.filter(e=>date&&e.date===date&&e.kind!=='activity'&&e.participants.some(p=>p.weight>0));
 const target=sameDay.length===1?sameDay[0].id:'';
 return {title:receipt.merchant||'Receipt',date,category:'food',payer:trip.families[0]?.id??'',total:extractedAmount(receipt.total),
  currency,rate:currency===tripCurrency?'':tripRate(trip),
  items:receipt.items.map(item=>({key:makeKey(),label:item.label,amount:extractedAmount(item.amount),target,suggested:!!target,needsTarget:!target&&trip.people.length>1}))};
}
const FAMILY='family:',PERSON='person:';
export const CUSTOM='custom';
export const familyTarget=(familyId:string)=>`${FAMILY}${familyId}`;
export const personTarget=(personId:string)=>`${PERSON}${personId}`;
const familyOf=(trip:Trip,target:string)=>target.startsWith(FAMILY)?trip.families.find(f=>f.id===target.slice(FAMILY.length)):undefined;
const personOf=(trip:Trip,target:string)=>target.startsWith(PERSON)?trip.people.find(p=>p.id===target.slice(PERSON.length)):undefined;
/** Who shares an item, with their weights (custom splits carry their own). */
function sharers(trip:Trip,target:string){
 if(!target)return trip.people.map(p=>({id:p.id,weight:p.weight}));
 if(target.startsWith(FAMILY)){const f=familyOf(trip,target);return f?trip.people.filter(p=>p.familyId===f.id).map(p=>({id:p.id,weight:p.weight})):[];}
 if(target.startsWith(PERSON)){const p=personOf(trip,target);return p?[{id:p.id,weight:1}]:[];}
 return trip.events.find(e=>e.id===target)?.participants??[];
}
export function targetName(trip:Trip,target:string){
 if(!target)return 'General · everyone';
 if(target===CUSTOM)return 'Custom split';
 if(target.startsWith(FAMILY))return `Only ${familyOf(trip,target)?.name??'a removed family'}`;
 if(target.startsWith(PERSON))return `Only ${personOf(trip,target)?.name??'a removed person'}`;
 return trip.events.find(e=>e.id===target)?.title??'Removed event';
}
/** A draft saved before the receipt's own currency was recorded carries neither currency nor rate.
 *  Restored as it stands, its missing currency would read as "not the trip's" and the review would
 *  demand a conversion rate for a receipt that never needed one, so the gaps are filled from a
 *  freshly built draft for the same receipt. So is a rate that cannot be used, such as the empty one
 *  of a foreign draft saved while the trip had none. A draft corrected to the other currency takes no
 *  rate from it: the fresh one belongs to the currency that was read. */
export function restoreDraft(saved:ReceiptDraft,fresh:ReceiptDraft):ReceiptDraft{
 const currency=(CURRENCIES as readonly string[]).includes(saved.currency)?saved.currency:fresh.currency;
 const usable=typeof saved.rate==='string'&&parseRate(saved.rate)!==null;
 return {...saved,currency,rate:usable?saved.rate:currency===fresh.currency?fresh.rate:''};
}
/** Correcting the currency by hand. The scan reads what it believes was printed, but it can be
 *  wrong in both directions — a bare '$' in a promo line, or a dollar receipt whose symbol never
 *  made it off the paper — so a person has to be able to say otherwise. Switching back to the
 *  trip's own currency drops the rate with it, because there is then nothing to convert. */
export function withCurrency(draft:ReceiptDraft,currency:Currency,trip:Trip):ReceiptDraft{
 const tripCurrency=trip.currency??'EUR';
 if(currency===tripCurrency)return {...draft,currency,rate:''};
 return {...draft,currency,rate:draft.rate||tripRate(trip)};
}
export function reviewSummary(draft:ReceiptDraft,trip:Trip){
 // Everything here is checked in the currency the receipt was PRINTED in. Conversion happens once,
 // afterwards, in expenseFromDraft: converting first and checking second would make an inconsistent
 // set add up on its own and quietly change what each family owes.
 const tripCurrency=trip.currency??'EUR';
 const foreign=draft.currency!==tripCurrency;
 const rate=foreign?parseRate(draft.rate):null;
 const invalid=draft.items.filter(i=>i.label.trim()===''||parseCents(i.amount)===null).map(i=>i.key);
 const reviewed=draft.items.reduce((n,i)=>n+(parseCents(i.amount)??0),0);
 const total=parseCents(draft.total);
 const groups=new Map<string,TargetTotal>();
 for(const item of draft.items){
  const amount=parseCents(item.amount)??0;
  if(item.needsTarget)continue;
  // Each custom split is its own row, named after its item.
  const custom=item.target===CUSTOM,id=custom?`${CUSTOM}:${item.key}`:item.target;
  const people=custom?(item.custom&&!('error' in item.custom)?item.custom.people:0):sharers(trip,item.target).filter(share=>share.weight>0).length;
  const group=groups.get(id)??{target:id,name:custom?`${item.label.trim()||'Item'} · custom split`:targetName(trip,item.target),people,amount:0,items:0};
  group.amount+=amount;group.items++;groups.set(id,group);
 }
 const unfinished=draft.items.filter(i=>i.target===CUSTOM&&(!i.custom||'error' in i.custom));
 const emptyTargets=[...groups.values()].filter(g=>g.people===0);
 const difference=total===null?null:total-reviewed;
 const problems:string[]=[];
 if(!draft.items.length)problems.push('Add at least one item.');
 if(draft.items.some(i=>i.needsTarget))problems.push('Choose who shares each unassigned item or apply a choice to all.');
 if(invalid.length)problems.push('Every item needs a name and an amount like 4.99.');
 if(total===null)problems.push('Enter the receipt total.');
 else if(draft.items.every(i=>(parseCents(i.amount)??0)===0))problems.push('A receipt with nothing on it cannot be posted.');
 else if(difference!==0)problems.push(`Items are ${formatCurrency(Math.abs(difference!),draft.currency)} ${difference!>0?'below':'above'} the receipt total.`);
 for(const item of unfinished)problems.push(`${item.label.trim()||'An item'}: ${item.custom&&'error' in item.custom?item.custom.error:'finish its split.'}`);
 const empty=emptyTargets.filter(g=>!g.target.startsWith(`${CUSTOM}:`));
 if(empty.length)problems.push(`${empty.map(g=>g.name).join(', ')} has nobody to share the cost.`);
 if(!trip.families.some(f=>f.id===draft.payer))problems.push('Choose who paid.');
 if(!receiptDate(draft.date))problems.push('Choose a date.');
 if(!draft.title.trim())problems.push('Give the expense a name.');
 if(foreign){
  if(rate===null)problems.push(`Enter the rate used to turn ${draft.currency} into ${tripCurrency}.`);
  // The server checks the converted amount against the same bounds. Checking here too means the
  // screen says what is wrong instead of the confirm failing after it is sent.
  else if(total!==null&&total!==0){
   const converted=convertCents(total,rate);
   const lines=draft.items.map(i=>convertCents(parseCents(i.amount)??0,rate));
   if(!validCents.safeParse(converted).success||lines.some(v=>!validCents.safeParse(v).success))
    problems.push(`${formatCurrency(total,draft.currency)} at ${rate} is too large to record.`);
   else if(converted===0)problems.push(`${formatCurrency(total,draft.currency)} at ${rate} rounds to nothing in ${tripCurrency}.`);
  }
  // An exact amount inside a custom split is typed in the receipt's currency and is only part of
  // its item, so it is not covered by the one conversion that makes the items add up. Rather than
  // convert it on its own and let the rounding land somewhere nobody can see, say so plainly.
  if(draft.items.some(i=>i.target===CUSTOM&&i.custom&&!('error' in i.custom)&&(i.custom.fixed.length>0||i.custom.personFixed.length>0)))
   problems.push(`A receipt paid in ${draft.currency} cannot use a custom split that fixes an amount per family or per person — that includes "By family", "Exact amounts" and "Adjustments". Share those items equally, by percent or by shares instead.`);
 }
 return {reviewed,total,difference,currency:draft.currency,foreign,rate,groups:[...groups.values()].sort((a,b)=>b.amount-a.amount),invalid,problems,ready:problems.length===0};
}
/** Turns a reviewed draft into an expense with one line per item: split by its meal/activity, one family or person, everyone, or its custom split. */
export function expenseFromDraft(draft:ReceiptDraft,trip:Trip,receiptId:string,makeId:()=>string):ExpenseInput{
 const summary=reviewSummary(draft,trip);
 if(!summary.ready)throw new Error(summary.problems[0]);
 // The ledger is kept in one currency. A receipt printed in another is checked above against its
 // OWN printed total, then converted here exactly once: the total on its own, and the items
 // together so that they still add up to it to the cent.
 const typed=draft.items.map(item=>parseCents(item.amount)!);
 const total=summary.foreign?convertCents(summary.total!,summary.rate!):summary.total!;
 const amounts=summary.foreign?convertAmounts(typed,summary.rate!,total):typed;
 const lines=draft.items.map((item,index)=>{
  const amount=amounts[index];
  const event=item.target?trip.events.find(e=>e.id===item.target):undefined;
  if(item.target===CUSTOM&&item.custom&&!('error' in item.custom)){const {mode,weights,fixed,personFixed}=item.custom;return {id:makeId(),label:item.label.trim(),amount,splits:[{amount,eventId:null,mode,weights,fixed,personFixed}]};}
  return {id:makeId(),label:item.label.trim(),amount,splits:[{amount,eventId:event?.id??null,eventVersion:event?.version,weights:sharers(trip,item.target),fixed:[],personFixed:[]}]};
 });
 return {id:makeId(),title:draft.title.trim(),date:draft.date,category:draft.category,total,payers:[{familyId:draft.payer,amount:total}],lines,notes:'',receiptIds:[receiptId],status:'posted',version:0,
  ...(summary.foreign?{entryCurrency:draft.currency,entryTotal:summary.total!,entryRate:summary.rate!}:{})};
}
