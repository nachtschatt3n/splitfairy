import {allocateExpense} from '../../../packages/domain/src/accounting.js';
import {entryOf,isExtra,normalSplit,PAID_CURRENCIES,sameExpenseSplit,withPaidKept,type Command,type Expense,type ExtraCurrency,type PaidCurrency,type Trip} from '../../../packages/domain/src/model.js';
import {fmt,fmtTime,number,weightLabel} from './common.js';
import {formatCurrency} from './currency.js';
import {t as common} from './i18n/common.js';
import {t as spend} from './i18n/expenses.js';
import {t} from './i18n/conflicts.js';
import {readingOf} from './receipt-draft.js';
import {restoredId,sameOrigin} from './restored.js';
import {describeSplit} from './split.js';

/** One field of an item as people read it. Every field that can be edited has a row, so no difference goes unseen. */
export type Row=[label:string,text:string];
type Named={id:string;name?:string;title?:string};
const LISTS:Record<string,keyof Trip>={family:'families',person:'people',event:'events',shopping:'shopping',gear:'gear',transport:'transport',stay:'stays',leg:'legs',expense:'expenses',payment:'payments'};
const has=(list:{id:string}[]|undefined,id:string|null|undefined)=>!!id&&!!list?.some(row=>row.id===id);
const name=(list:Named[]|undefined,id:string|null|undefined,none='')=>{
 if(!id)return none;
 const row=list?.find(item=>item.id===id);
 return row?.name??row?.title??t.gone;
};
/** The word for a stored value. One this version does not know is shown as it is. */
const word=(words:Record<string,string>,value:string|undefined)=>words[value??'']??(value??'').replace(/^./,c=>c.toUpperCase());
const yes=(value:unknown)=>value?t.yes:t.no;
const when=(date?:string,time?:string)=>[date?fmt(date):'',fmtTime(time)].filter(Boolean).join(' ');
const lines=(rows:string[])=>rows.join('\n');
const routeOf=(gear:any):string[]=>gear.route?.length?gear.route:gear.transportId?[gear.transportId]:[];
const linkedCost=(stay:any,trip:Trip)=>trip.expenses.find(e=>e.id===stay?.expenseId&&e.status==='posted');

/** What each person or family carries. The parts of one share, such as an equal part and an adjustment, are added up. */
function shareTexts(rows:Expense['allocations'],trip:Trip,amount:(cents:number)=>string){
 const sums=new Map<string,{of:string;cents:number}>();
 for(const a of rows){
  const key=a.personId?`person:${a.personId}`:`family:${a.familyId}`,sum=sums.get(key);
  if(sum)sum.cents+=a.amount;else sums.set(key,{of:a.personId?name(trip.people,a.personId):name(trip.families,a.familyId),cents:a.amount});
 }
 return [...sums.values()].map(({of,cents})=>`${of} ${amount(cents)}`);
}
/** For shares that cannot be worked out, for example because somebody left the trip: the amounts that were typed, whoever they are for. */
function typedShares(splits:Partial<Expense['lines'][number]['splits'][number]>[],trip:Trip,amount:(cents:number)=>string){
 const typed=splits.flatMap(s=>[...(s.personFixed??[]),...(s.fixed??[]).map(f=>({...f,personId:null}))]) as Expense['allocations'];
 return typed.length?`${t.unknownShares} (${shareTexts(typed,trip,amount).join(', ')})`:t.unknownShares;
}
/** Who carries what of a booking cost. An unchanged split keeps the recorded shares, as on the server. */
function costShares(cost:any,trip:Trip):Expense['allocations']{
 if(cost.allocations)return cost.allocations;
 const prior=trip.expenses.find(e=>e.id===cost.id);
 return prior&&sameExpenseSplit(prior,cost)?prior.allocations:allocateExpense({total:cost.total,payers:cost.payers,splits:cost.lines.flatMap((l:any)=>l.splits)},trip.people);
}
function costRows(stay:any,trip:Trip):Row[]{
 const sent=stay.bookingExpense?(stay.bookingExpense.status==='posted'?stay.bookingExpense:undefined):linkedCost(stay,trip);
 if(!sent)return [[t.booking.cost,t.nothing]];
 const cost:any=withPaidKept(sent,trip.expenses.find(e=>e.id===sent.id)),paid=entryOf(cost);
 const inTrip=(cents:number)=>formatCurrency(cents,trip.currency);let shares:string;
 try{shares=lines(shareTexts(costShares(cost,trip),trip,inTrip));}
 catch{shares=typedShares((cost.lines??[]).flatMap((l:any)=>l.splits??[]),trip,inTrip);}
 return [
  [t.booking.cost,paid?t.convertedFrom(formatCurrency(cost.total,trip.currency),formatCurrency(paid.total,paid.currency),number(paid.rate)):formatCurrency(cost.total,trip.currency)],
  [t.booking.paidBy,lines(cost.payers.map((p:any)=>`${name(trip.families,p.familyId)} ${formatCurrency(p.amount,trip.currency)}`))],
  [t.booking.sharedBy,shares],[t.booking.title,cost.title],[t.booking.date,fmt(cost.date)],[t.booking.notes,cost.notes??''],
 ];
}

