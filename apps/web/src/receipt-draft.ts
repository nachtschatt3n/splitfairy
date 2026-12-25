import {allocateExpense} from '../../../packages/domain/src/accounting.js';
import {bearing,convertCredits,shareCredits} from '../../../packages/domain/src/credits.js';
import {convertAmounts,convertCents,CURRENCIES,currenciesInUse,entryFields,isoDate,money as validCents,PAID_CURRENCIES,rate as rateSchema,receiptCredits,receiptReading,tripRate,type Expense,type ExpenseInput,type PaidCurrency,type Receipt,type Split,type SplitMode,type Trip} from '../../../packages/domain/src/model.js';
import {parseCents} from './amount.js';
import {formatCurrency,list,money,number} from './format.js';
import {rateField} from './paid-in.js';
import type {SplitState} from './split.js';
import {t} from './i18n/receipts.js';
export {parseCents};
/** A split made with the split editor (equally, exact, percent, shares, adjust, by family), or why it is not complete. */
export type CustomSplit={mode:SplitMode;weights:{id:string;weight:number}[];fixed:{familyId:string;amount:number}[];personFixed:{personId:string;amount:number}[];people:number}|{error:string};
/** `target`: '' for everyone, an event (meal or activity) ID, 'family:<id>', 'person:<id>', or 'custom' (then `custom` holds the split).
 *  `credit`: a reward, gift card or the like, with a negative amount. It can also have one of the two CREDIT targets, which
 *  become amounts only when the expense is built. v1.0.0 knows neither: it says that nobody shares the line, and stops. */
export type DraftItem={key:string;label:string;amount:string;target:string;needsTarget?:boolean;suggested?:boolean;custom?:CustomSplit;credit?:true};
/** `currency` is what the receipt is PRINTED in, which need not be the trip's; '' while nobody has said which it is. Every amount in the
 *  draft — items and total alike — is in that currency, exactly as typed, and is converted once when
 *  the expense is built. `rate` is how many trip-currency units one of them buys, only once somebody typed it:
 *  until then the trip's rate counts, also when it is corrected while the review waits (`rateText`). */
export type ReceiptDraft={title:string;date:string;category:Expense['category'];payer:string;total:string;currency:PaidCurrency|'';rate?:string;items:DraftItem[]};
/** `people` is null for a credit that goes by family. */
export type TargetTotal={target:string;name:string;people:number|null;amount:number;items:number};
export function parseRate(value:string):number|null{
 const normalized=value.trim().replace(',','.');
 // '.92' is accepted everywhere else a rate is typed; refusing it only here would be a trap.
 if(!/^\d*(\.\d+)?$/.test(normalized)||normalized===''||normalized==='.')return null;
 const parsed=Number(normalized);
 return rateSchema.safeParse(parsed).success?parsed:null;
}
export const receiptCents=(value:number|null)=>validCents.safeParse(value).success?value:null;
const extractedAmount=(value:number|null)=>value!==null&&receiptCents(value)!==null?money(value):'';
export const receiptDate=(date:string)=>isoDate.safeParse(date).success?date:'';
/** What the scan read, wherever it is stored. Receipts scanned before the printed currency was recorded carry
 *  none, and are read as the trip's, which is how they were read at the time. A currency of '' was printed in
 *  a way only a person can answer. */
export function readingOf(receipt:Receipt,trip:Trip):{currency:PaidCurrency|'';total:number|null;items:Receipt['items']}{
 const reading=receiptReading(receipt);
 return reading?{currency:reading.currency??'',total:receiptCents(reading.total),items:reading.items}
  :{currency:receipt.currency??trip.currency??'EUR',total:receiptCents(receipt.total),items:receipt.items};
}
/** The sign as it stood on the paper, for a sentence about it. The reader writes "none" or "N/A" where there was none. */
export const printedSign=(printed='')=>/^(none|null|n\/?a|unknown)?$/i.test(printed.trim())?'':printed.trim();
/** The currencies to ask about when the receipt does not say: first those the printed sign can stand for, the
 *  ones this trip takes before the others; without such a sign, the ones this trip takes and the one the scan
 *  `read`. The rest is for a list. */
