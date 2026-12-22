import {allocateExpense} from '../../../packages/domain/src/accounting.js';
import {sameExpenseSplit,type Command,type Expense,type Trip} from '../../../packages/domain/src/model.js';
import {fmt,fmtTime,weightLabel} from './common.js';
import {formatCurrency} from './currency.js';
import {restoredId,sameOrigin} from './restored.js';

/** One field of an item as people read it. Every field that can be edited has a row, so no difference goes unseen. */
export type Row=[label:string,text:string];
type Named={id:string;name?:string;title?:string};
const LISTS:Record<string,keyof Trip>={family:'families',person:'people',event:'events',shopping:'shopping',gear:'gear',transport:'transport',stay:'stays',leg:'legs',expense:'expenses',payment:'payments'};
const NOUNS:Record<Command['entity'],string>={family:'family',person:'person',event:'plan',shopping:'shopping item',gear:'packing item',transport:'car or flight',stay:'stay',leg:'travel leg',expense:'expense',payment:'repayment',trip:'trip settings'};
export const noun=(entity:Command['entity'])=>NOUNS[entity];
const has=(list:{id:string}[]|undefined,id:string|null|undefined)=>!!id&&!!list?.some(row=>row.id===id);
const name=(list:Named[]|undefined,id:string|null|undefined,none='')=>{
 if(!id)return none;
 const row=list?.find(item=>item.id===id);
 return row?.name??row?.title??'No longer on this trip';
};
const cap=(text:string|undefined)=>(text??'').replace(/^./,c=>c.toUpperCase());
const yes=(value:unknown)=>value?'Yes':'No';
const when=(date?:string,time?:string)=>[date?fmt(date):'',fmtTime(time)].filter(Boolean).join(' ');
const lines=(rows:string[])=>rows.join('\n');
const routeOf=(gear:any):string[]=>gear.route?.length?gear.route:gear.transportId?[gear.transportId]:[];
const linkedCost=(stay:any,trip:Trip)=>trip.expenses.find(e=>e.id===stay?.expenseId&&e.status==='posted');

/** Who carries what of a booking cost. An unchanged split keeps the recorded shares, as on the server. */
function costShares(cost:any,trip:Trip):Expense['allocations']{
 if(cost.allocations)return cost.allocations;
 const prior=trip.expenses.find(e=>e.id===cost.id);
 return prior&&sameExpenseSplit(prior,cost)?prior.allocations:allocateExpense({total:cost.total,payers:cost.payers,splits:cost.lines.flatMap((l:any)=>l.splits)},trip.people);
}
function costRows(stay:any,trip:Trip):Row[]{
 const cost=stay.bookingExpense?(stay.bookingExpense.status==='posted'?stay.bookingExpense:undefined):linkedCost(stay,trip);
 if(!cost)return [['Booking cost','None']];
 let shares:string;
 try{shares=lines(costShares(cost,trip).map(a=>`${a.personId?name(trip.people,a.personId):name(trip.families,a.familyId)} ${formatCurrency(a.amount,trip.currency)}`));}
 catch{shares='Cannot be worked out';}
 return [
  ['Booking cost',formatCurrency(cost.total,trip.currency)+(cost.entryCurrency?` (${formatCurrency(cost.entryTotal,cost.entryCurrency)} at ${cost.entryRate})`:'')],
  ['Booking paid by',lines(cost.payers.map((p:any)=>`${name(trip.families,p.familyId)} ${formatCurrency(p.amount,trip.currency)}`))],
  ['Booking shared by',shares],['Booking recorded as',cost.title],['Booking date',fmt(cost.date)],['Booking notes',cost.notes??''],
 ];
}