export function describeItem(entity:Command['entity'],v:any,trip:Trip):Row[]{
 const people=(rows:{id:string;weight:number}[]|undefined)=>lines((rows??[]).map(p=>`${name(trip.people,p.id)} (${weightLabel(p.weight)})`));
 switch(entity){
  case 'family':return [[common.name,v.name],[t.kind,v.solo?t.onTheirOwn:t.family]];
  case 'person':return [[common.name,v.name],[t.belongsTo,name(trip.families,v.familyId)],[t.shareOfCosts,weightLabel(v.weight)],[t.email,v.email??'']];
  case 'event':return [[t.title,v.title],[t.type,word(t.eventKinds,v.kind)],[t.day,fmt(v.date)],[t.time,fmtTime(v.time)],[t.address,v.address??''],[t.recipe,v.recipeUrl??''],[t.organizedBy,v.owner??''],[t.notes,v.notes??''],[t.joining,people(v.participants)]];
  case 'shopping':return [[t.item,v.text],[t.for,name(trip.events,v.eventId,t.generalShopping)],[t.buyer,name(trip.families,v.buyerId,t.anyone)],[t.bought,yes(v.done)],[t.boughtBy,name(trip.families,v.boughtBy)]];
  case 'gear':return [[t.item,v.text],[t.quantity,String(v.quantity??1)],[t.bringer,name(trip.families,v.familyId,t.undecided)],[t.travelsIn,routeOf(v).map(id=>name(trip.transport,id)).join(' → ')],[t.note,v.note??''],[t.packed,yes(v.packed)],[t.visibleTo,v.visibility==='family'?t.onlyFamily:t.everyoneOnTrip]];
  case 'transport':return [[common.name,v.name],[t.type,word(t.transportKinds,v.kind)],[t.whose,name(trip.families,v.familyId,t.shared)],[t.note,v.note??'']];
  case 'stay':return [[common.name,v.name],[t.address,v.address??''],[t.firstNight,fmt(v.from)],[t.checkOutDay,fmt(v.to)],[t.checkIn,fmtTime(v.checkIn)],[t.checkOut,fmtTime(v.checkOut)],[t.bookingLink,v.url??''],[t.notes,v.note??''],
   [t.schedule,lines((v.schedule??[]).map((s:any)=>t.stays(s.personId?name(trip.people,s.personId):name(trip.families,s.familyId),when(s.arriveDate,s.arriveTime),when(s.departDate,s.departTime))))],
   [t.staying,people(v.guests)],...costRows(v,trip)];
  case 'leg':return [[t.carOrFlight,name(trip.transport,v.transportId)],[t.from,v.from],[t.to,v.to],[t.leaves,when(v.departDate,v.departTime)],[t.arrives,when(v.arriveDate,v.arriveTime)],[t.onBoard,lines((v.people??[]).map((p:string)=>name(trip.people,p)))],[t.flightNumber,v.flightNo??''],[t.note,v.note??'']];
  case 'expense':return [[t.title,v.title],[t.day,fmt(v.date)],[t.total,formatCurrency(v.total,trip.currency)],[t.status,word(t.statuses,v.status)]];
  case 'payment':return [[t.payer,name(trip.families,v.from)],[t.payee,name(trip.families,v.to)],[t.amount,formatCurrency(v.amount,trip.currency)],[t.day,fmt(v.date)]];
  // A trip edit carries only the settings it changes.
  case 'trip':return ([
   ['name',common.name,v.name],['start',t.firstDay,fmt(v.start??'')],['end',t.lastDay,fmt(v.end??'')],['theme',t.look,word(Object.fromEntries(Object.entries(common.themes).map(([id,[label]])=>[id,label])),v.theme??'classic')],
   ['normalSplit',t.normalSplit,common.normalSplits[normalSplit(v)]],['foreignRate',t.exchangeRate,v.foreignRate?number(v.foreignRate):t.notSet],['archived',t.archive,yes(v.archived)],['reminders',t.reminders,yes(v.reminders)],
  ] as [string,string,string][]).filter(([key])=>key in v).map(([,label,text]):Row=>[label,text])
   .concat(PAID_CURRENCIES.filter(c=>isExtra(c)&&c in (v.rates??{})).map((c):Row=>[t.rateOf(c),v.rates[c]?number(v.rates[c]):t.notSet]));
 }
}

