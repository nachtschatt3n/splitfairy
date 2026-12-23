import type {ExpenseInput} from '../../../packages/domain/src/model.js';
import {uid,type Save,type SaveOptions} from './common.js';
import {newItem} from './new-item.js';

type Value={expenseId:string|null;bookingExpense?:ExpenseInput};

/**
 * One stay that a form adds, however often it is sent (new-item.ts). Its cost is an expense with an ID and a version
 * of its own, so each try is built on what the form has stored before: a posted cost is edited or voided, and one that
 * comes after a voided one is another expense.
 */
export function newStay(){
 let costId=uid();
 const build=(value:Value,stored:Value|null):Value=>{
  const prior=stored?.bookingExpense,there=prior?.status==='posted'?prior:null,cost=value.bookingExpense;
  if(prior?.status==='void'&&prior.id===costId)costId=uid();
  if(cost)return {...value,expenseId:costId,bookingExpense:{...cost,id:costId,version:there?there.version+1:0}};
  return {...value,expenseId:null,bookingExpense:there?{...there,status:'void',version:there.version+1}:undefined};
 };
 // After a lost answer nobody knows which of two tries was stored. Both must leave the same behind for the cost: a posted
 // one, a voided one or none. If the new one differs in that, it takes over the cost of the earlier try for this step.
 const item=newItem('stay',(wanted,earlier)=>{
  const {expenseId,bookingExpense}=earlier as Value;
  return (wanted as Value).bookingExpense?.status===bookingExpense?.status?wanted:{...wanted,expenseId,bookingExpense};
 });
 return {save:(save:Save,value:Value,opts?:SaveOptions)=>item.save(save,stored=>build(value,stored as Value|null),opts)};
}