export function describeItem(entity:Command['entity'],v:any,trip:Trip):Row[]{
 const people=(rows:{id:string;weight:number}[]|undefined)=>lines((rows??[]).map(p=>`${name(trip.people,p.id)} (${weightLabel(p.weight)})`));
 switch(entity){
  case 'family':return [['Name',v.name],['Kind',v.solo?'On their own':'Family']];
  case 'person':return [['Name',v.name],['Belongs to',name(trip.families,v.familyId)],['Share of costs',weightLabel(v.weight)],['Email',v.email??'']];
  case 'event':return [['Title',v.title],['Type',cap(v.kind)],['Day',fmt(v.date)],['Time',fmtTime(v.time)],['Address',v.address??''],['Recipe link',v.recipeUrl??''],['Organized by',v.owner??''],['Notes',v.notes??''],['Who is joining',people(v.participants)]];
  case 'shopping':return [['Item',v.text],['For',name(trip.events,v.eventId,'General shopping')],['Who buys it',name(trip.families,v.buyerId,'Anyone')],['Bought',yes(v.done)],['Bought by',name(trip.families,v.boughtBy)]];
  case 'gear':return [['Item',v.text],['How many',String(v.quantity??1)],['Who brings it',name(trip.families,v.familyId,'Undecided')],['Travels in',routeOf(v).map(t=>name(trip.transport,t)).join(' → ')],['Note',v.note??''],['Packed',yes(v.packed)],['Who can see it',v.visibility==='family'?'Only that family':'Everyone on the trip']];
  case 'transport':return [['Name',v.name],['Type',cap(v.kind)],['Whose',name(trip.families,v.familyId,'Shared')],['Note',v.note??'']];
  case 'stay':return [['Name',v.name],['Address',v.address??''],['First night',fmt(v.from)],['Check-out day',fmt(v.to)],['Check-in time',fmtTime(v.checkIn)],['Check-out time',fmtTime(v.checkOut)],['Booking link',v.url??''],['Notes',v.note??''],
   ['Arrivals and departures',lines((v.schedule??[]).map((s:any)=>`${s.personId?name(trip.people,s.personId):name(trip.families,s.familyId)}: ${when(s.arriveDate,s.arriveTime)||'start'} to ${when(s.departDate,s.departTime)||'end'}`))],
   ['Who is staying',people(v.guests)],...costRows(v,trip)];
  case 'leg':return [['Car or flight',name(trip.transport,v.transportId)],['From',v.from],['To',v.to],['Leaves',when(v.departDate,v.departTime)],['Arrives',when(v.arriveDate,v.arriveTime)],['On board',lines((v.people??[]).map((p:string)=>name(trip.people,p)))],['Flight number',v.flightNo??''],['Note',v.note??'']];
  case 'expense':return [['Title',v.title],['Day',fmt(v.date)],['Total',formatCurrency(v.total,trip.currency)],['Status',v.status==='void'?'Voided':cap(v.status)]];
  case 'payment':return [['From',name(trip.families,v.from)],['To',name(trip.families,v.to)],['Amount',formatCurrency(v.amount,trip.currency)],['Day',fmt(v.date)]];
  // A trip edit carries only the settings it changes.
  case 'trip':return ([
   ['name','Name',v.name],['start','First day',fmt(v.start??'')],['end','Last day',fmt(v.end??'')],['theme','Look',cap(v.theme??'classic')],
   ['foreignRate','Exchange rate',v.foreignRate?String(v.foreignRate):'Not set'],['archived','Archived',yes(v.archived)],['reminders','Weekly settle-up reminders',yes(v.reminders)],
  ] as [string,string,string][]).filter(([key])=>key in v).map(([,label,text])=>[label,text]);
 }
}

/** Links to things removed meanwhile cannot be saved. The server drops them from its own items the same way. */
function withoutRemoved(entity:Command['entity'],value:any,trip:Trip):any{
 const v=structuredClone(value),family=(id:string|null|undefined)=>has(trip.families,id)?id:null,person=(p:{id:string})=>has(trip.people,p.id);
 if(entity==='shopping')Object.assign(v,{eventId:has(trip.events,v.eventId)?v.eventId:null,buyerId:family(v.buyerId),boughtBy:family(v.boughtBy)});
 if(entity==='transport')v.familyId=family(v.familyId);
 if(entity==='gear'){const route=routeOf(v).filter(t=>has(trip.transport,t));Object.assign(v,{familyId:family(v.familyId),route,transportId:route[0]??null});}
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
 if(linked?.receiptIds.length)return 'The booking cost now comes from a receipt. Change it under Expenses, then enter the other details again.';
 if(cost.status==='void'){
  v.expenseId=null;
  if(linked){const {allocations:_a,authorId:_b,...rest}=linked;v.bookingExpense={...rest,status:'void'};}
  else delete v.bookingExpense;
  return;
 }
 const prior=trip.expenses.find(e=>e.id===cost.id);
 if(!linked&&prior?.status==='posted')return 'The booking cost is now a separate expense. Change it under Expenses, then enter the other details again.';
 v.bookingExpense={...cost,id:linked?.id??(prior?newId:cost.id),version:linked?.version??0,receiptIds:[]};
 v.expenseId=v.bookingExpense.id;
 if(v.bookingExpense.payers.some((p:any)=>!has(trip.families,p.familyId)))return 'The family that paid the booking is no longer on this trip.';
 try{costShares(v.bookingExpense,trip);}catch{return 'Someone sharing the booking cost is no longer on this trip.';}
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
  const now:any={name:trip.name,start:trip.start,end:trip.end,theme:trip.theme??'classic',foreignRate:trip.foreignRate??null,archived:trip.archived,reminders:!trip.remindersOff};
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
 if(entity==='person'&&!has(trip.families,next.familyId)||entity==='gear'&&next.visibility==='family'&&!next.familyId)blocked='The family it belongs to is no longer on this trip.';
 if(entity==='payment'&&!(has(trip.families,next.from)&&has(trip.families,next.to)))blocked='A family in this repayment is no longer on this trip.';
 if(entity==='leg'&&!has(trip.transport,next.transportId))blocked='The car or flight is no longer on this trip.';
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
