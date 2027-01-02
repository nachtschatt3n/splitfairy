import {allocateExpense} from './accounting.js';
import {CodedError} from './errors.js';
import type {Expense,ExpenseInput,Split,Trip} from './model.js';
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
/** Whether the parts of a split are those its option makes, so that its name does not promise something else. */
function fitsMode({mode,eventId,amount,weights,fixed,personFixed}:Split):boolean{
 const shared=weights.some(w=>w.weight>0),even=(list:number[])=>Math.max(...list)-Math.min(...list);
 const once=(ids:string[])=>new Set(ids).size===ids.length;
 if(!once(weights.map(w=>w.id))||!once(fixed.map(f=>f.familyId))||!once(personFixed.map(f=>f.personId)))return false;
 if(eventId)return !mode&&shared&&!fixed.length&&!personFixed.length;
 switch(mode){
  case 'equal':return shared&&!fixed.length&&!personFixed.length&&!even(weights.map(w=>w.weight));
  case 'percent':case 'shares':return shared&&!fixed.length&&!personFixed.length;
  case 'exact':return !weights.length&&!fixed.length&&personFixed.reduce((n,p)=>n+p.amount,0)===amount;
  case 'adjust':return !fixed.length;
  case 'families':return !weights.length&&!personFixed.length&&fixed.length>0&&even(fixed.map(f=>f.amount))<=1;
  default:return false;
 }
}
/** Whether the split kept beside the items still says what the items that follow it say. */
export function describesItems(expense:Pick<ExpenseInput,'lines'|'split'>,{people,families}:Pick<Trip,'people'|'families'>):boolean{
 const {split}=expense,splits=expense.lines.filter(l=>l.whole).flatMap(l=>l.splits);
 if(split&&(!fitsMode(split)||split.fixed.some(f=>!families.some(x=>x.id===f.familyId))))return false;
 if(!split||!splits.length||splits.reduce((n,s)=>n+s.amount,0)!==split.amount)return false;
 if(splits.some(s=>(s.eventId??null)!==(split.eventId??null)||s.eventVersion!==split.eventVersion||split.eventId&&JSON.stringify(s.weights)!==JSON.stringify(split.weights)))return false;
 const text=(list:Whole[])=>[...owed(list,people)].filter(([,r])=>r.amount).map(([key,r])=>`${key} ${r.amount}`).sort().join();
 try{return text(splits)===text([split]);}catch{return false;}
}
/** The line with its note on a credit only as far as that is true. An assistant may send back an old one with other shares. */
function checked<L extends Expense['lines'][number]>(line:L,expense:Pick<ExpenseInput,'payers'>,bearers:Map<string,number>):L{
 const {credit,...rest}=line,only=line.splits.length===1?line.splits[0]:undefined;
 if(!credit)return line;
 const byFamily=!!only&&!only.eventId&&!only.weights.length&&!only.personFixed.length,single=byFamily&&only.fixed.length===1?only.fixed[0].familyId:undefined;
 // A part below one cent may have been rounded away.
 const borne=[...bearers.values()].reduce((n,c)=>n+c,0);
 const forPayer=expense.payers.some(p=>p.familyId===single);
 const true_=line.amount<0&&!line.whole&&(credit==='own'||byFamily&&(credit==='payer'?forPayer:!(forPayer&&[...bearers].some(([id,cents])=>id!==single&&cents*-line.amount>=borne))));
 return true_?line:rest as L;
}
/** The families that bear some of the goods, or nobody if that cannot be worked out. */
function goodsBearers(lines:Expense['lines'],people:Person[]):Map<string,number>{
 const sums=new Map<string,number>();
 try{for(const r of owed(lines.filter(l=>!l.credit).flatMap(l=>l.splits),people).values())sums.set(r.familyId,(sums.get(r.familyId)??0)+r.amount);}catch{return new Map();}
 return new Map([...sums].filter(([,cents])=>cents>0));
}
/** What of a new split is kept about how it was entered. */
export function enteredAs(expense:Pick<ExpenseInput,'lines'|'split'|'payers'>,trip:Pick<Trip,'people'|'families'>):Pick<Expense,'lines'|'split'>{
 // Once for the expense: for every credit it would take seconds on a long receipt.
 const bearers=expense.lines.some(l=>l.credit==='shared')?goodsBearers(expense.lines,trip.people):new Map<string,number>();
 const lines=expense.lines.map(line=>checked(line,expense,bearers)).map(({whole,...line}):Expense['lines'][number]=>whole&&!line.credit?{...line,whole}:line),{split}=expense;
 return describesItems({lines,split},trip)?{lines,split}:{lines:lines.map(({whole:_,...line})=>line)};
}
/** The same expense for the plans as they are now: who joins them may have changed since it was entered. Changes `next`. */
export function replan(next:Pick<ExpenseInput,'lines'|'split'>,trip:Pick<Trip,'people'|'events'>):{removed:boolean;regrouped:boolean}{
 const joining=(rows:{id:string;weight:number}[])=>rows.filter(p=>p.weight>0).map(p=>`${p.id} ${p.weight}`).sort().join();
 let removed=false,regrouped=false,reordered=false;
 for(const split of [...next.lines.flatMap(l=>l.splits),...(next.split?[next.split]:[])]){
  if(!split.eventId)continue;
  const event=trip.events.find(e=>e.id===split.eventId);
  if(!event){removed=true;continue;}
  if(joining(event.participants)!==joining(split.weights))regrouped=true;
  // The cent left over goes by the order.
  if(JSON.stringify(event.participants)!==JSON.stringify(split.weights))reordered=true;
  split.eventVersion=event.version;split.weights=event.participants;
 }
 const following=next.lines.filter(l=>l.whole);
 // The items share one split of the plan, worked out from who joined it then.
 if(!removed&&reordered&&next.split?.eventId&&following.length)
  spread(following.map(l=>l.amount),next.split,trip.people).forEach((part,i)=>{following[i].splits=[{...following[i].splits[0],...part}];});
 return {removed,regrouped};
}
/** The expense without, or with other, notes on how its split was entered. */
export function withEntered<E extends Pick<Expense,'lines'|'split'>>(expense:E,from?:Pick<Expense,'lines'|'split'>):E{
 const {split:_,...rest}=expense,lines=expense.lines.map(({whole:_w,credit:_c,...line},i)=>{
  const {whole,credit}=from?.lines[i]??{};return {...line,...(whole?{whole}:{}),...(credit?{credit}:{})};});
 return {...rest,lines,...(from?.split?{split:from.split}:{})} as E;
}
