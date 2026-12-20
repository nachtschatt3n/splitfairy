import {describe,it,expect} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../apps/server/src/store.js';
import {claimReceipt,processReceipt,readReceiptCurrency} from '../apps/server/src/receipt.js';
import {convertAmounts,convertCents} from '../packages/domain/src/model.js';
import {draftFromReceipt,expenseFromDraft,restoreDraft,reviewSummary,CUSTOM,type ReceiptDraft} from '../apps/web/src/receipt-draft.js';

/** A restaurant bill of the shape that exposed every one of these defects: printed in dollars on a
 *  trip whose ledger is in euros, with an automatic gratuity and sales tax added AFTER the items,
 *  a line that is genuinely free, and a month-first date. Synthetic merchant and amounts. */
const DINER={merchant:'Bluebird Diner',date:'12/20/26',currency:'$',total:105.44,items:[
 {label:'1 Kids Waffle',amount:9.95},{label:'Add Fruit Cup On Side',amount:.95},
 {label:'1 Breakfast Stack',amount:16.95},{label:'1 Extra Plate',amount:0},
 {label:'1 Oatmeal',amount:6.95},{label:'1 House Benedict',amount:15.95},
 {label:'1 Big Breakfast',amount:17.95},{label:'3 Reg Coffee',amount:10.5},{label:'1 Milk',amount:3},
 {label:'Large Party (20.00%)',amount:16.44},{label:'Sales tax',amount:6.8}]};

const RATE=.9375;
const owner={id:'u',email:'a@example.invalid',name:'A',admin:true};
const tripWith=(over:Record<string,unknown>={})=>({id:'t',name:'Trip',start:'2026-03-02',end:'2026-03-09',version:0,archived:false,
 currency:'EUR',families:[{id:'f1',name:'Avery',version:0}],people:[{id:'p1',name:'Robin',familyId:'f1',weight:1,email:'',version:0},
 {id:'p2',name:'Sam',familyId:'f1',weight:1,email:'',version:0}],events:[],shopping:[],expenses:[],payments:[],receipts:[],activity:[],...over}) as any;
const receiptWith=(over:Record<string,unknown>={})=>({id:'r',status:'review',items:[{label:'Coffee',amount:1000}],total:1000,
 merchant:'Shop',date:'2026-03-03',error:null,version:1,authorId:'u',...over}) as any;
let keys=0;const key=()=>`k${keys++}`;

async function scan(tripCurrency:'EUR'|'USD',reading:unknown,capture?:(payload:any)=>void){
 const store=new Store(new DatabaseSync(':memory:'));
 store.addUser(owner);
 const trip=store.createTrip(owner,'Trip','2026-12-18','2026-12-28','classic',false,tripCurrency);
 trip.receipts.push({id:'r',status:'queued',items:[],total:null,merchant:'',date:'',error:null,version:1,authorId:'u'});
 store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),trip.id);
 const dir=await mkdtemp(join(tmpdir(),'splitfairy-foreign-'));
 await mkdir(join(dir,'receipts',trip.id),{recursive:true});
 await writeFile(join(dir,'receipts',trip.id,'r.jpg'),Buffer.from([1,2,3]));
 const job=claimReceipt(store)!;
 await processReceipt(store,dir,'http://vision.invalid:11434','m',job,async(_url,init)=>{
  capture?.(JSON.parse(String(init?.body)));
  return new Response(JSON.stringify({message:{content:JSON.stringify(reading)}}),{status:200});
 });
 return store.getTrip(owner,trip.id).receipts[0];
}

