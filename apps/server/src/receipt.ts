import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import sharp from 'sharp';
import {z} from 'zod';
import {currenciesInUse,isExtra,money,type Currency,type PaidCurrency,type Trip,type Receipt} from '../../../packages/domain/src/model.js';
import {ERRORS} from '../../../packages/domain/src/errors.js';
import {canTurn,estimateTilt,heavy,MAX_PIXELS,OPTIMISED_PIXELS} from './deskew.js';
import {withoutStrayLines} from './receipt-lines.js';
import type {Store} from './store.js';
const price=z.number().finite().refine(n=>{
 const cents=Math.round(n*100);
 return n===cents/100&&money.safeParse(cents).success;
});
// `currency` is optional on purpose: a model that answers without it should still give a usable
// reading, falling back to the trip's currency exactly as every receipt did before.
const extracted=z.object({merchant:z.string().max(160),date:z.string().max(20),currency:z.string().max(40).optional(),total:price,items:z.array(z.object({label:z.string().min(1).max(300),amount:price})).max(500)});
/** Read apart from the rest: a list that is missing or malformed must not cost the reading. */
const credited=z.array(z.object({label:z.string().max(300).refine(label=>label.trim()!==''),amount:price}));
/** The EUR/USD reading of releases before `receiptCurrency`, kept as the reference for what those two print.
 *  What the receipt itself is printed in, which is not always what the trip is kept in: a US diner
 *  prints dollars whether or not the trip's ledger is in euros. Receipts print a symbol, a code or
 *  both, so this reads what was copied off the paper instead of asking the model to choose one of
 *  ours. Anything unrecognisable, or contradictory, falls back to the trip currency — the previous
 *  behaviour, and the right guess for a receipt from the country the trip is in. */
export function readReceiptCurrency(printed:string|undefined,fallback:Currency):Currency{
 // Matched against a closed list, never by looking for a '$' somewhere in the text. A dollar sign
 // with a country in front of it is a DIFFERENT currency — CA$, A$, NZ$, HK$, S$, MX$, R$ — and
 // reading any of them as USD would convert a Canadian or Mexican bill at the US rate, which is
 // wrong by a third or by a factor of twenty. Anything not on the list falls back, and the review
 // screen lets a person correct it.
 const text=(printed??'').toUpperCase().replace(/[^A-Z$€]/g,'');
 const usd=['$','USD','US$','USD$','$USD','$US'].includes(text);
 const eur=['€','EUR','EUR€','€EUR'].includes(text);
 return usd===eur?fallback:usd?'USD':'EUR';
}
const DOLLARS=['USD','CAD','AUD'] as const,CROWNS=['SEK','NOK','DKK'] as const;
/** Everything a receipt may print for a currency, longer forms before the shorter ones they contain. */
const PRINTED:[string,...PaidCurrency[]][]=[
 ['USDOLLARS','USD'],['USDOLLAR','USD'],['DOLLARS',...DOLLARS],['DOLLAR',...DOLLARS],['EUROS','EUR'],['POUNDS','GBP'],['POUND','GBP'],['FRANKEN','CHF'],['ZŁOTY','PLN'],['ZLOTY','PLN'],['ZL','PLN'],['KC','CZK'],
 ['$USD','USD'],['US$','USD'],['$US','USD'],['USD','USD'],['CA$','CAD'],['C$','CAD'],['CAD','CAD'],['AU$','AUD'],['A$','AUD'],['AUD','AUD'],
 ['EURO','EUR'],['EUR','EUR'],['€','EUR'],['£','GBP'],['GBP','GBP'],['CHF','CHF'],['SFR','CHF'],['FR','CHF'],['ZŁ','PLN'],['PLN','PLN'],['KČ','CZK'],['CZK','CZK'],
 ['SEK','SEK'],['NOK','NOK'],['DKK','DKK'],['$',...DOLLARS],['KR',...CROWNS]];
const FORMS=new Map<string,PaidCurrency[]>(PRINTED.map(([form,...currencies])=>[form,currencies]));
const FORM=new RegExp(PRINTED.map(([form])=>form.replaceAll('$','\\$')).join('|'),'g');
/** What a receipt is printed in, or nothing when only a person can tell. All of the text must be known forms
 *  that agree with each other: `NZ$` is not a dollar this app has, and `£ €` is no answer. A bare `$` or `kr`
 *  is the one the trip uses, if it uses just one of them. */
