import {receiptCredits,receiptReading,type PaidCurrency,type Receipt} from '../../packages/domain/src/model.js';
import type {ExpectedItem,Fixture} from '../../tests/receipts/fixtures.js';

/** What the reader stored, wherever it is: a currency outside the EUR/USD pair is kept beside the older fields. */
export type Read={currency:PaidCurrency|null;date:string;total:number|null;items:ExpectedItem[];credits:ExpectedItem[]};
export function readOf(receipt:Receipt):Read{
 const reading=receiptReading(receipt);
 return {date:receipt.date,credits:receiptCredits(receipt),...(reading?{currency:reading.currency??null,total:reading.total,items:reading.items}:{currency:receipt.currency??null,total:receipt.total,items:receipt.items})};
}
/** Labels differ in whitespace, case and leading quantities; amounts do not. Compare gently on the
 *  label and exactly on the money, because the money is what ends up in somebody's balance. */
export const normalise=(label:string)=>label.toLowerCase().replace(/[^a-z0-9%]+/g,' ').trim();

const sum=(rows:ExpectedItem[])=>rows.reduce((n,row)=>n+row.amount,0);
/** Credits of one receipt. `found` has the right amount. `invented` is one the paper does not have, a card payment read
 *  as one included. `hidden` is one that was missed while the totals match, so the review has nothing to ask about. */
export function scoreCredits(expected:Pick<Fixture['expect'],'credits'>,read:Pick<Read,'total'|'items'|'credits'>){
 const missed=[...expected.credits??[]],extra=[...read.credits],notes:string[]=[];
 const take=(same:(want:ExpectedItem,got:ExpectedItem)=>boolean,each:(want:ExpectedItem,got:ExpectedItem)=>void)=>{
  for(const want of [...missed]){
   const at=extra.findIndex(got=>same(want,got));
   if(at>=0){each(want,extra[at]);extra.splice(at,1);missed.splice(missed.indexOf(want),1);}
  }
 };
 let found=0;
 take((want,got)=>want.amount===got.amount,()=>{found++;});
 take((want,got)=>normalise(want.label)===normalise(got.label),(want,got)=>notes.push(`  CREDIT AMOUNT    ${want.label}: expected ${want.amount}, read ${got.amount}`));
 const hidden=sum(read.items)-sum(read.credits)===read.total?missed.length:0;
 for(const want of missed)notes.push(`  CREDIT ${hidden?'HIDDEN   ':'MISSED   '} ${want.label} (${want.amount})${hidden?', and the totals match':''}`);
 for(const got of extra)notes.push(`  CREDIT INVENTED  "${got.label}" (${got.amount})`);
 return {found,invented:extra.length,hidden,notes};
}
/** An ordinary receipt whose total was read too low. A second reading that raises it is not taken any more (D16), so this is what that costs. */
export const totalTooLow=(expected:Pick<Fixture['expect'],'credits'|'total'>,read:Pick<Read,'total'>)=>!expected.credits?.length&&read.total!==null&&read.total<expected.total;
