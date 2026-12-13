import {allocateExpense} from '../../../packages/domain/src/accounting.js';
import {sameExpenseSplit,type Command,type Trip} from '../../../packages/domain/src/model.js';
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
  if(command.entity==='trip'){if(command.action==='save')Object.assign(next,command.value);continue;}
  const key=({family:'families',person:'people',event:'events',shopping:'shopping',gear:'gear',transport:'transport',stay:'stays',leg:'legs',expense:'expenses',payment:'payments'} as Record<string,string>)[command.entity];
  const list=((next as any)[key]??=[]) as any[],value=command.value as any,index=list.findIndex(row=>row.id===value.id);
  if(command.action==='delete'){if(index>=0)list.splice(index,1);continue;}
  const updated={...value,version:(index>=0?list[index].version:0)+1};
  if(command.entity==='expense'){
   try{const old=list[index];updated.allocations=old&&sameExpenseSplit(old,value)?old.allocations??[]:value.status==='void'?[]:allocateExpense({total:value.total,payers:value.payers,splits:value.lines.flatMap((l:any)=>l.splits)},next.people);}catch{updated.allocations=[];}
  }
  if(index<0)list.push(updated);else list[index]=updated;
 }
 return next;
}
