import {balances,settle,type Transfer} from './accounting.js';
import type {Trip} from './model.js';

export type SettleStatus={valid:boolean;optimal:boolean;open:boolean;ended:boolean;overdueDays:number;transfers:Transfer[];balances:Record<string,number>;owed:number|null};
const dayNumber=(iso:string)=>Math.floor(Date.parse(`${iso}T00:00:00Z`)/86_400_000);
const cents=(n:number)=>Number.isSafeInteger(n)&&Math.abs(n)<=100_000_000;

/** Invalid records must never be reported as settled or used to send payment instructions. */
export function settleStatus(trip:Pick<Trip,'families'|'expenses'|'payments'|'end'>,today:string):SettleStatus{
 const ended=!!trip.end&&trip.end<today;
 try{
  const ids=trip.families.map(f=>f.id),known=new Set(ids);
  if(ids.length!==known.size||ids.some(id=>!id))throw new Error('Invalid families');
  const posted=trip.expenses.filter(e=>e.status==='posted');
  for(const expense of trip.expenses){
   if(!['posted','draft','void'].includes(expense.status))throw new Error('Invalid status');
   if(expense.status!=='posted')continue;
   if(!cents(expense.total)||!expense.payers.length||
    [...expense.payers,...expense.allocations].some(a=>!cents(a.amount)||!known.has(a.familyId)))throw new Error('Invalid expense');
  }
  if(trip.payments.some(p=>!known.has(p.from)||!known.has(p.to)))throw new Error('Invalid repayment');
  const b=balances(ids,posted,trip.payments);
  const {transfers,optimal}=settle(b),open=transfers.length>0;
  return {valid:true,optimal,open,ended,overdueDays:open&&ended?dayNumber(today)-dayNumber(trip.end):0,transfers,balances:b,owed:transfers.reduce((n,t)=>n+t.amount,0)};
 }catch{
  return {valid:false,optimal:false,open:true,ended,overdueDays:0,transfers:[],balances:{},owed:null};
 }
}