/** What each person or family carries of one item. */
function itemShares(line:Expense['lines'][number],trip:Trip,amount:(cents:unknown)=>string){
 try{
  return shareTexts(allocateExpense({total:line.amount,payers:[{familyId:'-',amount:line.amount}],splits:line.splits},trip.people),trip,amount).join(', ');
 }catch{return typedShares(line.splits,trip,amount);}
}
/** Everything a queued expense says, by the name of its field. Amounts are in the trip's currency unless they were paid in another. */
export function describeExpense(v:any,trip:Trip):Record<string,Row>{
 const paid=entryOf(v),amount=(cents:unknown,currency:PaidCurrency|undefined=trip.currency)=>Number.isSafeInteger(cents)?formatCurrency(cents as number,currency):'';
 const items:Expense['lines']=v.lines??[];
 return {
  title:[t.title,v.title??''],date:[t.day,fmt(v.date??'')],category:[spend.category,word(spend.categories,v.category)],total:[t.total,amount(v.total)],
  entryCurrency:[spend.paidIn,paid?.currency??trip.currency??'EUR'],entryTotal:[t.paidAmount,paid?amount(paid.total,paid.currency):amount(v.total)],entryRate:[t.exchangeRate,paid?number(paid.rate):''],
  payers:[spend.paidBy,lines((v.payers??[]).map((p:any)=>`${name(trip.families,p.familyId)} ${amount(p.amount)}`))],
  lines:[t.items,lines(items.map(line=>`${line.label} ${amount(line.amount)} · ${describeSplit(trip,{...v,lines:[line]})} · ${itemShares(line,trip,amount)}`))],
  notes:[t.notes,v.notes??''],
  receiptIds:[t.receipts,(v.receiptIds??[]).map((id:string)=>{const r=trip.receipts.find(r=>r.id===id),read=r&&readingOf(r,trip);return read?[r.merchant||spend.receiptPhoto,read.total===null?'':formatCurrency(read.total,read.currency)].filter(Boolean).join(' '):t.gone;}).join(', ')],
  status:[t.status,word(t.statuses,v.status)],
 };
}

/** Links to things removed meanwhile cannot be saved. The server drops them from its own items the same way. */
function withoutRemoved(entity:Command['entity'],value:any,trip:Trip):any{
 const v=structuredClone(value),family=(id:string|null|undefined)=>has(trip.families,id)?id:null,person=(p:{id:string})=>has(trip.people,p.id);
 if(entity==='shopping')Object.assign(v,{eventId:has(trip.events,v.eventId)?v.eventId:null,buyerId:family(v.buyerId),boughtBy:family(v.boughtBy)});
 if(entity==='transport')v.familyId=family(v.familyId);
 if(entity==='gear'){const route=routeOf(v).filter(id=>has(trip.transport,id));Object.assign(v,{familyId:family(v.familyId),route,transportId:route[0]??null});}
 if(entity==='event')v.participants=(v.participants??[]).filter(person);
 if(entity==='leg')v.people=(v.people??[]).filter((id:string)=>person({id}));
 if(entity==='stay')Object.assign(v,{guests:(v.guests??[]).filter(person),schedule:(v.schedule??[]).filter((s:any)=>s.personId?person({id:s.personId}):has(trip.families,s.familyId))});
 return v;
}

/**
 * A stay may carry its booking cost, which is an expense with a version of its own. Point it at the
 * cost the stay has now, so the comparison shows the money that would change and nothing is booked twice.
 */
