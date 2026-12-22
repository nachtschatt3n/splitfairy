import {allocateExpense} from '../../../packages/domain/src/accounting.js';
import {sameExpenseSplit,withPaidKept,type Command,type Trip} from '../../../packages/domain/src/model.js';
/** Items as this device shows them before the server has answered, and the queued change each one comes from. */
const sources=new WeakMap<object,string>();
/** The queued change an item on screen was built by, if any. Versions alone cannot tell: someone else's edit reaches the same number. */
export const builtBy=(item:unknown):string|undefined=>item&&typeof item==='object'?sources.get(item):undefined;
/** Marks a rebuilt item as coming from the same queued change as the one it was made from. */
export function builtLike<T extends object>(item:T,original:unknown):T{const source=builtBy(original);if(source)sources.set(item,source);return item;}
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
   const {rates,...settings}=command.value as Partial<Trip>;
   Object.assign(next,settings);sources.set(next,command.mutationId);
   // As on the server: only the rates sent change, and null removes one.
   if(rates)next.rates=Object.fromEntries(Object.entries({...next.rates,...rates}).filter(([,value])=>value!==null));
   continue;
  }
  const key=({family:'families',person:'people',event:'events',shopping:'shopping',gear:'gear',transport:'transport',stay:'stays',leg:'legs',expense:'expenses',payment:'payments'} as Record<string,string>)[command.entity];
  const list=((next as any)[key]??=[]) as any[],value=command.value as any,index=list.findIndex(row=>row.id===value.id);
  if(command.action==='delete'){if(index>=0)list.splice(index,1);continue;}
  const updated={...(command.entity==='expense'?withPaidKept(value,list[index]):value),version:(index>=0?list[index].version:0)+1};
  if(command.entity==='expense'){
   try{const old=list[index];updated.allocations=old&&sameExpenseSplit(old,value)?old.allocations??[]:value.status==='void'?[]:allocateExpense({total:value.total,payers:value.payers,splits:value.lines.flatMap((l:any)=>l.splits)},next.people);}catch{updated.allocations=[];}
  }
  sources.set(updated,command.mutationId);
  if(index<0)list.push(updated);else list[index]=updated;
 }
 return next;
}
