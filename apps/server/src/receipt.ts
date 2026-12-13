import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import sharp from 'sharp';
import {z} from 'zod';
import {money,type Currency,type Trip,type Receipt} from '../../../packages/domain/src/model.js';
import type {Store} from './store.js';
const price=z.number().finite().refine(n=>{
 const cents=Math.round(n*100);
 return n===cents/100&&money.safeParse(cents).success;
});
const extracted=z.object({merchant:z.string().max(160),date:z.string().max(20),total:price,items:z.array(z.object({label:z.string().min(1).max(300),amount:price})).max(500)});
/** Receipts print dates as 02.10.2026, 02/10/26 or 2026-10-02; the app stores ISO dates. Returns '' when unsure. */
export function normalizeReceiptDate(value:string,currency:Currency='EUR'):string{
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
function persist(store:Store,row:Row,trip:Trip){
 trip.version++;
 const updated=store.db.prepare('UPDATE trips SET data=? WHERE id=? AND data=?').run(JSON.stringify(trip),row.id,row.data);
 if(updated.changes)store.notifyChange(row.id);
 return !!updated.changes;
}
function transition(store:Store,reset:boolean):Job|null{
 for(const row of store.db.prepare('SELECT id,data FROM trips').all() as Row[]){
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
const FORMAT={type:'object',properties:{merchant:{type:'string'},date:{type:'string'},total:{type:'number'},items:{type:'array',items:{type:'object',properties:{label:{type:'string'},amount:{type:'number'}},required:['label','amount']}}},required:['merchant','date','total','items']};
const prompt=(currency:Currency)=>[
 'Transcribe this shopping receipt faithfully, line by line from top to bottom.',
 'Each item is one printed line: its label and the price printed at the right end of that same line. Never move a price to another line.',
 'The photo may be tilted: follow each printed line along its slant to find its price, which can then sit higher or lower than the label.',
 'Record purchased items, discounts and deposits. Do not list subtotal, total, payment or change as items.',
 currency==='USD'?'Include printed sales tax, service charges and the actual tip if they are added to the final amount. Omit suggested tips, duplicate summaries and taxes already included in item prices.':'Omit tax summaries and taxes already included in item prices.',
 'A deposit charge (Pfand, deposito) is a positive item; only a deposit return (Leergut, Pfandrückgabe) or a discount is negative.',
 `Return prices and the final total in ${currency} as numbers. Never convert amounts. Copy the printed numeric purchase date exactly, including its original order, separators and year length. Do not convert it to ISO or swap month and day. Return an empty string if missing or unreadable.`,
 'Do not invent unreadable items. Return JSON only.'].join(' ');
type Reading=z.infer<typeof extracted>;
const cents=(n:number)=>Math.round(n*100);
const gap=(r:Reading)=>Math.abs(r.items.reduce((sum,i)=>sum+cents(i.amount),0)-cents(r.total));

/** Asks the vision model; a second message can show it its first answer and what does not add up. */
async function ask(url:string,model:string,images:Buffer[],fetcher:typeof fetch,currency:Currency,previous?:Reading){
 // A long receipt comes in several photos, top to bottom, that may overlap.
 const parts=images.length>1?`This receipt was photographed in ${images.length} parts, given in order from top to bottom. Read them as one receipt; where the photos overlap, a line that appears in two photos is listed only once. `:'';
 const messages:any[]=[{role:'user',content:parts+prompt(currency),images:images.map(i=>i.toString('base64'))}];
 if(previous){
  const sum=previous.items.reduce((n,i)=>n+cents(i.amount),0)/100;
  messages.push({role:'assistant',content:JSON.stringify(previous)},{role:'user',content:`Your items add up to ${sum.toFixed(2)} but the total is ${previous.total.toFixed(2)}. Look at the receipt again line by line: pair every label with the price on its own line, check the sign of discounts and deposits, and leave out total and payment lines. Return the corrected JSON only.`});
 }
 const response=await fetcher(`${url.replace(/\/$/,'')}/api/chat`,{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(300_000),body:JSON.stringify({model,stream:false,think:false,options:{temperature:0},format:FORMAT,messages})});
 if(!response.ok)throw new Error(`Vision service returned ${response.status}`);
 const envelope=await response.json() as any;return extracted.parse(JSON.parse(envelope.message?.content??'{}'));
}

/** Where page `n` (from 1) of a receipt's photos is stored. */
export const receiptPage=(dataDir:string,tripId:string,receiptId:string,n:number)=>join(dataDir,'receipts',tripId,n<=1?`${receiptId}.jpg`:`${receiptId}.p${n}.jpg`);
export const MAX_RECEIPT_PAGES=8;

/** Greyscale, stretched contrast and a little sharpening help the model read phone photos; the stored photo is untouched. */
async function forModel(image:Buffer){try{return await sharp(image).rotate().grayscale().normalize().sharpen({sigma:1}).jpeg({quality:90}).toBuffer();}catch{return image;}}

export async function processReceipt(store:Store,dataDir:string,url:string,model:string,job:{tripId:string;receiptId:string},fetcher:typeof fetch=fetch){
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
  const currency=start.trip.currency??'EUR',pages=start.receipt.pages??1;
  const image=await Promise.all(Array.from({length:pages},async(_,i)=>forModel(await readFile(receiptPage(dataDir,job.tripId,job.receiptId,i+1)))));
  let parsed=await ask(url,model,image,fetcher,currency);
  // Items that do not add up to the total usually mean a misread line: one self-check, kept only if it is closer.
  if(gap(parsed)>0){try{const second=await ask(url,model,image,fetcher,currency,parsed);if(gap(second)<gap(parsed))parsed=second;}catch{/* keep the first reading */}}
  finish({merchant:parsed.merchant,date:normalizeReceiptDate(parsed.date,currency),total:cents(parsed.total),
   items:parsed.items.map(i=>({label:i.label,amount:cents(i.amount)})),status:'review',error:null});
 }catch{finish({status:'failed',error:'Extraction failed. Retry or enter the receipt manually.'});}
}