describe('reading the currency a receipt is printed in',()=>{
 it('reads the printed symbol or code rather than the trip it belongs to',()=>{
  expect(readReceiptCurrency('$','EUR')).toBe('USD');
  expect(readReceiptCurrency('USD','EUR')).toBe('USD');
  expect(readReceiptCurrency('US$','EUR')).toBe('USD');
  expect(readReceiptCurrency('€','USD')).toBe('EUR');
  expect(readReceiptCurrency('EUR','USD')).toBe('EUR');
 });
 it('falls back to the trip currency when nothing readable was printed',()=>{
  expect(readReceiptCurrency('','EUR')).toBe('EUR');
  expect(readReceiptCurrency(undefined,'USD')).toBe('USD');
  expect(readReceiptCurrency('CHF','EUR')).toBe('EUR');
  // Contradictory is not a guess worth making either way.
  expect(readReceiptCurrency('$ EUR','USD')).toBe('USD');
 });
});

describe('scanning a dollar receipt on a euro trip',()=>{
 it('records that it was printed in dollars instead of reading it as euros',async()=>{
  const receipt=await scan('EUR',DINER);
  expect(receipt.currency).toBe('USD');
  expect(receipt.total).toBe(10544);
 });
 it('reads a month-first date instead of losing it to an impossible month',async()=>{
  // 12/20/26 read day-first is the twentieth month, so it used to come back with no date at all.
  expect((await scan('EUR',DINER)).date).toBe('2026-12-20');
 });
 it('keeps the automatic gratuity and the sales tax that are added to the total',async()=>{
  const labels=(await scan('EUR',DINER)).items.map((i:any)=>i.label);
  expect(labels).toContain('Large Party (20.00%)');
  expect(labels).toContain('Sales tax');
 });
 it('keeps a line printed as free at zero instead of inventing a price for it',async()=>{
  const items=(await scan('EUR',DINER)).items;
  expect(items.find((i:any)=>i.label==='1 Extra Plate')?.amount).toBe(0);
 });
 it('asks for tax, gratuity and the printed currency whatever the trip is kept in',async()=>{
  for(const currency of ['EUR','USD'] as const){
   let prompt='';
   await scan(currency,DINER,payload=>{prompt=payload.messages[0].content;});
   expect(prompt).toContain('automatic gratuity');
   expect(prompt).toContain('Report the currency printed on the receipt');
   expect(prompt).toContain('never change a price so that the items add up');
  }
 });
 it('tells the model not to close a gap by changing a price',async()=>{
  const prompts:string[]=[];
  // Items deliberately short of the total, so the second ask happens.
  await scan('EUR',{...DINER,items:[{label:'Toast',amount:1}]},payload=>{
   prompts.push(payload.messages[payload.messages.length-1].content);});
  expect(prompts).toHaveLength(2);
  expect(prompts[1]).toContain('never change a price to make the sum match');
  expect(prompts[1]).toContain('automatic gratuity');
 });
 it('still reads a euro receipt on a euro trip exactly as before',async()=>{
  const receipt=await scan('EUR',{merchant:'Bäckerei',date:'02.10.2026',total:1.37,
   items:[{label:'Brötchen',amount:1.29},{label:'Pfand',amount:.08}]});
  expect(receipt.currency).toBe('EUR');
  expect(receipt.date).toBe('2026-10-02');
 });
});