export function currencyChoices(printed:string,trip:Trip,read:PaidCurrency|''=''):{likely:PaidCurrency[];others:PaidCurrency[]}{
 const sign=printed.toUpperCase().replace(/[^A-Z$]/g,''),used=currenciesInUse(trip);
 const meant:readonly PaidCurrency[]=/^(\$|DOLLARS?)$/.test(sign)?['USD','CAD','AUD']:sign==='KR'?['SEK','NOK','DKK']:[];
 const likely=meant.length?[...meant.filter(c=>used.includes(c)),...meant.filter(c=>!used.includes(c))]:read&&!used.includes(read)?[...used,read]:used;
 return {likely,others:PAID_CURRENCIES.filter(c=>!likely.includes(c))};
}
/** A credit nobody has answered for. */
export const creditLine=(key:string,label:string,amount:string):DraftItem=>({key,label,amount,target:'',needsTarget:true,credit:true});
export function draftFromReceipt(receipt:Receipt,trip:Trip,_fallbackDate:string,makeKey:()=>string):ReceiptDraft{
 const date=receiptDate(receipt.date);
 const {currency,total,items}=readingOf(receipt,trip);
 const sameDay=trip.events.filter(e=>date&&e.date===date&&e.kind!=='activity'&&e.participants.some(p=>p.weight>0));
 const target=sameDay.length===1?sameDay[0].id:'';
 return {title:receipt.merchant||t.receipt,date,category:'food',payer:trip.families[0]?.id??'',total:extractedAmount(total),
  currency,
  items:[...items.map(item=>({key:makeKey(),label:item.label,amount:extractedAmount(item.amount),target,suggested:!!target,needsTarget:!target&&trip.people.length>1})),
   ...receiptCredits(receipt).map(line=>creditLine(makeKey(),line.label,extractedAmount(-Math.abs(line.amount))))]};
}
/** The rate of a draft for its field: as typed, else the trip's. Empty in the trip's own currency, without a rate and while the currency is open. */
export const rateText=({rate,currency}:ReceiptDraft,trip:Trip)=>rate??(currency?rateField(tripRate(trip,currency)):'');
const FAMILY='family:',PERSON='person:';
export const CUSTOM='custom';
/** Everyone pays less, in proportion to what each family bears of the items. */
export const CREDIT_SHARED='credit:shared';
/** Whoever is in "Paid by" pays less, also after that is corrected. */
export const CREDIT_PAYER='credit:payer';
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
 if(!target)return t.general;
 if(target===CUSTOM)return t.custom;
 if(target.startsWith(FAMILY)){const family=familyOf(trip,target);return family?t.only(family.name):t.onlyRemovedFamily;}
 if(target.startsWith(PERSON)){const person=personOf(trip,target);return person?t.only(person.name):t.onlyRemovedPerson;}
 return trip.events.find(e=>e.id===target)?.title??t.removedEvent;
}
/** A draft saved before the receipt's own currency was recorded carries neither currency nor rate.
 *  Restored as it stands, its missing currency would read as "not the trip's" and the review would
 *  demand a conversion rate for a receipt that never needed one, so it is filled from a
 *  freshly built draft for the same receipt. A rate that cannot be used, such as the empty one
 *  of a foreign draft saved while the trip had none, counts as not typed. `allowed` is what the stored place may hold. */
export function restoreDraft(saved:ReceiptDraft,fresh:ReceiptDraft,allowed:readonly string[]=CURRENCIES):ReceiptDraft{
 const currency=allowed.includes(saved.currency)?saved.currency:fresh.currency,{rate,...rest}=saved;
 return {...rest,currency,...(typeof rate==='string'&&parseRate(rate)!==null?{rate}:{})};
}
/** A review as it is kept on the device. v0.19.0 replaces a currency it does not know with the trip's and keeps
 *  the amounts, which would turn £40.00 into €40.00. So for it, a review in another currency is an empty one,
 *  and the real one stands beside it in `foreign`. A receipt with a reading always has it, whatever was answered. */
