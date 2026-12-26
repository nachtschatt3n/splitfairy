import {z} from 'zod';
import {RATE_PLACES,rate as rateSchema,type PaidCurrency} from '../../../packages/domain/src/model.js';

/** What one of a currency is worth in another, and when Wise set that rate. */
export type FetchedRate={from:PaidCurrency;to:PaidCurrency;rate:number;at:string};
const KEPT_MS=10*60_000,OLDEST_MS=3*86_400_000,LARGEST=512*1024;
const quote=(from:string,to:string)=>z.object({sourceCurrency:z.literal(from),targetCurrency:z.literal(to),rate:z.number(),rateTimestamp:z.iso.datetime({offset:true})});

/** The text of an answer, or a failure as soon as it is longer than any quote. */
async function limited(response:Response){
 let size=0;const parts:Uint8Array[]=[];
 for await(const part of response.body??[]){size+=part.length;if(size>LARGEST)throw new Error('too long');parts.push(part);}
 return Buffer.concat(parts).toString('utf8');
}
/**
 * Asks Wise for an example quote, which needs no key and no account. Only the two currencies and a fixed
 * amount are sent. An answer is kept for ten minutes, so a group that looks at the same time asks once.
 * Anything unexpected is a failure: no older rate, no rate from the other direction and never 1:1.
 */
export function rateSource(url:string,now:()=>number=Date.now){
 const kept=new Map<string,{until:number;answer:Promise<FetchedRate>}>();
 const ask=async(from:PaidCurrency,to:PaidCurrency):Promise<FetchedRate>=>{
  const response=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
   headers:{'Content-Type':'application/json',Accept:'application/json','User-Agent':'Splitfairy (self-hosted trip planner)'},body:JSON.stringify({sourceCurrency:from,targetCurrency:to,sourceAmount:1000})});
  if(!response.ok){await response.body?.cancel();throw new Error(String(response.status));}
  const found=quote(from,to).parse(JSON.parse(await limited(response))),at=Date.parse(found.rateTimestamp);
  if(at>now()+60*60_000||at<now()-OLDEST_MS)throw new Error('not current');
  return {from,to,rate:rateSchema.parse(Number(found.rate.toFixed(RATE_PLACES))),at:new Date(at).toISOString()};
 };
 return (from:PaidCurrency,to:PaidCurrency):Promise<FetchedRate>=>{
  const pair=`${from}>${to}`,known=kept.get(pair);
  if(known&&known.until>now())return known.answer;
  const entry={until:now()+KEPT_MS,answer:ask(from,to)};kept.set(pair,entry);
  // A failure is not kept, so trying again asks again.
  entry.answer.catch(()=>{if(kept.get(pair)===entry)kept.delete(pair);});
  return entry.answer;
 };
}
