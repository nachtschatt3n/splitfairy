import {allocateExpense} from '../../../packages/domain/src/accounting.js';
import {rememberBoth,similar} from '../../../packages/domain/src/duplicates.js';
import {photoOf,removePhotos} from '../../../packages/domain/src/trip-picture.js';
import {sameExpenseSplit,withPaidKept,type Command,type Expense,type Trip} from '../../../packages/domain/src/model.js';
/** Items as this device shows them before the server has answered, and the queued change each one comes from. */
const sources=new WeakMap<object,string>();
/** The queued change an item on screen was built by, if any. Versions alone cannot tell: someone else's edit reaches the same number. */
export const builtBy=(item:unknown):string|undefined=>item&&typeof item==='object'?sources.get(item):undefined;
/** Marks a rebuilt item as coming from the same queued change as the one it was made from. */
export function builtLike<T extends object>(item:T,original:unknown):T{const source=builtBy(original);if(source)sources.set(item,source);return item;}
/** What an answer about two expenses does here. A stay or a private Wise link of the voided one moves only on the server. */
function answer(next:Trip,{mutationId,value,pair}:Command){
 const kept=next.expenses.find(e=>e.id===(value as Partial<Expense>|null)?.id),other=next.expenses.find(e=>e.id===pair?.id);
 // Without both of them posted there is nothing to answer: the server has done it already, or will refuse it.
 if(!pair||!kept||!other||kept===other||kept.status!=='posted'||other.status!=='posted')return;
 if(pair.answer==='both'){rememberBoth(next,kept,other);return;}
 const store=(old:Expense,over:Partial<Expense>)=>{const updated={...old,...over,version:old.version+1};sources.set(updated,mutationId);next.expenses[next.expenses.indexOf(old)]=updated;};
 store(other,{status:'void'});
 if(pair.answer==='merge')store(kept,{notes:(value as Partial<Expense>).notes??kept.notes,receiptIds:[...new Set([...kept.receiptIds,...other.receiptIds])]});
}
/**
 * The settings a change of the trip touches, as the trip has them now. The trip is one record with one version, which every
 * change raises, also this device's own. Comparing these instead tells whether anybody changed the same settings.
 */
export function touched(trip:Trip,change:unknown):string{
 const {rates,reminders,...rest}=(change??{}) as Record<string,unknown>,now=trip as unknown as Record<string,unknown>;
 return JSON.stringify([
  // As the server stores a name.
  Object.keys(rest).sort().map(key=>[key,key==='name'?trip.name.trim().slice(0,160):now[key]??null]),
  Object.keys(rates??{}).sort().map(currency=>[currency,(trip.rates as Record<string,number>|undefined)?.[currency]??null]),
  reminders===undefined?null:!trip.remindersOff,
 ]);
}
export function overlay(trip:Trip,commands:Command[]):Trip{
 const next:Trip=structuredClone(trip);
 const changes=commands.flatMap((cmd):Command[]=>{
  if(cmd.entity!=='stay'||cmd.action!=='save')return [cmd];
  const {bookingExpense,...stay}=cmd.value as Record<string,unknown>;
  if(!bookingExpense)return [cmd];
  const expense=bookingExpense as {version:number};
  return [{...cmd,entity:'expense',value:expense,expectedVersion:expense.version},{...cmd,value:stay}];
 });
 for(const command of changes){
  if(command.entity==='trip'){
   if(command.action!=='save')continue;
   const {rates,reminders,...settings}=command.value as Partial<Trip>&{reminders?:boolean};
   Object.assign(next,settings);if(next.normalSplit==='families')delete next.normalSplit;if(typeof reminders==='boolean')next.remindersOff=!reminders;sources.set(next,command.mutationId);
   // As on the server: only the rates sent change, and null removes one.
   if(rates)next.rates=Object.fromEntries(Object.entries({...next.rates,...rates}).filter(([,value])=>value!==null));
   continue;
  }
  if(command.action==='resolve'){answer(next,command);continue;}
  const key=({family:'families',person:'people',event:'events',shopping:'shopping',gear:'gear',transport:'transport',stay:'stays',leg:'legs',expense:'expenses',payment:'payments'} as Record<string,string>)[command.entity];
  const list=((next as any)[key]??=[]) as any[],value=command.value as any,index=list.findIndex(row=>row.id===value.id);
  if(command.action==='delete'){
   if(index>=0)list.splice(index,1);
   if(command.entity==='stay'||command.entity==='event')removePhotos(next,photoOf(value.id));
   continue;
  }
  const updated={...(command.entity==='expense'?withPaidKept(value,list[index]):value),version:(index>=0?list[index].version:0)+1};
  if(command.entity==='expense'){
   // Editing somebody else's expense does not make it one's own.
   if(list[index]?.authorId)updated.authorId=list[index].authorId;
   try{const old=list[index];updated.allocations=old&&sameExpenseSplit(old,value)?old.allocations??[]:value.status==='void'?[]:allocateExpense({total:value.total,payers:value.payers,splits:value.lines.flatMap((l:any)=>l.splits)},next.people);}catch{updated.allocations=[];}
  }
  sources.set(updated,command.mutationId);
  if(index<0)list.push(updated);else list[index]=updated;
  // "Two payments: save". As on the server, only what is still as it was shown is remembered.
  for(const {id,date,total} of command.notDuplicateOf??[]){
   const other=next.expenses.find(e=>e.id===id);
   if(other&&other.date===date&&other.total===total&&similar(next,updated,other))rememberBoth(next,updated,other);
  }
 }
 return next;
}