describe('converting amounts that can run both ways',()=>{
 it('keeps a discount negative while the goods stay positive',()=>{
  expect(convertAmounts([10000,-2000],RATE,convertCents(8000,RATE))).toEqual([9375,-1875]);
 });
 it('never rounds a charge into a refund',()=>{
  // The small charge converts to under half a cent. It must land on zero, never on -1.
  const converted=convertAmounts([1,-1000],.4,convertCents(-999,.4));
  expect(converted).toEqual([0,-400]);
  expect(converted.reduce((n,v)=>n+v,0)).toBe(convertCents(-999,.4));
 });
 it('hands out the leftover cents by largest remainder',()=>{
  expect(convertAmounts([333,333,334],RATE,convertCents(1000,RATE))).toEqual([313,312,313]);
 });
 it('gives the spare cent to the amount that earned it, not to the first one',()=>{
  // The first amount has the SMALLEST remainder here, so anything that quietly dumps the drift on
  // whichever row comes first — the shape of an earlier defect — lands it in the wrong place.
  expect(convertAmounts([334,333,333],RATE,convertCents(1000,RATE))).toEqual([313,313,312]);
  expect(convertAmounts([-334,-333,-333],RATE,convertCents(-1000,RATE))).toEqual([-313,-313,-312]);
 });
 it('never turns a charge into a refund or a refund into a charge',()=>{
  for(const [parts,factor] of [[[334,333,333],RATE],[[-334,-333,-333],RATE],[[1,1,1,-1000],.4],[[10000,-2000],RATE]] as [number[],number][]){
   const converted=convertAmounts(parts,factor,convertCents(parts.reduce((n,v)=>n+v,0),factor));
   converted.forEach((value,index)=>{
    if(value!==0)expect(Math.sign(value)).toBe(Math.sign(parts[index]));
   });
  }
 });
 it('refuses amounts that do not add up to the converted total',()=>{
  expect(()=>convertAmounts([100,100],RATE,convertCents(300,RATE))).toThrow(/do not add up/);
 });
 it('always adds up to the converted total, whatever the mix',()=>{
  const parts=DINER.items.map(i=>Math.round(i.amount*100));
  const total=convertCents(10544,RATE);
  expect(convertAmounts(parts,RATE,total).reduce((n,v)=>n+v,0)).toBe(total);
 });
});

describe('turning a scanned dollar receipt into an expense',()=>{
 const foreignReceipt=receiptWith({currency:'USD',total:10544,
  items:DINER.items.map(i=>({label:i.label,amount:Math.round(i.amount*100)}))});
 const trip=tripWith({foreignRate:RATE});
 const build=()=>{
  const draft=draftFromReceipt(foreignReceipt,trip,'2026-03-03',key);
  return {...draft,payer:'f1',items:draft.items.map(i=>({...i,target:'',needsTarget:false}))};
 };
 it('starts from what the receipt was printed in and the trip rate',()=>{
  const draft=build();
  expect(draft.currency).toBe('USD');
  expect(draft.rate).toBe('0.9375');
  expect(draft.total).toBe('105.44');
 });
 it('converts once and records what was actually handed over',()=>{
  const expense=expenseFromDraft(build(),trip,'r',key);
  expect(expense.total).toBe(9885);
  expect(expense.entryCurrency).toBe('USD');
  expect(expense.entryTotal).toBe(10544);
  expect(expense.entryRate).toBe(RATE);
  expect(expense.payers[0].amount).toBe(9885);
 });
 it('leaves every item adding up to the converted total to the cent',()=>{
  const expense=expenseFromDraft(build(),trip,'r',key);
  expect(expense.lines.reduce((n,l)=>n+l.amount,0)).toBe(expense.total);
  for(const line of expense.lines)expect(line.splits.reduce((n,s)=>n+s.amount,0)).toBe(line.amount);
 });
 it('will not convert until it is told the rate',()=>{
  const summary=reviewSummary({...build(),rate:''},trip);
  expect(summary.ready).toBe(false);
  expect(summary.problems.join(' ')).toContain('rate used to turn USD into EUR');
 });
 it('refuses a rate that is not a positive number',()=>{
  for(const bad of ['0','-1','abc','1e3'])
   expect(reviewSummary({...build(),rate:bad},trip).problems.join(' ')).toContain('rate used to turn');
 });
 it('refuses exact amounts inside a custom split rather than converting them out of sight',()=>{
  const draft=build();
  const items=draft.items.map((item,index)=>index===0
   ?{...item,target:CUSTOM,custom:{mode:'exact' as const,weights:[],fixed:[{familyId:'f1',amount:500}],personFixed:[],people:1}}
   :item);
  expect(reviewSummary({...draft,items},trip).problems.join(' ')).toContain('cannot use exact amounts inside a custom split');
 });
 it('measures the difference against the printed total, not a converted one',()=>{
  const draft=build();
  const summary=reviewSummary(draft,trip);
  expect(summary.currency).toBe('USD');
  expect(summary.reviewed).toBe(10544);
  expect(summary.difference).toBe(0);
 });
 it('records nothing extra for a receipt printed in the trip currency',()=>{
  const plain=draftFromReceipt(receiptWith({currency:'EUR'}),tripWith({foreignRate:RATE}),'2026-03-03',key);
  const expense=expenseFromDraft({...plain,payer:'f1',items:plain.items.map(i=>({...i,target:'',needsTarget:false}))},tripWith({foreignRate:RATE}),'r',key);
  expect(expense.entryCurrency).toBeUndefined();
  expect(expense.entryTotal).toBeUndefined();
  expect(expense.total).toBe(1000);
 });
 it('reads a receipt scanned before the currency was recorded as the trip currency',()=>{
  const old=draftFromReceipt(receiptWith({currency:undefined}),tripWith({foreignRate:RATE}),'2026-03-03',key);
  expect(old.currency).toBe('EUR');
  expect(old.rate).toBe('');
 });
 it('fills in a draft saved before the currency was recorded',()=>{
  const fresh=build();
  const saved={...fresh,currency:undefined,rate:undefined} as unknown as ReceiptDraft;
  const restored=restoreDraft(saved,fresh);
  expect(restored.currency).toBe('USD');
  expect(restored.rate).toBe('0.9375');
 });
});