export type ReceiptReviewState={draft:ReceiptDraft;foreign?:ReceiptDraft;splits:Record<string,SplitState>};
export function storedReview(draft:ReceiptDraft,splits:Record<string,SplitState>,receipt:Receipt,trip:Trip):ReceiptReviewState{
 const known=(CURRENCIES as readonly string[]).includes(draft.currency);
 if(known&&!receiptReading(receipt))return {draft,splits};
 return {draft:known?draft:{...draft,currency:trip.currency??'EUR',rate:'',total:'',items:[]},foreign:draft,splits};
}
export function restoreReview(saved:ReceiptReviewState,fresh:ReceiptDraft,receipt:Receipt):ReceiptDraft{
 if(saved.foreign)return restoreDraft(saved.foreign,fresh,[...PAID_CURRENCIES,'']);
 if(!receiptReading(receipt))return restoreDraft(saved.draft,fresh);
 // Written by a version that could not show the reading and called every amount the trip's currency. Whoever typed
 // some there copied them off the paper or converted them first. Only a person can say, so the review asks.
 const {rate:_,...kept}=saved.draft,untouched=!kept.items.length&&!kept.total.trim();
 return untouched?{...kept,currency:fresh.currency,total:fresh.total,items:fresh.items}:{...kept,currency:''};
}
/** Correcting the currency by hand. The scan reads what it believes was printed, but it can be
 *  wrong in both directions — a bare '$' in a promo line, or a dollar receipt whose symbol never
 *  made it off the paper — so a person has to be able to say otherwise. Switching back to the
 *  trip's own currency drops a typed rate with it, because there is then nothing to convert, and another
 *  currency brings its own. */