function rebaseCost(v:any,current:any,trip:Trip,newId:string):string|undefined{
 const cost=v.bookingExpense,linked=linkedCost(current,trip);
 if(!cost){
  // The edit did not touch the money, so the link stays as the server has it.
  v.expenseId=current?current.expenseId??null:trip.expenses.some(e=>e.id===v.expenseId&&e.status==='posted')?v.expenseId:null;
  return;
 }
 if(linked?.receiptIds.length)return t.costFromReceipt;
 if(cost.status==='void'){
  v.expenseId=null;
  if(linked){const {allocations:_a,authorId:_b,...rest}=linked;v.bookingExpense={...rest,status:'void'};}
  else delete v.bookingExpense;
  return;
 }
 const prior=trip.expenses.find(e=>e.id===cost.id);
 if(!linked&&prior?.status==='posted')return t.costSeparate;
 v.bookingExpense={...cost,id:linked?.id??(prior?newId:cost.id),version:linked?.version??0,receiptIds:[]};
 v.expenseId=v.bookingExpense.id;
 // From before the cost was restated in this currency, or from a version that does not know it: as for any other expense.
 if(linked?.paid&&cost.paid===undefined&&!cost.entryCurrency&&cost.total!==linked.total)return t.paidUnknown(linked.paid.currency);
 if(v.bookingExpense.payers.some((p:any)=>!has(trip.families,p.familyId)))return t.costPayerGone;
 try{costShares(v.bookingExpense,trip);}catch{return t.costSharerGone;}
}

export type Proposal={
 /** The item as the server last sent it; null when it is not there (any more). */
 current:any|null;
 /** What saving would store; null when the queued change removes the item. */
 next:any|null;
 /** The version the comparison was made against. The server refuses the change if it has moved on again. */
 expectedVersion:number;
 /** Why this change cannot be sent again as it is. */
 blocked?:string;
 /** The item was removed and added again since: `current` is the new one, under another ID. */
 restored?:boolean;
 /** Some links in the queued change pointed at things that were removed. */
 trimmed?:boolean;
};
/** A refused change, restated against the server's copy of the trip. Null where only re-entering makes sense. */
export function propose(command:Command,trip:Trip,newId:string):Proposal|null{
 const {entity,action}=command,value=command.value as any;
 if(entity==='trip'){
  const now:any={name:trip.name,start:trip.start,end:trip.end,theme:trip.theme??'classic',normalSplit:normalSplit(trip),foreignRate:trip.foreignRate??null,archived:trip.archived,reminders:!trip.remindersOff};
  if(value.rates)now.rates=Object.fromEntries(Object.keys(value.rates).map(c=>[c,trip.rates?.[c as ExtraCurrency]??null]));
  return {current:Object.fromEntries(Object.keys(value).filter(key=>key in now).map(key=>[key,now[key]])),next:value,expectedVersion:trip.version};
 }
 const list=(trip[LISTS[entity]]??[]) as any[],id=String(value?.id),exact=list.find(row=>row.id===id);
 const current=exact??list.find(row=>sameOrigin(row.id,id))??null,expectedVersion=current?.version??0,restored=!exact&&!!current;
 if(action==='delete')return {current,next:null,expectedVersion,restored};
 if(entity==='expense'){
  // Posted expenses have their own review. Voiding applies to the expense as it now stands.
  if(value.status!=='void'||!current)return null;
  const {allocations:_a,authorId:_b,...rest}=current;
  return {current,next:{...rest,status:'void'},expectedVersion};
 }
 const next=withoutRemoved(entity,value,trip);
 let blocked=entity==='stay'?rebaseCost(next,current,trip,newId):undefined;
 if(entity==='person'&&!has(trip.families,next.familyId)||entity==='gear'&&next.visibility==='family'&&!next.familyId)blocked=t.familyGone;
 if(entity==='payment'&&!(has(trip.families,next.from)&&has(trip.families,next.to)))blocked=t.repaymentFamilyGone;
 if(entity==='leg'&&!has(trip.transport,next.transportId))blocked=t.transportGone;
 // Never the old ID again: there its versions would restart, and match changes made to the removed item.
 next.id=current?.id??restoredId(id,newId);next.version=expectedVersion;
 const links=(v:any)=>JSON.stringify([v.eventId??null,v.buyerId??null,v.boughtBy??null,v.familyId??null,entity==='gear'?routeOf(v):null,v.participants??[],v.people??[],v.guests??[],v.schedule??[]]);
 return {current,next,expectedVersion,blocked,restored,trimmed:links(value)!==links(next)};
}

export type Difference={label:string;before:string;after:string};
export function differences(entity:Command['entity'],{current,next}:Proposal,trip:Trip):Difference[]{
 const before=new Map(current?describeItem(entity,current,trip):[]),after=new Map(next?describeItem(entity,next,trip):[]);
 return [...new Set([...before.keys(),...after.keys()])].map(label=>({label,before:before.get(label)??'',after:after.get(label)??''})).filter(d=>d.before!==d.after);
}
