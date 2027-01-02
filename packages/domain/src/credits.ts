import {splitWeighted} from './accounting.js';
import {CodedError} from './errors.js';
import {convertCents,type Allocation,type Expense,type ExpenseInput} from './model.js';
/** Rewards, gift cards and the like on a receipt: how their cents are found, and whose they are after posting. */
type Fixed={familyId:string;amount:number}[];

/** Credits in the trip currency. The goods are converted first, exactly as on a receipt without a credit, and the credits
 *  get what is left to the converted total, one after the other. So a credit never moves a cent of the goods. */
export function convertCredits(goods:number,credits:number[],factor:number):number[]{
 let printed=goods,before=convertCents(goods,factor);
 return credits.map(credit=>{
  printed+=credit;
  const after=convertCents(printed,factor),amount=after-before;
  before=after;return amount;
 });
}
/** What each family bears of the goods, without those that bear nothing. */
export function bearing(families:{id:string}[],goods:Allocation[]):[familyId:string,cents:number][]{
 const sums=new Map(families.map(f=>[f.id,0]));
 for(const {familyId,amount} of goods)sums.set(familyId,(sums.get(familyId)??0)+amount);
 return [...sums].filter(([,cents])=>cents>0);
}
/** Divides credits for everyone in proportion to what each family bears. A later one goes by what the earlier ones left,
 *  so that together they never give a family more than it bears while the goods still cover them. */
export function shareCredits(amounts:number[],borne:[familyId:string,cents:number][]):Fixed[]{
 let left=borne;
 return amounts.map(amount=>{
  if(!amount)return [];
  const open=left.filter(([,cents])=>cents>0),base=open.length?open:borne;
  if(!base.length)throw new CodedError('SPLIT_NO_WEIGHT');
  // Weights go up to 100; dividing by a power of ten keeps the cents exact.
  const scale=10**String(Math.max(...base.map(([,cents])=>cents))).length;
  const shares=splitWeighted(amount,base.map(([id,cents])=>({id,weight:cents/scale})));
  left=left.map(([id,cents])=>[id,cents+(shares[id]??0)]);
  return base.map(([familyId])=>({familyId,amount:shares[familyId]})).filter(f=>f.amount);
 });
}
/** Who paid, by family. When a credit covered everything, that is the family with an amount of zero. */
const paying=(payers:unknown):string[]=>{
 const rows=(Array.isArray(payers)?payers:[]) as {familyId:string;amount:number}[],real=rows.filter(p=>p?.amount);
 return [...new Set((real.length?real:rows).map(p=>p?.familyId))].sort();
};
/** The family whose credit stands in the way of `payers` as the new payers of a receipt expense, if there is one. A
 *  payer's credit belongs to whoever paid, and moving it would recalculate every other line with today's people. */
export function payerCredit(expense:Pick<Expense,'receiptIds'|'payers'|'lines'|'total'>,payers:ExpenseInput['payers']):string|undefined{
 const before=paying(expense.payers);
 if(!expense.receiptIds?.length||before.join()===paying(payers).join())return;
 // A discount goes along with the items it belongs to. It is not a credit, even if one family carries all of them.
 const goods=expense.total<0||expense.lines.some(line=>line.whole&&line.amount>0),discount=(line:Expense['lines'][number])=>!!line.whole&&goods;
 return before.find(id=>expense.lines.some(line=>line.amount<0&&!discount(line)&&line.splits.every(split=>
  (split.fixed??[]).reduce((n,f)=>n+(f.familyId===id?f.amount:0),0)===split.amount)));
}
