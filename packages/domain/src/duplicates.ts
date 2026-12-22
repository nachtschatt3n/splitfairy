import {entryOf,type ExpenseInput,type Trip} from './model.js';
/**
 * Two expenses that may be one payment entered twice (docs/architecture/decisions/016-expenses-entered-twice.md).
 * Everything here only reads, except `rememberBoth`, which stores an answer. Nothing touches an amount.
 */
type Compared=Pick<ExpenseInput,'id'|'date'|'category'|'total'|'payers'|'lines'|'receiptIds'|'status'|'entryCurrency'|'entryTotal'|'entryRate'|'paid'>&{authorId?:string};
type Ledger=Pick<Trip,'expenses'|'stays'|'notDuplicates'>;
/** `MAX_COMPARISONS` is reached by about 2,000 expenses of one amount and day of which no two are alike. */
export const MAX_PAIRS=100,MAX_ANSWERS=2000,MAX_COMPARISONS=2_000_000;

const day=(date:string)=>Date.parse(date)/86400_000;
const payers=(e:Compared)=>e.payers.filter(p=>p.amount).map(p=>p.familyId);
const plans=(e:Compared)=>new Set(e.lines.flatMap(l=>l.splits.flatMap(s=>s.eventId?[s.eventId]:[])));
/** The two IDs in sorted order, each with the date and the ledger total it has now. */
function answerFor(a:Compared,b:Compared){
 const [first,second]=a.id<b.id?[a,b]:[b,a],seen=(e:Compared)=>`${e.date} ${e.total}`;
 return {ids:[first.id,second.id] as [string,string],seen:[seen(first),seen(second)] as [string,string]};
}
const text=({ids,seen}:{ids:unknown;seen:unknown})=>JSON.stringify([ids,seen]);
const isPair=(value:unknown):value is [string,string]=>Array.isArray(value)&&value.length===2&&value.every(v=>typeof v==='string');
/** The stored answers without damaged ones, which only means asking again. */
const answers=(trip:Ledger)=>(Array.isArray(trip.notDuplicates)?trip.notDuplicates:[]).filter(x=>isPair(x?.ids)&&isPair(x.seen));

/** The checks with what they look up, prepared once for a whole trip. */
function checks(trip:Ledger,me?:string){
 const stayCosts=new Set((trip.stays??[]).map(s=>s.expenseId)),given=new Set(answers(trip).map(text)),planned=new Map<Compared,Set<string>>();
 const plansOf=(e:Compared)=>{let found=planned.get(e);if(!found)planned.set(e,found=plans(e));return found;};
 const similar=(a:Compared,b:Compared)=>{
  if(a.id===b.id||a.status!=='posted'||b.status!=='posted'||!a.total||!b.total)return false;
  const paidA=entryOf(a),paidB=entryOf(b);
  if(paidA&&paidB?paidA.currency!==paidB.currency||paidA.total!==paidB.total:a.total!==b.total)return false;
  const paying=payers(a),samePayer=payers(b).some(id=>paying.includes(id));
  if(a.date===b.date){if(!samePayer&&a.category!==b.category)return false;}
  else{
   if(Math.abs(day(a.date)-day(b.date))!==1||!samePayer)return false;
   // A queued expense has no author yet: it is the user's own.
   if((a.authorId??me)===(b.authorId??me)&&!a.receiptIds.length===!b.receiptIds.length)return false;
  }
  // A stay has one cost, so the costs of stays are always those of two different ones.
  if(stayCosts.has(a.id)&&stayCosts.has(b.id))return false;
  const plansA=plansOf(a),plansB=plansOf(b);
  return !plansA.size||!plansB.size||[...plansA].some(id=>plansB.has(id));
 };
 return {similar,answered:(a:Compared,b:Compared)=>given.has(text(answerFor(a,b)))};
}
/** Whether two expenses may be one payment, answered or not. `me` is the author of expenses that have none yet. */
export const similar=(trip:Ledger,a:Compared,b:Compared,me?:string)=>checks(trip,me).similar(a,b);
/** Whether somebody said "two payments" about them as they are now. */
export const answered=(trip:Ledger,a:Compared,b:Compared)=>checks(trip).answered(a,b);
/** The expenses of the trip that `expense`, saved or not, would raise the question about. */
export function similarTo(trip:Ledger,expense:Compared,me?:string):Trip['expenses']{
 const check=checks(trip,me);
 return trip.expenses.filter(other=>check.similar(expense,other)&&!check.answered(expense,other));
}
/** The pairs nobody has answered, latest first, at most MAX_PAIRS and as far as MAX_COMPARISONS go. In each, the one entered first comes first. */
export function openPairs(trip:Ledger,me?:string):[Trip['expenses'][number],Trip['expenses'][number]][]{
 const check=checks(trip,me),pairs:ReturnType<typeof openPairs>=[];let compared=0;
 const rows=trip.expenses.map((expense,index)=>({expense,index,day:day(expense.date)})).filter(({expense})=>expense.status==='posted'&&expense.total)
  .sort((a,b)=>b.day-a.day||b.index-a.index);
 const groups=new Map<string,typeof rows>();
 for(const row of rows){
  const {expense}=row,paid=entryOf(expense);
  for(const key of [`${expense.total}`,...(paid?[`${paid.currency} ${paid.total}`]:[])]){
   const group=groups.get(key)??[];groups.set(key,group);
   for(let i=group.length-1;i>=0&&group[i].day-row.day<=1;i--){
    const other=group[i];
    // Two with the same total have met in that group already.
    if(key!==`${expense.total}`&&other.expense.total===expense.total)continue;
    if(++compared>MAX_COMPARISONS)return pairs;
    if(!check.similar(expense,other.expense)||check.answered(expense,other.expense))continue;
    pairs.push(row.index<other.index?[expense,other.expense]:[other.expense,expense]);
    if(pairs.length===MAX_PAIRS)return pairs;
   }
   group.push(row);
  }
 }
 return pairs;
}
/** Stores on `trip` that these two are two payments, as they are now. Answers that no longer count go, except
 *  those about a voided expense, so that restoring it does not ask again. */
export function rememberBoth(trip:Ledger,a:Compared,b:Compared):void{
 const added=answerFor(a,b),now=new Map<string,Compared>([...trip.expenses,a,b].map(e=>[e.id,e]));
 const kept=answers(trip).filter(answer=>{
  if(answer.ids[0]===added.ids[0]&&answer.ids[1]===added.ids[1])return false;
  const [first,second]=answer.ids.map(id=>now.get(id));
  if(!first||!second)return false;
  return first.status!=='posted'||second.status!=='posted'||text(answer)===text(answerFor(first,second));
 });
 trip.notDuplicates=[...kept,added].slice(-MAX_ANSWERS);
}
