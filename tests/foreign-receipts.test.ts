import {describe,it,expect} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {SplitEditor,compileSplit} from '../apps/web/src/split.js';
import {Expenses} from '../apps/web/src/expenses.js';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../apps/server/src/store.js';
import {claimReceipt,processReceipt,readReceiptCurrency} from '../apps/server/src/receipt.js';
import {convertAmounts,convertCents,expenseSchema} from '../packages/domain/src/model.js';
import {draftFromReceipt,expenseFromDraft,rateText,restoreDraft,reviewSummary,withCurrency,CUSTOM,type ReceiptDraft} from '../apps/web/src/receipt-draft.js';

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
 it('does not read another country\'s dollar as a US dollar',()=>{
  // CA$100 converted at the USD rate overcharges by about a third; MX$100 by roughly twentyfold.
  for(const printed of ['CA$','C$','CAD$','CAD $','A$','AU$','AUD$','NZ$','MX$','HK$','S$','R$'])
   expect([printed,readReceiptCurrency(printed,'EUR')]).toEqual([printed,'EUR']);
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
 it('will not round a charge into a refund when the spare cent runs the other way',()=>{
  // Negative drift with one positive amount present. Anything that ranks every row together and
  // takes the largest remainder — rather than only rows whose remainder runs the right way —
  // takes the cent off the +2 charge and reports it as a refund.
  expect(convertAmounts([2,-1,-1,-1,-1],.4,convertCents(-2,.4))).toEqual([0,-1,0,0,0]);
 });
 it('will not round a refund into a charge when the spare cent runs the other way',()=>{
  // The mirror of the case above. Round 2 found only the negative-drift half was covered, so a
  // filter that let every row through for positive drift still passed: it turned a -2 refund into
  // a +1 charge with nothing failing.
  expect(convertAmounts([-2,1,1,1,1],.4,convertCents(2,.4))).toEqual([0,1,0,0,0]);
 });
 it('keeps every amount adding up for any safe-integer input, not just realistic ones',()=>{
  // Summing the truncated amounts in binary64 loses a unit at the top of the safe range and
  // invents a cent of drift. Conservation of money must not depend on the amounts being small.
  const parts=[4503599627370496,4503599627370497,-4503599627370496,-4503599627370496];
  // Summed in binary64 these come to 0; summed exactly they come to 1. The exact answer is the
  // one that counts, and the converted amounts must add up to it.
  const exact=parts.reduce((n,v)=>n+BigInt(v),0n);
  expect(parts.reduce((n,v)=>n+v,0)).not.toBe(Number(exact));
  const total=convertCents(Number(exact),1);
  expect(convertAmounts(parts,1,total).reduce((n,v)=>n+BigInt(v),0n)).toBe(BigInt(total));
 });
 it('adds up exactly when the amounts genuinely run both ways',()=>{
  const parts=[1995,-500,1000,-250,375];
  const total=convertCents(parts.reduce((n,v)=>n+v,0),RATE);
  expect(convertAmounts(parts,RATE,total).reduce((n,v)=>n+v,0)).toBe(total);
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
  expect(rateText(draft,trip)).toBe('0.9375');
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
 it('converts a split by family inside one item',()=>{
  const draft=build();
  const items=draft.items.map((item,index)=>index===0
   ?{...item,target:CUSTOM,custom:{mode:'families' as const,weights:[],fixed:[{familyId:'f1',amount:500}],personFixed:[],people:1}}
   :item);
  expect(reviewSummary({...draft,items},trip).problems).toEqual([]);
  const [line]=expenseFromDraft({...draft,items},trip,'r',key).lines,[split]=line.splits;
  expect([...split.fixed,...split.personFixed].reduce((n,f)=>n+f.amount,0)).toBe(line.amount);
 });
 it('converts an amount fixed per PERSON together with the rest of its item',()=>{
  const draft=build();
  const items=draft.items.map((item,index)=>index===0
   ?{...item,target:CUSTOM,custom:{mode:'exact' as const,weights:[],fixed:[],personFixed:[{personId:'p1',amount:995}],people:1}}
   :item);
  expect(reviewSummary({...draft,items},trip).problems).toEqual([]);
  const [line]=expenseFromDraft({...draft,items},trip,'r',key).lines,[split]=line.splits;
  expect([...split.fixed,...split.personFixed].reduce((n,f)=>n+f.amount,0)).toBe(line.amount);
 });
 it('catches a mismatch that conversion would have hidden',()=>{
  // $10.00 of items against a $10.01 total. Both convert to the same 400 trip cents at this rate,
  // so a check made AFTER converting would see no difference at all and wave it through.
  const draft={...build(),rate:'0.4',total:'10.01',
   items:[{key:key(),label:'Toast',amount:'10.00',target:'',needsTarget:false}]};
  expect(convertCents(1000,.4)).toBe(convertCents(1001,.4));
  const summary=reviewSummary(draft,trip);
  expect(summary.ready).toBe(false);
  expect(summary.problems.join(' ')).toMatch(/Items are .* below the receipt total/);
 });
 it('names the shortfall in the currency printed on the receipt',()=>{
  const draft=build();
  const summary=reviewSummary({...draft,items:[{...draft.items[0],amount:'1.00'}]},trip);
  expect(summary.problems.join(' ')).toContain('$');
  expect(summary.problems.join(' ')).not.toContain('€');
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
  const trip=tripWith({foreignRate:RATE}),old=draftFromReceipt(receiptWith({currency:undefined}),trip,'2026-03-03',key);
  expect(old.currency).toBe('EUR');
  expect(rateText(old,trip)).toBe('');
 });
 it('fills in a draft saved before the currency was recorded',()=>{
  const fresh=build();
  const saved={...fresh,currency:undefined,rate:undefined} as unknown as ReceiptDraft;
  const restored=restoreDraft(saved,fresh);
  expect(restored.currency).toBe('USD');
  expect(rateText(restored,trip)).toBe('0.9375');
 });
});

describe('correcting a currency the scan got wrong',()=>{
 const trip=tripWith({foreignRate:RATE});
 it('can be switched to the other currency, keeping the trip rate',()=>{
  const draft=draftFromReceipt(receiptWith({currency:'EUR'}),trip,'2026-03-03',key);
  expect(draft.currency).toBe('EUR');
  const fixed=withCurrency(draft,'USD');
  expect(fixed.currency).toBe('USD');
  expect(rateText(fixed,trip)).toBe('0.9375');
 });
 it('drops the rate when it is switched back to the trip currency',()=>{
  const draft=draftFromReceipt(receiptWith({currency:'USD'}),trip,'2026-03-03',key);
  const back=withCurrency({...draft,rate:'0.8'},'EUR');
  expect(back.currency).toBe('EUR');expect(rateText(back,trip)).toBe('');
 });
 it('builds a plain trip-currency expense once the currency is corrected',()=>{
  const draft=draftFromReceipt(receiptWith({currency:'USD',total:1000,items:[{label:'Coffee',amount:1000}]}),trip,'2026-03-03',key);
  const corrected=withCurrency({...draft,payer:'f1',items:draft.items.map(i=>({...i,target:'',needsTarget:false}))},'EUR');
  const expense=expenseFromDraft(corrected,trip,'r',key);
  expect(expense.entryCurrency).toBeUndefined();
  expect(expense.total).toBe(1000);
 });
 it('accepts a rate typed with a leading dot',()=>{
  const draft=draftFromReceipt(receiptWith({currency:'USD'}),trip,'2026-03-03',key);
  const summary=reviewSummary({...draft,payer:'f1',rate:'.9375',items:draft.items.map(i=>({...i,target:'',needsTarget:false}))},trip);
  expect(summary.rate).toBe(.9375);
 });
 it('says so before submitting when the converted amount rounds away to nothing',()=>{
  const draft=draftFromReceipt(receiptWith({currency:'USD',total:1,items:[{label:'Sweet',amount:1}]}),trip,'2026-03-03',key);
  const summary=reviewSummary({...draft,payer:'f1',rate:'0.4',items:draft.items.map(i=>({...i,target:'',needsTarget:false}))},trip);
  expect(summary.ready).toBe(false);
  expect(summary.problems.join(' ')).toContain('rounds to nothing in EUR');
 });
 it('says so before submitting when the converted amount cannot be recorded',()=>{
  const draft=draftFromReceipt(receiptWith({currency:'USD',total:50000000,items:[{label:'Villa',amount:50000000}]}),trip,'2026-03-03',key);
  const summary=reviewSummary({...draft,payer:'f1',rate:'10',items:draft.items.map(i=>({...i,target:'',needsTarget:false}))},trip);
  expect(summary.ready).toBe(false);
  expect(summary.problems.join(' ')).toContain('too large to record');
 });
 it('refuses a receipt that comes to nothing instead of posting an expense nobody can undo',()=>{
  const draft=draftFromReceipt(receiptWith({currency:'EUR',total:0,items:[{label:'Comped',amount:0}]}),trip,'2026-03-03',key);
  const summary=reviewSummary({...draft,payer:'f1',items:draft.items.map(i=>({...i,target:'',needsTarget:false}))},trip);
  expect(summary.ready).toBe(false);
  expect(summary.problems.join(' ')).toContain('nothing on it cannot be posted');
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
  store.mutate(owner,trip.id,cmd('trip',{foreignRate:RATE},store.getTrip(owner,trip.id).version,'open'));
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
 it('still lets a zero-share DRAFT be voided, as it could before',()=>{
  // The first attempt at the guard above refused every non-draft save, which left a zero-share
  // draft that no role could clear — the same trap moved somewhere new.
  const {store,tripId,cmd}=setup();
  store.mutate(owner,tripId,cmd('expense',{id:'e8',title:'Placeholder',date:'2026-12-20',category:'food',total:0,
   payers:[{familyId:'f1',amount:0}],lines:twoLines(0,0),notes:'',receiptIds:[],status:'draft',version:0},0,'e8'));
  const find=()=>{const e=store.getTrip(owner,tripId).expenses.find((x:any)=>x.id==='e8');if(!e)throw new Error('draft e8 was not saved');return e;};
  const saved=find();
  expect(()=>store.mutate(owner,tripId,cmd('expense',{id:'e8',title:'Placeholder',date:'2026-12-20',category:'food',total:0,
   payers:[{familyId:'f1',amount:0}],lines:twoLines(0,0),notes:'',receiptIds:[],status:'void',version:saved.version},saved.version,'e8v'))).not.toThrow();
  expect(find().status).toBe('void');
 });
 it('refuses a posted expense whose every share is zero, which nothing could later undo',()=>{
  const {store,tripId,cmd}=setup();
  expect(()=>store.mutate(owner,tripId,cmd('expense',{id:'e9',title:'Comped',date:'2026-12-20',category:'food',total:0,
   payers:[{familyId:'f1',amount:0}],lines:twoLines(0,0),notes:'',receiptIds:['r'],status:'posted',version:0},0,'e9')))
   .toThrow(/needs an amount before it can be posted/);
 });
 it('still refuses one on a hand-made expense with several items and no receipt',()=>{
  const {store,tripId,cmd}=setup();
  expect(()=>store.mutate(owner,tripId,cmd('expense',{id:'e2',title:'Breakfast',date:'2026-12-20',category:'food',total:9885,
   payers:[{familyId:'f1',amount:9885}],lines:twoLines(8343,1542),notes:'',receiptIds:[],status:'posted',version:0,
   entryCurrency:'USD',entryTotal:10544,entryRate:RATE},0,'e3')))
   .toThrow(/single-item expense or a scanned receipt/);
 });
});

describe('guards that only show themselves when something is wrong',()=>{
 it('reports a bad rate or amount as a refusal, never as a crash',()=>{
  // Zod still runs the object-level check when a field has already failed, so an unguarded
  // convertCents there throws out of validation and the server answers 500 to a plain 400.
  const base={id:'e1',title:'X',date:'2026-12-20',category:'food' as const,total:100,
   payers:[{familyId:'f1',amount:100}],
   lines:[{id:'l1',label:'X',amount:100,splits:[{amount:100,eventId:null,weights:[{id:'p1',weight:1}],fixed:[],personFixed:[]}]}],
   notes:'',receiptIds:[],status:'posted' as const,version:0};
  for(const bad of [{entryRate:0},{entryRate:-1},{entryRate:1e21},{entryRate:0.0000001},{entryTotal:1e21},{entryTotal:-1e21}]){
   const value={...base,entryCurrency:'USD',entryTotal:100,entryRate:.92,...bad};
   expect(()=>expenseSchema.safeParse(value)).not.toThrow();
   expect(expenseSchema.safeParse(value).success).toBe(false);
  }
 });
 it('refuses a converted line that cannot be recorded, even when the total fits',()=>{
  const trip=tripWith({foreignRate:RATE});
  const receipt=receiptWith({currency:'USD',total:1000,items:[{label:'Villa',amount:20000000},{label:'Refund',amount:-19999000}]});
  const draft=draftFromReceipt(receipt,trip,'2026-03-03',key);
  const summary=reviewSummary({...draft,payer:'f1',rate:'10',items:draft.items.map(i=>({...i,target:'',needsTarget:false}))},trip);
  expect(summary.ready).toBe(false);
  expect(summary.problems.join(' ')).toContain('too large to record');
 });
 it('accepts a receipt whose items cancel out, because its shares are not all zero',()=>{
  // The rule is about SHARES being zero, not about the total coming to zero. A deposit and its
  // return net to nothing and are a perfectly ordinary receipt.
  const trip=tripWith({});
  const receipt=receiptWith({currency:'EUR',total:0,items:[{label:'Deposit',amount:500},{label:'Returned',amount:-500}]});
  const draft=draftFromReceipt(receipt,trip,'2026-03-03',key);
  const summary=reviewSummary({...draft,payer:'f1',items:draft.items.map(i=>({...i,target:'',needsTarget:false}))},trip);
  expect(summary.problems.join(' ')).not.toContain('nothing on it');
 });
 it('refuses a converted amount that leaves the range cents are counted in',()=>{
  // The inputs are each a safe integer and they do add up, so the entry check lets them through.
  // Only the check on what comes OUT can catch this.
  const part=9007199254740991;
  expect(Number.isSafeInteger(part)).toBe(true);
  expect(()=>convertAmounts([part],2,convertCents(part,2))).toThrow(/out of range/);
 });
 it('reads a lowercase or padded currency the same as a printed one',()=>{
  expect(readReceiptCurrency('usd','EUR')).toBe('USD');
  expect(readReceiptCurrency(' US $ ','EUR')).toBe('USD');
  expect(readReceiptCurrency('eur','USD')).toBe('EUR');
 });
 it('accepts a rate typed with a comma, as the rest of the app does',()=>{
  const trip=tripWith({foreignRate:RATE});
  const draft=draftFromReceipt(receiptWith({currency:'USD'}),trip,'2026-03-03',key);
  const summary=reviewSummary({...draft,payer:'f1',rate:'0,9375',items:draft.items.map(i=>({...i,target:'',needsTarget:false}))},trip);
  expect(summary.rate).toBe(.9375);
 });
 it('clears the currency when photos are combined and read again',()=>{
  const store=new Store(new DatabaseSync(':memory:'));
  store.addUser(owner);
  const trip=store.createTrip(owner,'Trip','2026-12-18','2026-12-28','classic',false,'EUR');
  const fresh=store.getTrip(owner,trip.id);
  for(const id of ['ra','rb'])fresh.receipts.push({id,status:'review',items:[],total:1000,merchant:'M',date:'',currency:'USD',error:null,version:1,authorId:owner.id,pages:1} as any);
  store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(fresh),trip.id);
  const merged=store.mergeReceipts(owner,trip.id,[{id:'ra',pages:1,version:1},{id:'rb',pages:1,version:1}],2);
  expect(merged.receipts.find((r:any)=>r.id==='ra')?.currency).toBeUndefined();
 });
 it('accepts a posted expense that nets to nothing but has real shares in it',()=>{
  // The server rule is about every SHARE being zero. A deposit and its return net to nothing, and
  // allocate to real people, so there is nothing to deadlock and nothing to refuse.
  const store=new Store(new DatabaseSync(':memory:'));
  store.addUser(owner);
  const trip=store.createTrip(owner,'Trip','2026-12-18','2026-12-28','classic',false,'EUR');
  const cmd=(entity:any,value:unknown,expectedVersion:number,mutationId:string)=>({entity,value,expectedVersion,mutationId,action:'save' as const});
  store.mutate(owner,trip.id,cmd('family',{id:'f1',name:'Avery',version:0},0,'f1'));
  store.mutate(owner,trip.id,cmd('person',{id:'p1',name:'Robin',familyId:'f1',weight:1,email:'',version:0},0,'p1'));
  const line=(id:string,amount:number)=>({id,label:'Deposit',amount,splits:[{amount,eventId:null,weights:[{id:'p1',weight:1}],fixed:[],personFixed:[]}]});
  expect(()=>store.mutate(owner,trip.id,cmd('expense',{id:'ez',title:'Deposit and return',date:'2026-12-20',category:'other',total:0,
   payers:[{familyId:'f1',amount:0}],lines:[line('l1',500),line('l2',-500)],notes:'',receiptIds:[],status:'posted',version:0},0,'ez'))).not.toThrow();
 });
 it('still refuses a foreign reading on a single line split several ways with no receipt',()=>{
  const store=new Store(new DatabaseSync(':memory:'));
  store.addUser(owner);
  const trip=store.createTrip(owner,'Trip','2026-12-18','2026-12-28','classic',false,'EUR');
  const cmd=(entity:any,value:unknown,expectedVersion:number,mutationId:string)=>({entity,value,expectedVersion,mutationId,action:'save' as const});
  store.mutate(owner,trip.id,cmd('family',{id:'f1',name:'Avery',version:0},0,'f1'));
  store.mutate(owner,trip.id,cmd('person',{id:'p1',name:'Robin',familyId:'f1',weight:1,email:'',version:0},0,'p1'));
  store.mutate(owner,trip.id,cmd('trip',{foreignRate:RATE},store.getTrip(owner,trip.id).version,'open'));
  const split=(amount:number)=>({amount,eventId:null,weights:[{id:'p1',weight:1}],fixed:[],personFixed:[]});
  expect(()=>store.mutate(owner,trip.id,cmd('expense',{id:'ex',title:'X',date:'2026-12-20',category:'food',total:9885,
   payers:[{familyId:'f1',amount:9885}],lines:[{id:'l1',label:'X',amount:9885,splits:[split(5000),split(4885)]}],
   notes:'',receiptIds:[],status:'posted',version:0,entryCurrency:'USD',entryTotal:10544,entryRate:RATE},0,'ex')))
   .toThrow(/single-item expense or a scanned receipt/);
 });
});

describe('what a person actually sees',()=>{
 it.each(['equal','exact','percent','shares','adjust','families'] as const)('previews a foreign %s split in the currency it was typed in',mode=>{
  const trip=tripWith({foreignRate:RATE});
  const value={mode,people:['p1','p2'],families:['f1','f2'],exact:{p1:'3.00',p2:'7.00'},
   percent:{p1:'50',p2:'50'},shares:{p1:'1',p2:'1'},adjust:{p1:'1.00',p2:'1.00'}};
  const dollars=renderToStaticMarkup(createElement(SplitEditor,{trip,people:trip.people,total:1000,value,onChange:()=>{},currency:'USD' as const}));
  // Not one euro sign anywhere on a screen whose every amount was typed in dollars. Percent and
  // share modes show money only in their preview, so the euro check is the one that always bites.
  expect(dollars).not.toContain('€');
 });
 it('still follows the trip currency when it is given none',()=>{
  const trip=tripWith({foreignRate:RATE});
  const value={mode:'equal' as const,people:['p1','p2'],families:[],exact:{},percent:{},shares:{},adjust:{}};
  const euros=renderToStaticMarkup(createElement(SplitEditor,{trip,people:trip.people,total:1000,value,onChange:()=>{}}));
  expect(euros).toContain('€5.00');
  expect(euros).not.toContain('$');
 });
 it('keeps a restored draft usable when its stored currency makes no sense',()=>{
  const trip=tripWith({foreignRate:RATE});
  const fresh=draftFromReceipt(receiptWith({currency:'USD'}),trip,'2026-03-03',key);
  for(const bogus of ['GBP','','usd',null,undefined,42]){
   const restored=restoreDraft({...fresh,currency:bogus} as any,fresh);
   expect([bogus,restored.currency]).toEqual([bogus,'USD']);
  }
  // A currency it DOES know is kept, because a person may have corrected it by hand.
  expect(restoreDraft({...fresh,currency:'EUR'},fresh).currency).toBe('EUR');
 });
});

describe('the screens show the currency each amount is really in',()=>{
 const render=(trip:any,extra:Record<string,unknown>={})=>renderToStaticMarkup(createElement(Expenses,{
  trip,user:{id:'u',email:'a@example.invalid',name:'A',admin:true} as any,role:'organizer',save:(async()=>trip) as any,
  onScan:()=>{},onReceiptAction:()=>{},busy:false,...extra} as any));
 const tripWithReceipts=(receipts:any[])=>tripWith({receipts,
  expenses:[{id:'x',title:'Dinner',date:'2026-03-03',category:'food',total:2000,payers:[{familyId:'f1',amount:2000}],
   lines:[{id:'l',label:'x',amount:2000,splits:[{amount:2000,eventId:null,weights:[{id:'p1',weight:1}],fixed:[],personFixed:[]}]}],
   allocations:[{personId:'p1',familyId:'f1',amount:2000}],notes:'',receiptIds:[],status:'posted',version:1,authorId:'u'}]});

 it('shows a dollar receipt in the inbox as dollars, not euros',()=>{
  const html=render(tripWithReceipts([receiptWith({id:'r1',currency:'USD',total:10544,items:[{label:'Food',amount:10544}]})]));
  expect(html).toContain('$105.44');
  expect(html).not.toContain('€105.44');
 });
 it('never adds a dollar receipt into the euro figure waiting to be checked',()=>{
  const html=render(tripWithReceipts([
   receiptWith({id:'r1',currency:'USD',total:10544,items:[{label:'Food',amount:10544}]}),
   receiptWith({id:'r2',currency:'EUR',total:2000,items:[{label:'Brot',amount:2000}]})]));
  // €20.00 is waiting; the $105.44 is counted separately, never added in as if it were euros.
  expect(html).toContain('€20.00 in receipts to check');
  expect(html).not.toContain('€125.44');
  expect(html).toContain('1 receipt to check in another currency');
 });
 it('names an uneven exact split in the currency it was typed in',()=>{
  const trip=tripWith({});
  const value={mode:'exact' as const,people:['p1','p2'],families:[],exact:{p1:'1.00'},percent:{},shares:{},adjust:{}};
  const result=compileSplit(value,trip.people,500,trip,'USD');
  expect('error' in result?result.error:'').toContain('$');
  expect('error' in result?result.error:'').not.toContain('€');
 });
});

describe('small guards that only matter when something is odd',()=>{
 it('refuses amounts that are not whole cents, however they cancel out',()=>{
  expect(()=>convertAmounts([1e20,-1e20],.000001,0)).toThrow(/Invalid cents/);
 });
 it('has nothing to convert when there is nothing to convert',()=>{
  expect(convertAmounts([],1,500)).toEqual([]);
 });
 it('keeps a rate someone typed when the currency is chosen again',()=>{
  const trip=tripWith({foreignRate:RATE});
  const draft=draftFromReceipt(receiptWith({currency:'USD'}),trip,'2026-03-03',key);
  expect(withCurrency({...draft,rate:'0.8'},'USD').rate).toBe('0.8');
 });
 it('takes the trip rate for a stored one that is not even text',()=>{
  const trip=tripWith({foreignRate:RATE});
  const fresh=draftFromReceipt(receiptWith({currency:'USD'}),trip,'2026-03-03',key);
  expect(rateText(restoreDraft({...fresh,rate:42} as any,fresh),trip)).toBe('0.9375');
 });
 // A rate cleared offline reaches the screens as null until the server has caught up.
 it.each([null,undefined])('leaves the rate empty while the trip has none (%s), and takes a later one',none=>{
  const closed=tripWith({foreignRate:none}),receipt=receiptWith({currency:'USD'});
  const waiting=draftFromReceipt(receipt,closed,'2026-03-03',key);
  expect(rateText(waiting,closed)).toBe('');
  expect(rateText(withCurrency(withCurrency(waiting,'EUR'),'USD'),closed)).toBe('');
  const open=tripWith({foreignRate:RATE}),fresh=draftFromReceipt(receipt,open,'2026-03-03',key),restored=restoreDraft({...waiting,title:'Edited'},fresh);
  expect(restored).toMatchObject({title:'Edited',currency:'USD'});expect(rateText(restored,open)).toBe('0.9375');
 });
 it.each(['','null','undefined','0','abc'])('takes the trip rate for an unusable saved one (%j)',rate=>{
  const trip=tripWith({foreignRate:RATE}),fresh=draftFromReceipt(receiptWith({currency:'USD'}),trip,'2026-03-03',key);
  expect(rateText(restoreDraft({...fresh,rate},fresh),trip)).toBe('0.9375');
 });
 it('keeps a usable saved rate, and gives a draft corrected to the trip currency none',()=>{
  const fresh=draftFromReceipt(receiptWith({currency:'USD'}),tripWith({foreignRate:RATE}),'2026-03-03',key);
  expect(restoreDraft({...fresh,rate:'0,8'},fresh).rate).toBe('0,8');
  const corrected=restoreDraft({...fresh,currency:'EUR',rate:''},fresh);expect(corrected.currency).toBe('EUR');expect(corrected.rate).toBeUndefined();
 });
 it('accepts a posted expense whose shares cancel inside one line',()=>{
  const store=new Store(new DatabaseSync(':memory:'));
  store.addUser(owner);
  const trip=store.createTrip(owner,'Trip','2026-12-18','2026-12-28','classic',false,'EUR');
  const cmd=(entity:any,value:unknown,expectedVersion:number,mutationId:string)=>({entity,value,expectedVersion,mutationId,action:'save' as const});
  store.mutate(owner,trip.id,cmd('family',{id:'f1',name:'Avery',version:0},0,'f1'));
  store.mutate(owner,trip.id,cmd('person',{id:'p1',name:'Robin',familyId:'f1',weight:1,email:'',version:0},0,'p1'));
  // One line of zero, made of two shares that cancel. A rule written against the LINE total rather
  // than the shares would call this empty and refuse it.
  const split=(amount:number)=>({amount,eventId:null,weights:[{id:'p1',weight:1}],fixed:[],personFixed:[]});
  expect(()=>store.mutate(owner,trip.id,cmd('expense',{id:'ey',title:'Nets out',date:'2026-12-20',category:'other',total:0,
   payers:[{familyId:'f1',amount:0}],lines:[{id:'l1',label:'x',amount:0,splits:[split(500),split(-500)]}],
   notes:'',receiptIds:[],status:'posted',version:0},0,'ey'))).not.toThrow();
 });
 it('refuses a converted total that is too large even when one line is in range',()=>{
  const trip=tripWith({foreignRate:RATE});
  const receipt=receiptWith({currency:'USD',total:40000000,items:[{label:'A',amount:20000000},{label:'B',amount:20000000}]});
  const draft=draftFromReceipt(receipt,trip,'2026-03-03',key);
  const summary=reviewSummary({...draft,payer:'f1',rate:'4',items:draft.items.map(i=>({...i,target:'',needsTarget:false}))},trip);
  expect(summary.problems.join(' ')).toContain('too large to record');
 });
});