export function receiptCurrency(printed:string|undefined,trip:Pick<Trip,'currency'|'foreignRate'|'rates'>):PaidCurrency|undefined{
 const text=(printed??'').normalize('NFKC').toUpperCase().replace(/[\p{P}\p{N}\p{Z}\p{C}]/gu,'');
 const used=currenciesInUse(trip);
 if(['','NONE','NULL','NA','UNKNOWN'].includes(text))return used.some(isExtra)?undefined:trip.currency??'EUR';
 const forms=text.match(FORM)??[];
 if(forms.join('')!==text)return;
 const possible=forms.map(form=>FORMS.get(form)!).reduce((left,right)=>left.filter(c=>right.includes(c)));
 if(possible.length<2)return possible[0];
 const candidates=possible.filter(c=>used.includes(c));
 return candidates.length===1?candidates[0]:!candidates.length&&possible.includes('USD')?'USD':undefined;
}
/** Receipts print dates as 02.10.2026, 02/10/26 or 2026-10-02; the app stores ISO dates. Returns '' when unsure.
 *  Canada writes both orders, and so might a receipt whose currency is not known (null): read only if one fits. */
export function normalizeReceiptDate(value:string,currency:PaidCurrency|null='EUR'):string{
 if(currency===null||currency==='CAD'){
  const [monthFirst,dayFirst]=[normalizeReceiptDate(value,'USD'),normalizeReceiptDate(value)];
  return monthFirst&&dayFirst&&monthFirst!==dayFirst?'':monthFirst||dayFirst;
 }
 const text=value.trim();
 let y:number,m:number,d:number;
 const iso=text.match(/^(\d{4})([./-])(\d{1,2})\2(\d{1,2})(?=$|\s|T)/),eu=text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})\b/);
 if(iso){y=+iso[1];m=+iso[3];d=+iso[4];}else if(eu){d=+eu[currency==='USD'?2:1];m=+eu[currency==='USD'?1:2];y=eu[3].length===2?2000+ +eu[3]:+eu[3];}else return '';
 const date=new Date(Date.UTC(y,m-1,d));
 if(date.getUTCFullYear()!==y||date.getUTCMonth()!==m-1||date.getUTCDate()!==d)return '';
 return date.toISOString().slice(0,10);
}
type Row={id:string;data:string};
type Job={tripId:string;receiptId:string};
function parseTrip(row:Row){
 try{
  const trip:Trip=JSON.parse(row.data);
  if(/^[a-z0-9_-]+$/i.test(row.id)&&trip.id===row.id&&Number.isSafeInteger(trip.version)&&Array.isArray(trip.receipts)&&trip.receipts.every(r=>
   typeof r.id==='string'&&/^[a-z0-9_-]+$/i.test(r.id)&&Number.isSafeInteger(r.version)&&Number.isInteger(r.pages??1)&&(r.pages??1)>=1&&(r.pages??1)<=MAX_RECEIPT_PAGES))return trip;
 }catch{/* Leave the damaged row untouched. */}
}
/** Not held to the size limit of a trip: a reading has a small limit of its own, and losing it would lose the receipt. */
function persist(store:Store,row:Row,trip:Trip){
 trip.version++;
 const updated=store.db.prepare('UPDATE trips SET data=? WHERE id=? AND data=?').run(JSON.stringify(trip),row.id,row.data);
 if(updated.changes)store.notifyChange(row.id);
 return !!updated.changes;
}
function transition(store:Store,reset:boolean):Job|null{
 for(const row of store.everyTrip()){
  const trip=parseTrip(row);if(!trip)continue;
  const matches=trip.receipts.filter(r=>r.status===(reset?'processing':'queued'));
  if(!matches.length)continue;
  for(const r of reset?matches:[matches[0]]){
   r.status=reset?'queued':'processing';r.version++;
  }
  if(persist(store,row,trip)&&!reset)return {tripId:row.id,receiptId:matches[0].id};
 }
 return null;
}
export function resetInterruptedReceipts(store:Store){transition(store,true);}
export function claimReceipt(store:Store){return transition(store,false);}
const LINES={type:'array',items:{type:'object',properties:{label:{type:'string'},amount:{type:'number'}},required:['label','amount']}};
/** `credits` is not required, and must not be. Most receipts have none. A model that has listed the items is done then,
 *  and while the format still wanted a list, it wrote blanks until the request timed out. Listing them before the items
 *  avoids that too, but then the model puts coupons and deposit returns among them. */
