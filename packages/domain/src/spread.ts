import {allocateExpense} from './accounting.js';
import {CodedError} from './errors.js';
import type {Expense,ExpenseInput,Split} from './model.js';
/** One split for many items (decision 021): the amount is divided once, as for an expense typed by hand, and then spread over the items. */
type Person={id:string;familyId:string};
type Whole=Pick<Split,'amount'|'weights'|'fixed'|'personFixed'>;

/** `amount` in proportion to `parts`, which are cents that all run one way. Leftover cents go to the largest remainders, then in order. */
export function apportion(amount:number,parts:number[]):number[]{
 const sum=parts.reduce((n,p)=>n+BigInt(Math.abs(p)),0n);
 if(!sum){if(amount)throw new CodedError('SPLIT_NO_WEIGHT');return parts.map(()=>0);}
 const rows=parts.map((part,index)=>{const product=BigInt(Math.abs(amount))*BigInt(Math.abs(part));return {index,cents:Number(product/sum),left:product%sum};});
 const open=Math.abs(amount)-rows.reduce((n,r)=>n+r.cents,0);
 for(const row of [...rows].sort((a,b)=>a.left===b.left?a.index-b.index:a.left>b.left?-1:1).slice(0,open))row.cents++;
 return rows.map(r=>r.cents?Math.sign(amount)*r.cents:0);
}
/** What everybody owes, one row for each person and for each family without a person. */
function owed(splits:Whole[],people:Person[]){
 const total=splits.reduce((n,s)=>n+s.amount,0),rows=new Map<string,{personId:string|null;familyId:string;amount:number}>();
 for(const row of allocateExpense({total,payers:[{familyId:'-',amount:total}],splits},people)){
  const key=JSON.stringify([row.personId,row.personId?'':row.familyId]),known=rows.get(key);
  if(known)known.amount+=row.amount;else rows.set(key,{...row});
 }
 return rows;
}
/** The part of each item, as fixed amounts. They add up to the item, have its sign, and together give everybody exactly what `whole` says. */
export function spread(amounts:number[],whole:Whole,people:Person[]):Pick<Split,'fixed'|'personFixed'>[]{
 if(amounts.reduce((n,a)=>n+a,0)!==whole.amount)throw new CodedError('SPLITS_MISMATCH');
 let rows=[...owed([whole],people).values()].filter(r=>r.amount);
 // Discounts that cancel the other items out leave nothing to go by. Whatever is taken here, everybody ends at zero.
 const even=!rows.length;
 if(even)rows=people.map(p=>({personId:p.id,familyId:p.familyId,amount:0}));
 const left=rows.map(r=>r.amount),sign=Math.sign(whole.amount)||1;
 const shares:number[][]=amounts.map(()=>[]);
 // What runs against the total comes first. After that nobody's rest can change its sign.
 const order=[...amounts.keys()].sort((a,b)=>Number(amounts[a]*sign>0)-Number(amounts[b]*sign>0)||a-b);
 for(const i of order){
  shares[i]=apportion(amounts[i],left.some(Boolean)?left:left.map(()=>1));
  shares[i].forEach((cents,k)=>{left[k]-=cents;});
 }
 return shares.map(cents=>{
  const fixed:Split['fixed']=[],personFixed:Split['personFixed']=[];
  rows.forEach((row,k)=>{if(!cents[k])return;if(row.personId)personFixed.push({personId:row.personId,amount:cents[k]});else fixed.push({familyId:row.familyId,amount:cents[k]});});
  return {fixed,personFixed};
 });
}
/** Whether the split kept beside the items still says what the items that follow it say. */
export function describesItems(expense:Pick<ExpenseInput,'lines'|'split'>,people:Person[]):boolean{
 const {split}=expense,splits=expense.lines.filter(l=>l.whole).flatMap(l=>l.splits);
 if(!split||!splits.length||splits.reduce((n,s)=>n+s.amount,0)!==split.amount)return false;
 if(splits.some(s=>(s.eventId??null)!==(split.eventId??null)||s.eventVersion!==split.eventVersion||split.eventId&&JSON.stringify(s.weights)!==JSON.stringify(split.weights)))return false;
 const text=(list:Whole[])=>[...owed(list,people)].filter(([,r])=>r.amount).map(([key,r])=>`${key} ${r.amount}`).sort().join();
 try{return text(splits)===text([split]);}catch{return false;}
}
/** The expense without, or with other, notes on how its split was entered. */
export function withEntered<E extends Pick<Expense,'lines'|'split'>>(expense:E,from?:Pick<Expense,'lines'|'split'>):E{
 const {split:_,...rest}=expense,lines=expense.lines.map(({whole:_w,credit:_c,...line},i)=>{
  const {whole,credit}=from?.lines[i]??{};return {...line,...(whole?{whole}:{}),...(credit?{credit}:{})};});
 return {...rest,lines,...(from?.split?{split:from.split}:{})} as E;
}
