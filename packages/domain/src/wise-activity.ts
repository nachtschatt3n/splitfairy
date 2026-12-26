import {z} from 'zod';
import {MAX_WISE_AMOUNT,rowKey,type WiseRow} from './wise.js';

/** What a fetch gives the matching screen. `unread`: payments that could not be read. `skipped`: own money and Wise itself. */
export type FetchedRows={rows:WiseRow[];unread:number;skipped:number};
/** One entry of Wise's activity feed, as far as it is used. Other fields are never looked at. */
export const activitySchema=z.object({id:z.string().max(400),type:z.string().max(80),status:z.string().max(40),
 resource:z.object({type:z.string().max(80),id:z.union([z.string().max(80),z.number()]).transform(String)}),
 title:z.string().max(2000).nullish(),primaryAmount:z.string().max(200).nullish(),secondaryAmount:z.string().max(200).nullish(),createdOn:z.iso.datetime({offset:true})});
export type Activity=z.infer<typeof activitySchema>;

/** What a group can have paid with, and how the statement names it. That the numbers are the same is what we expect, not something Wise states. */
const PAYMENTS:Record<string,{resource:string;prefix:string}>={CARD_PAYMENT:{resource:'CARD_TRANSACTION',prefix:'CARD'},CASH_WITHDRAWAL:{resource:'CARD_TRANSACTION',prefix:'CARD'},TRANSFER:{resource:'TRANSFER',prefix:'TRANSFER'}};
/** Between the person's own balances, or with Wise itself. A type that is in neither list counts as not read, so that no payment is missing unsaid. */
const OWN=new Set(['INTERBALANCE','AUTO_CONVERSION','BALANCE_INTEREST','BALANCE_CASHBACK','BALANCE_ASSET_FEE','BALANCE_ADJUSTMENT','CARD_CASHBACK','CARD_ORDER','CARD_CHECK']);
const AMOUNT=/^(\d{1,3}(?:,\d{3})+|\d{1,11})(?:\.(\d{1,2}))? ([A-Z]{3})$/;
type Money={amount:number;currency:string;incoming:boolean};
/** Wise calls these texts display only, so anything that is not exactly one known form is refused. */
export function readAmount(text:string):Money|null{
 const marked=/^<positive>\+ (.+)<\/positive>$/.exec(text),parts=AMOUNT.exec(marked?marked[1]:text);
 if(!parts)return null;
 const amount=Number(parts[1].replaceAll(',',''))*100+Number((parts[2]??'').padEnd(2,'0'));
 return amount&&amount<=MAX_WISE_AMOUNT?{amount,currency:parts[3],incoming:!!marked}:null;
}
const ENTITIES:Record<string,string>={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",'#39':"'",nbsp:' '};
/** The title is shown as text, never as HTML. Tags go first, so that a decoded sign cannot become one. */
const titleText=(title:string)=>title.replace(/<\/?[a-z]+>/gi,'').replace(/&(amp|lt|gt|quot|apos|#39|nbsp);/g,(_,name:string)=>ENTITIES[name]).replace(/[\p{C}\s]+/gu,' ').trim().slice(0,160);

/**
 * Completed card payments, withdrawals and transfers between two days, as the rows a statement would give.
 * A row that cannot be read for certain is counted and left out, never guessed.
 */
export function readActivities(activities:Activity[],from:string,to:string):FetchedRows{
 const rows=new Map<string,WiseRow>(),seen=new Set<string>();let unread=0,skipped=0;
 for(const activity of activities){
  if(seen.has(activity.id))continue;
  seen.add(activity.id);
  const date=new Date(activity.createdOn).toISOString().slice(0,10);
  if(activity.status!=='COMPLETED'||date<from||date>to)continue;
  const kind=PAYMENTS[activity.type];
  if(!kind){if(OWN.has(activity.type))skipped++;else unread++;continue;}
  const first=readAmount(activity.primaryAmount??''),second=activity.secondaryAmount?readAmount(activity.secondaryAmount):null;
  // A second text without a number means that several balances paid, and it does not say how much each.
  if(activity.resource.type!==kind.resource||!/^\d{1,40}$/.test(activity.resource.id)||!first||(activity.secondaryAmount&&!second)||(second?.incoming&&!first.incoming)){unread++;continue;}
  // Money out: the second amount is what left the balance, the first what the shop got. Money in: the first is what arrived.
  const sign=first.incoming?1:-1,balance=!first.incoming&&second?second:first,shop=!first.incoming&&second&&second.currency!==first.currency?first:null;
  const row:WiseRow={reference:`${kind.prefix}-${activity.resource.id}`,date,amount:sign*balance.amount,currency:balance.currency,text:titleText(activity.title??''),
   other:shop?{amount:sign*shop.amount,currency:shop.currency}:null,known:true,count:1};
  const key=rowKey(row),same=rows.get(key);
  if(same)same.count++;else rows.set(key,row);
 }
 return {rows:[...rows.values()],unread,skipped};
}