const FORMAT={type:'object',properties:{merchant:{type:'string'},date:{type:'string'},currency:{type:'string'},total:{type:'number'},items:LINES,credits:LINES},required:['merchant','date','currency','total','items']};
/** One set of rules for every receipt. This used to branch on the TRIP's currency, which quietly
 *  made a dollar receipt on a euro trip unreadable: the euro branch told the model to leave tax
 *  summaries out, so a US restaurant's sales tax and automatic gratuity — often a fifth of the
 *  bill — were dropped on instruction, and the items could then never reach the printed total. */
const prompt=()=>[
 'Transcribe this shopping receipt faithfully, line by line from top to bottom.',
 'Each item is one printed line: its label and the price printed at the right end of that same line. Never move a price to another line.',
 'A line with no price printed on it belongs to the item above it and is not an item of its own: never give it the price of the line below.',
 'The photo may be tilted: follow each printed line along its slant to find its price, which can then sit higher or lower than the label.',
 'Record purchased items, discounts and deposits. Do not list subtotal, total, payment or change as items.',
 'Include printed sales tax, service charges, automatic gratuity (for example "Large Party 20%") and an actual written tip as items whenever they are added to the final total. Omit suggested tip tables, duplicate summaries and taxes already included in item prices.',
 'Include a printed cash rounding line (for example Rundung, Avrundning or Zaokrouhlení) as an item with its printed sign whenever it changes the final total.',
 'A deposit charge (Pfand, deposito) is a positive item; only a deposit return (Leergut, Pfandrückgabe) or a discount is negative.',
 'List every reward, cashback, store credit, gift card or voucher (Gutschein) redeemed on this receipt in credits instead of items, with its label and amount, whether it is printed before or after the total.',
 'Product coupons, loyalty prices, multibuy savings, deposit returns and advance payments for a room stay items, and card payments, cash, change, points earned, balances, "you saved" and a new voucher for the next purchase are left out of both.',
 'Report the currency printed on the receipt exactly as it appears, for example $ or USD or € or EUR, together with any letters printed next to the sign, as in CA$ or A$. Read it from the printed symbol or code, never from the language or the country.',
 'Return prices and the final total exactly as printed, as numbers. Never convert amounts between currencies.',
 'Copy the printed numeric purchase date exactly, including its original order, separators and year length. Do not convert it to ISO or swap month and day. Return an empty string if missing or unreadable.',
 'Do not invent unreadable items, and never change a price so that the items add up. Return JSON only.'].join(' ');
type Reading=z.infer<typeof extracted>&{credits:z.infer<typeof credited>;proven:z.infer<typeof credited>};
const cents=(n:number)=>Math.round(n*100);
const mapped=(rows:{label:string;amount:number}[],amount:(n:number)=>number)=>rows.map(row=>({label:row.label,amount:amount(row.amount)}));
/** The answer of the model. Credits count by their absolute amount: some receipts print them with a minus, some without. */
function readingFrom(answer:unknown):Reading{
 const {items,...reading}=extracted.parse(answer),{data:credits=[]}=credited.safeParse((answer as {credits?:unknown}).credits);
 const listed=items.length+credits.length>500?[]:mapped(credits.filter(c=>c.amount),n=>Math.abs(cents(n)));
 const kept=withoutStrayLines(mapped(items,cents),listed,cents(reading.total));
 return {...reading,items:mapped(kept.items,n=>n/100),credits:mapped(kept.credits,n=>n/100),proven:mapped(kept.proven,n=>n/100)};
}
const sum=(rows:{amount:number}[])=>rows.reduce((n,row)=>n+cents(row.amount),0);
const gap=(r:Reading)=>Math.abs(sum(r.items)-sum(r.credits)-cents(r.total));
/** With a credit, items that alone make the total mean that the receipt prints the full price. The review asks about it. */
const explained=(r:Reading)=>!!r.credits.length&&sum(r.items)===cents(r.total);
/** Whether to take the second reading. A credit that disappears, or a total that rises without one, closes the gap by
 *  hiding what was redeemed, and then nobody is asked. One that the second reading proves to be none may disappear, once. */
const unproven=(first:Reading,second:Reading)=>{const proven=[...second.proven];return first.credits.filter(c=>{const at=proven.findIndex(p=>p.label===c.label&&cents(p.amount)===cents(c.amount));if(at>=0)proven.splice(at,1);return at<0;});};
const better=(second:Reading,first:Reading)=>gap(second)<gap(first)&&sum(second.credits)>=sum(unproven(first,second))&&(second.credits.length>0||cents(second.total)<=cents(first.total));