describe('what the server will keep a foreign reading on',()=>{
 const setup=()=>{
  const store=new Store(new DatabaseSync(':memory:'));
  store.addUser(owner);
  const trip=store.createTrip(owner,'Trip','2026-12-18','2026-12-28','classic',false,'EUR');
  const cmd=(entity:any,value:unknown,expectedVersion:number,mutationId:string)=>({entity,value,expectedVersion,mutationId,action:'save' as const});
  store.mutate(owner,trip.id,cmd('family',{id:'f1',name:'Avery',version:0},0,'f1'));
  store.mutate(owner,trip.id,cmd('person',{id:'p1',name:'Robin',familyId:'f1',weight:1,email:'',version:0},0,'p1'));
  const fresh=store.getTrip(owner,trip.id);
  fresh.receipts.push({id:'r',status:'review',items:[],total:null,merchant:'',date:'',error:null,version:1,authorId:'u',currency:'USD'});
  store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(fresh),trip.id);
  return {store,tripId:trip.id,cmd};
 };
 const twoLines=(a:number,b:number)=>[
  {id:'l1',label:'Food',amount:a,splits:[{amount:a,eventId:null,weights:[{id:'p1',weight:1}],fixed:[],personFixed:[]}]},
  {id:'l2',label:'Tip',amount:b,splits:[{amount:b,eventId:null,weights:[{id:'p1',weight:1}],fixed:[],personFixed:[]}]}];
 it('accepts a reading on a receipt expense with several items',()=>{
  const {store,tripId,cmd}=setup();
  store.mutate(owner,tripId,cmd('expense',{id:'e1',title:'Breakfast',date:'2026-12-20',category:'food',total:9885,
   payers:[{familyId:'f1',amount:9885}],lines:twoLines(8343,1542),notes:'',receiptIds:['r'],status:'posted',version:0,
   entryCurrency:'USD',entryTotal:10544,entryRate:RATE},0,'e1'));
  const saved=store.getTrip(owner,tripId).expenses[0];
  expect(saved.entryCurrency).toBe('USD');
  expect(saved.entryTotal).toBe(10544);
  expect(saved.total).toBe(9885);
 });
 it('still refuses one on a hand-made expense with several items and no receipt',()=>{
  const {store,tripId,cmd}=setup();
  expect(()=>store.mutate(owner,tripId,cmd('expense',{id:'e2',title:'Breakfast',date:'2026-12-20',category:'food',total:9885,
   payers:[{familyId:'f1',amount:9885}],lines:twoLines(8343,1542),notes:'',receiptIds:[],status:'posted',version:0,
   entryCurrency:'USD',entryTotal:10544,entryRate:RATE},0,'e3')))
   .toThrow(/single-item expense or a scanned receipt/);
 });
});