export function withCurrency({rate,...draft}:ReceiptDraft,currency:PaidCurrency):ReceiptDraft{
 return {...draft,currency,...(currency===draft.currency&&rate?{rate}:{})};
}
const customOf=(item:DraftItem)=>item.target===CUSTOM&&item.custom&&!('error' in item.custom)?item.custom:undefined;
/** How one line is split, by any answer that does not depend on the other lines. */
function lineSplit(item:DraftItem,amount:number,trip:Trip):Split{
 const custom=customOf(item);
 if(custom){const {mode,weights,fixed,personFixed}=custom;return {amount,eventId:null,mode,weights,fixed,personFixed};}
 const event=item.target?trip.events.find(e=>e.id===item.target):undefined;
 return {amount,eventId:event?.id??null,eventVersion:event?.version,weights:sharers(trip,item.target),fixed:[],personFixed:[]};
}
/** What each family bears of the goods, after discounts. */
const borne=(splits:Split[],trip:Trip)=>{
 const each=splits.flatMap(s=>allocateExpense({total:s.amount,payers:[{familyId:'-',amount:s.amount}],splits:[s]},trip.people));
 return bearing(trip.families,each);
};
/** Whether some family bears a positive amount. As long as an item is unfinished, nobody knows yet, so it is taken as given. */
function shareable(goods:DraftItem[],trip:Trip):boolean{
 if(!goods.length||goods.some(i=>i.needsTarget||parseCents(i.amount)===null))return true;
 try{return borne(goods.map(i=>lineSplit(i,parseCents(i.amount)!,trip)),trip).length>0;}catch{return true;}
}
/** With one family on the trip there is nobody to choose, so nothing is asked. It is not stored: a family that joins later brings the question back. */
export const asksForCredits=(trip:Trip)=>trip.families.length!==1;
/** So every credit without an answer that counts is the payer's, also one shared by nobody or given to somebody who left. */
function withOnlyFamily(items:DraftItem[],trip:Trip):DraftItem[]{
 if(asksForCredits(trip))return items;
 const canShare=shareable(items.filter(i=>!i.credit),trip);
 const counts=({target,needsTarget}:DraftItem)=>!!target&&!needsTarget&&(target===CREDIT_SHARED?canShare:target===CREDIT_PAYER||target===CUSTOM||sharers(trip,target).some(p=>p.weight>0));
 return items.map(i=>i.credit&&!counts(i)?{...i,target:CREDIT_PAYER,needsTarget:false}:i);
}
export function reviewSummary(draft:ReceiptDraft,trip:Trip){
 // Everything here is checked in the currency the receipt was PRINTED in. Conversion happens once,
 // afterwards, in expenseFromDraft: converting first and checking second would make an inconsistent
 // set add up on its own and quietly change what each family owes.
 const tripCurrency=trip.currency??'EUR';
 const foreign=!!draft.currency&&draft.currency!==tripCurrency;
 const rate=foreign?parseRate(rateText(draft,trip)):null;
 const items=withOnlyFamily(draft.items,trip),goods=items.filter(i=>!i.credit),credits=items.filter(i=>i.credit);
 const canShare=shareable(goods,trip),payer=trip.families.find(f=>f.id===draft.payer);
 const unanswered=(i:DraftItem)=>!!i.credit&&(!i.target||!!i.needsTarget||i.target===CREDIT_SHARED&&!canShare);
 const invalid=items.filter(i=>i.label.trim()===''||parseCents(i.amount)===null).map(i=>i.key);
 const sum=(list:DraftItem[])=>list.reduce((n,i)=>n+(parseCents(i.amount)??0),0),reviewed=sum(items);
 const total=parseCents(draft.total);
 const groups=new Map<string,TargetTotal>();
 for(const item of items){
  const amount=parseCents(item.amount)??0;
  if(item.needsTarget||unanswered(item))continue;
  // Each custom split is its own row, named after its item.
  const custom=item.target===CUSTOM,id=custom?`${CUSTOM}:${item.key}`:item.target;
  const answer=item.target===CREDIT_SHARED?t.everyoneLess:item.target===CREDIT_PAYER?payer?t.onlyLess(payer.name):t.discountOrCredit:undefined;
  const people=answer?null:custom?customOf(item)?.people??0:sharers(trip,item.target).filter(share=>share.weight>0).length;
  const group=groups.get(id)??{target:id,name:answer??(custom?t.customItem(item.label.trim()):targetName(trip,item.target)),people,amount:0,items:0};
  group.amount+=amount;group.items++;groups.set(id,group);
 }
 const unfinished=items.filter(i=>i.target===CUSTOM&&!customOf(i));
 const emptyTargets=[...groups.values()].filter(g=>g.people===0);
 const difference=total===null?null:total-reviewed;
 const problems:string[]=[];
 // Where the missing rate is in the list: a trip that takes no foreign amounts does not ask for one.
 let missingRate=-1;
 if(!draft.currency)problems.push(t.chooseCurrency);
 if(!goods.length)problems.push(t.addItemFirst);
 if(goods.some(i=>i.needsTarget))problems.push(t.assignAll);
 for(const cents of new Set(credits.filter(unanswered).map(i=>parseCents(i.amount))))if(cents!==null)problems.push(t.chooseCredit(formatCurrency(Math.abs(cents),draft.currency)));
 if(invalid.length)problems.push(t.invalidItems(money(499)));
 if(total===null)problems.push(t.enterTotal);
 else if(items.every(i=>(parseCents(i.amount)??0)===0))problems.push(t.nothingOnIt);
 else if(difference!==0)problems.push((difference!>0?t.below:t.above)(formatCurrency(Math.abs(difference!),draft.currency)));
 for(const item of unfinished)problems.push(t.itemProblem(item.label.trim(),item.custom&&'error' in item.custom?item.custom.error:t.finishSplit));
 const empty=emptyTargets.filter(g=>!g.target.startsWith(`${CUSTOM}:`));
 if(empty.length)problems.push(t.nobodyShares(list(empty.map(g=>g.name))));
 if(!trip.families.some(f=>f.id===draft.payer))problems.push(t.choosePayer);
 if(!receiptDate(draft.date))problems.push(t.chooseDate);
 if(!draft.title.trim())problems.push(t.enterName);
 if(foreign&&draft.currency){
  if(rate===null)missingRate=problems.push(t.enterRate(draft.currency,tripCurrency))-1;
  // The server checks the converted amount against the same bounds. Checking here too means the
  // screen says what is wrong instead of the confirm failing after it is sent.
  else if(total!==null&&total!==0){
   const converted=convertCents(total,rate);
   const lines=items.map(i=>convertCents(parseCents(i.amount)??0,rate));
   if(!validCents.safeParse(converted).success||lines.some(v=>!validCents.safeParse(v).success))
    problems.push(t.tooLarge(formatCurrency(total,draft.currency),number(rate)));
   else if(converted===0)problems.push(t.roundsToNothing(formatCurrency(total,draft.currency),number(rate),tripCurrency));
  }
  // An exact amount inside a custom split is typed in the receipt's currency and is only part of
  // its item, so it is not covered by the one conversion that makes the items add up. Rather than
  // convert it on its own and let the rounding land somewhere nobody can see, say so plainly.
  if(items.some(i=>customOf(i)?.fixed.length||customOf(i)?.personFixed.length))
   problems.push(t.foreignCustom(draft.currency));
 }
 // What to offer for a difference. A line that cancels a credit is never offered; the items alone matching the total
 // means that either the full price was entered or the credit is none.
 const gap:'none'|'credit'|'deposit'|'choose'=!difference?'none':difference<0?'credit':!credits.length?'deposit':sum(goods)===total?'choose':'none';
 return {gap,canShare,unanswered:credits.filter(unanswered).map(i=>i.key),reviewed,total,difference,currency:draft.currency,foreign,rate,groups:[...groups.values()].sort((a,b)=>b.amount-a.amount),invalid,problems,missingRate,ready:problems.length===0};
}
/** Turns a reviewed draft into an expense with one line per item: split by its meal/activity, one family or person, everyone, or its custom split. */
export function expenseFromDraft(draft:ReceiptDraft,trip:Trip,receiptId:string,makeId:()=>string):ExpenseInput{
 const summary=reviewSummary(draft,trip);
 if(!summary.ready)throw new Error(summary.problems[0]);
 const items=withOnlyFamily(draft.items,trip),goods=items.filter(i=>!i.credit),credits=items.filter(i=>i.credit);
 // The ledger is kept in one currency. A receipt printed in another is checked above against its
 // OWN printed total, then converted here exactly once: the goods together, so that they add up to
 // the cent as on a receipt without a credit, and the credits with what is left to the total.
 const cents=(list:DraftItem[])=>list.map(item=>parseCents(item.amount)!),printed=cents(goods),printedGoods=printed.reduce((n,c)=>n+c,0);
 const total=summary.foreign?convertCents(summary.total!,summary.rate!):summary.total!;
 const amounts=summary.foreign?convertAmounts(printed,summary.rate!,convertCents(printedGoods,summary.rate!)):printed;
 const off=summary.foreign?convertCredits(printedGoods,cents(credits),summary.rate!):cents(credits);
 const splits=new Map(goods.map((item,i)=>[item,lineSplit(item,amounts[i],trip)]));
 const shared=credits.flatMap((item,i)=>item.target===CREDIT_SHARED?[{item,amount:off[i]}]:[]);
 const shares=shared.length?shareCredits(shared.map(s=>s.amount),borne([...splits.values()],trip)):[];
 const fixed=(amount:number,families:Split['fixed']):Split=>({amount,eventId:null,weights:[],fixed:families,personFixed:[]});
 credits.forEach((item,i)=>splits.set(item,item.target===CREDIT_PAYER?fixed(off[i],[{familyId:draft.payer,amount:off[i]}])
  :item.target===CREDIT_SHARED?fixed(off[i],shares[shared.findIndex(s=>s.item===item)]):lineSplit(item,off[i],trip)));
 const lines=items.map(item=>{const split=splits.get(item)!;return {id:makeId(),label:item.label.trim(),amount:split.amount,splits:[split]};});
 const entry=summary.foreign&&draft.currency?{currency:draft.currency,total:summary.total!,rate:summary.rate!}:undefined;
 // A receipt that was not read in EUR or USD needs a statement either way, or the server takes the command for an old app's.
 const read=trip.receipts.some(r=>r.id===receiptId&&receiptReading(r));
 return {id:makeId(),title:draft.title.trim(),date:draft.date,category:draft.category,total,payers:[{familyId:draft.payer,amount:total}],lines,notes:'',receiptIds:[receiptId],status:'posted',version:0,
  ...entryFields(entry),...(read&&!entry?{paid:null}:{})};
}
/** What every family but the payer would pay if a credit got this answer, or nothing while something else is missing. */
export function creditOutcome(draft:ReceiptDraft,trip:Trip,key:string,target:string):{name:string;amount:number}[]{
 const next={...draft,items:draft.items.map(i=>i.key===key?{...i,target,needsTarget:false}:i)};
 if(!reviewSummary(next,trip).ready)return [];
 try{
  const {total,payers,lines}=expenseFromDraft(next,trip,'',()=>'');
  const rows=allocateExpense({total,payers,splits:lines.flatMap(l=>l.splits)},trip.people);
  return trip.families.filter(f=>f.id!==draft.payer).map(f=>({name:f.name,amount:rows.reduce((n,r)=>n+(r.familyId===f.id?r.amount:0),0)})).filter(f=>f.amount);
 }catch{return [];}
}