/** The request body, made while it is being sent. Written out whole, eight pages would be in memory as base64
 *  and again in each copy `fetch` keeps until the model answers, which can take minutes. */
function streamed(payload:object,images:Buffer[]){
 // Quotes inside a JSON string are escaped, so this text can only be the empty list itself.
 const [before,after]=JSON.stringify(payload).split('"images":[]'),CHUNK=3*65_536;
 const head=Buffer.from(before+'"images":['),tail=Buffer.from(']'+after);
 async function* chunks(){
  yield head;
  for(const [i,image] of images.entries()){
   yield Buffer.from(i?',"':'"');
   for(let at=0;at<image.length;at+=CHUNK)yield Buffer.from(image.toString('base64',at,Math.min(image.length,at+CHUNK)),'latin1');
   yield Buffer.from('"');
  }
  yield tail;
 }
 const encoded=images.reduce((sum,image)=>sum+4*Math.ceil(image.length/3),0),quotes=2*images.length,commas=images.length-1;
 return {length:head.length+encoded+quotes+commas+tail.length,[Symbol.asyncIterator]:chunks,
  /** The same body as text, for a stand-in model that reads it in one piece. */
  toString:()=>head+images.map(image=>JSON.stringify(image.toString('base64'))).join()+tail};
}
/** Asks the vision model; a second message can show it its first answer and what does not add up. */
async function ask(url:string,model:string,images:Buffer[],fetcher:typeof fetch,previous?:Reading){
 // A long receipt comes in several photos, top to bottom, that may overlap.
 const parts=images.length>1?`This receipt was photographed in ${images.length} parts, given in order from top to bottom. Read them as one receipt; where the photos overlap, a line that appears in two photos is listed only once. `:'';
 const messages:any[]=[{role:'user',content:parts+prompt(),images:[]}];
 if(previous){
  const {proven:_,...answer}=previous,{credits}=answer,reached=(sum(previous.items)-sum(credits))/100;
  // Naming the shortfall without naming what may be missing invites the model to close it by
  // nudging a price, which is how a printed 0.00 came back as 1.00. Say what is usually absent,
  // and say plainly that inventing a number is worse than leaving the gap.
  messages.push({role:'assistant',content:JSON.stringify(answer)},{role:'user',content:`Your items ${credits.length?'less your credits ':''}add up to ${reached.toFixed(2)} but the total is ${previous.total.toFixed(2)}. Look at the receipt again line by line: pair every label with the price on its own line, include any printed tax, service charge or automatic gratuity that is added to the total, and check the sign of discounts and deposits. A redeemed reward, gift card or voucher may be missing from credits. Leave out subtotal, total and payment lines, and tax that the prices already include. If a line is unreadable, leave it out rather than guessing, and never change a price to make the sum match. Return the corrected JSON only.`});
 }
 const body=()=>streamed({model,stream:false,think:false,options:{temperature:0},format:FORMAT,messages},images);
 const signal=AbortSignal.timeout(300_000);
 const send=(to:string)=>{
  const sent=body();
  // The length is stated so that the request on the wire is the same as an unstreamed one, not chunked.
  return fetcher(to,{method:'POST',headers:{'Content-Type':'application/json','Content-Length':String(sent.length)},signal,redirect:'manual',body:sent as unknown as BodyInit,duplex:'half'} as RequestInit);
 };
 let to=`${url.replace(/\/$/,'')}/api/chat`,response=await send(to);
 // `fetch` cannot send a streamed body a second time, so a redirect that keeps the body is followed here.
 for(let hops=0;hops<5&&(response.status===307||response.status===308);hops++){
  await response.body?.cancel();to=new URL(response.headers.get('location')??'',to).href;response=await send(to);
 }
 if(!response.ok)throw new Error(`Vision service returned ${response.status}`);
 const envelope=await response.json() as any;return readingFrom(JSON.parse(envelope.message?.content??'{}'));
}

/** Where page `n` (from 1) of a receipt's photos is stored. */
export const receiptPage=(dataDir:string,tripId:string,receiptId:string,n:number)=>join(dataDir,'receipts',tripId,n<=1?`${receiptId}.jpg`:`${receiptId}.p${n}.jpg`);
export const MAX_RECEIPT_PAGES=8;
/** What all pages of one receipt may weigh together on their way to the model: 2 MB each when there are eight.
 *  An ordinary page is about 1 MB. */
const MODEL_BYTES=16_000_000;

/** Greyscale, stretched contrast and a little sharpening help the model read phone photos, and turning
 *  the print level keeps each price on its label's line. The stored photo is untouched. The result is at most
 *  `limit` bytes: a page over it is compressed harder, and made smaller only if that is not enough. */
async function forModel(image:Buffer,limit:number){
 const ready=await levelled(image);
 if(ready.length<=limit)return ready;
 const {width}=await sharp(ready).metadata();let smaller=ready;
 for(let scale=1;smaller.length>limit;scale*=.8)
  smaller=await sharp(ready).resize({width:Math.ceil(width*scale)}).grayscale().jpeg({quality:75,optimiseCoding:false}).toBuffer();
 return smaller;
}
async function levelled(image:Buffer){
 try{
  const grey=sharp(image,{limitInputPixels:MAX_PIXELS}).rotate().grayscale().normalize();
  const {autoOrient:{width,height}}=await sharp(image).metadata(),tilt=await estimateTilt(image);
  if(tilt&&canTurn(width,height,tilt)){
   // Two passes, so the white corners added by turning do not count towards the contrast stretch.
   // `optimiseCoding` off: same pixels in a slightly larger file, without a second copy of the page to encode from.
   const {data,info}=await grey.clone().raw().toBuffer({resolveWithObject:true});
   return await sharp(data,{raw:{width:info.width,height:info.height,channels:info.channels}})
    .rotate(-tilt,{background:'#fff'}).grayscale().sharpen({sigma:1}).jpeg({quality:90,optimiseCoding:false}).toBuffer();
  }
  return await grey.sharpen({sigma:1}).jpeg({quality:90,optimiseCoding:width*height<=OPTIMISED_PIXELS}).toBuffer();
 }catch{return image;}
}

/** Without a `url` no reading is tried: photos go only to the address the operator named. */
export async function processReceipt(store:Store,dataDir:string,url:string|undefined,model:string,job:{tripId:string;receiptId:string},fetcher:typeof fetch=fetch){
 const load=()=>{
  const row=store.db.prepare('SELECT id,data FROM trips WHERE id=?').get(job.tripId) as Row|undefined;
  const trip=row&&parseTrip(row),receipt=trip?.receipts.find(r=>r.id===job.receiptId);
  if(row&&trip&&receipt?.status==='processing')return {row,trip,receipt};
 };
 const start=load();if(!start)return;
 const finish=(update:Partial<Receipt>)=>{
  const fresh=load();if(!fresh||fresh.receipt.version!==start.receipt.version)return;
  Object.assign(fresh.receipt,update);fresh.receipt.version++;
  persist(store,fresh.row,fresh.trip);
 };
 try{
  if(!url)throw new Error('OLLAMA_URL is not set');
  const pages=start.receipt.pages??1;
  // One page at a time: eight decoded photos at once is memory a small server may not have.
  const image:Buffer[]=[];
  let left=MODEL_BYTES;
  for(let page=1;page<=pages;page++){
   const ready=await heavy(async()=>forModel(await readFile(receiptPage(dataDir,job.tripId,job.receiptId,page)),left/(pages-page+1)));
   left-=ready.length;image.push(ready);
  }
  let parsed=await ask(url,model,image,fetcher);
  // Items less credits that differ from the total usually mean a misread line: one self-check, kept only if it is better.
  if(gap(parsed)>0&&!explained(parsed)){try{const second=await ask(url,model,image,fetcher,parsed);if(better(second,parsed))parsed=second;}catch{/* keep the first reading */}}
  // The date order follows the RECEIPT, not the trip: 12/20/26 on a US receipt is 20 December,
  // while the same digits on a German one would be an impossible twentieth month and read as
  // no date at all. That is exactly how a scanned US receipt came back without one.
  const currency=receiptCurrency(parsed.currency,start.trip),total=cents(parsed.total);
  const inCents=(rows:Reading['items'])=>rows.map(i=>({label:i.label,amount:cents(i.amount)})),items=inCents(parsed.items);
  finish({merchant:parsed.merchant,date:normalizeReceiptDate(parsed.date,currency??null),status:'review',error:null,
   credits:parsed.credits.length?{lines:inCents(parsed.credits),pages}:undefined,
   // v0.19.0 would offer any other amount as the trip currency, so it is kept where only this version looks.
   ...(currency&&!isExtra(currency)?{currency,total,items,reading:undefined}
    :{currency:undefined,total:null,items:[],reading:{printed:parsed.currency?.trim()??'',...(currency?{currency}:{}),total,items,pages}})});
 }catch{finish({status:'failed',reading:undefined,credits:undefined,error:ERRORS.RECEIPT_READ_FAILED});}
}
