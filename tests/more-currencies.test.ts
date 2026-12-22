import {randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {afterAll,beforeAll,beforeEach,describe,expect,it} from 'vitest';
import {createApp} from '../apps/server/src/app.js';
import {readAmount} from '../apps/server/src/mcp.js';
import {claimReceipt,normalizeReceiptDate,processReceipt,receiptCurrency,receiptPage} from '../apps/server/src/receipt.js';
import {InputError,Store} from '../apps/server/src/store.js';
import {ApiError} from '../apps/web/src/api.js';
import {errorText} from '../apps/web/src/i18n/errors.js';
import {setLanguage} from '../apps/web/src/language.js';
import {classifyFailure} from '../apps/web/src/offline.js';
import {buildStatements,statementCsv} from '../apps/web/src/statements.js';
import {allocateExpense,balances,settle} from '../packages/domain/src/accounting.js';
import {convertAmounts,convertCents,convertParts,currenciesInUse,entryOf,expenseSchema,EXTRA_CURRENCIES,receiptReading,sameExpenseEntry,tripRate,type ExtraCurrency,type Trip} from '../packages/domain/src/model.js';
import {settleStatus} from '../packages/domain/src/settle-status.js';
import {command,currencyTrip,expense,organizer,scanned,sent} from './support/currency-trip.js';

/** All rates are invented. The worked amounts are those of docs/testing/currency-cases.md. */
const RATES:Record<ExtraCurrency,number>={GBP:1.17,CHF:1.0725,CAD:.62,AUD:.61,SEK:.0873,NOK:.0851,DKK:.134,PLN:.2347,CZK:.0404};
const paid=(currency:string,total:number,rate=RATES[currency as ExtraCurrency])=>({paid:{currency,total,rate}});
const pounds=(over:Record<string,unknown>={})=>expense(11993,{...paid('GBP',10250),...over});
const balance=(trip:Trip)=>settleStatus(trip,'2026-03-10').balances;

describe('worked amounts',()=>{
 it.each([
  ['GBP',10250,1.17,11993],['GBP',-4567,1.17,-5343],['GBP',10250,1.2715,13033],['CHF',4735,1.0725,5078],['CAD',10544,.62,6537],
  ['AUD',8640,.61,5270],['SEK',24900,.0873,2174],['NOK',39900,.0851,3395],['DKK',74600,.134,9996],['PLN',18999,.2347,4459],
  ['CZK',100000,.0404,4040],['CZK',1000000,.040404,40404],['CZK',13,.0404,1],['CZK',100_000_000,.0404,4_040_000],
 ] as const)('%s %i at %f is %i',(currency,amount,rate,total)=>{
  expect(convertCents(amount,rate)).toBe(total);
  expect(expenseSchema.safeParse(expense(total,paid(currency,amount,rate))).success).toBe(true);
 });
 it('refuses what rounds to nothing and what is over the limit',()=>{
  expect(expenseSchema.safeParse(expense(0,paid('CZK',12))).success).toBe(false);
  expect(expenseSchema.safeParse(expense(4_040_000,paid('CZK',100_000_001))).success).toBe(false);
 });
 it('keeps the parts of one amount together',()=>{
  expect(convertParts([6000,4250],1.17,11993)).toEqual([7020,4973]);
  expect(convertParts([33333,33333,33334],.0404,4040)).toEqual([1347,1346,1347]);
  expect(convertAmounts([15950,8975,-25],.0873,2174)).toEqual([1392,784,-2]);
  expect(convertAmounts([2890,1848,-3],1.0725,5078)).toEqual([3099,1982,-3]);
 });
});

describe('the paid field',()=>{
 it.each([
  ['EUR',paid('EUR',11993,1)],['USD',paid('USD',11993,1)],['an unknown currency',paid('JPY',10250,1.17)],['beside an entry field',{...paid('GBP',10250),entryCurrency:'USD',entryTotal:11993,entryRate:1}],
  ['a rate of zero',paid('GBP',10250,0)],['a negative rate',paid('GBP',10250,-1)],['a rate over the limit',paid('GBP',10250,1000.1)],['seven decimals',paid('GBP',10250,1.1700001)],['a huge rate',paid('GBP',10250,1e21)],
  ['another total',paid('GBP',10251)],['the wrong sign',paid('GBP',-10250)],['a fraction of a cent',paid('GBP',10250.5)],['no rate',{paid:{currency:'GBP',total:10250}}],['a word',{paid:'GBP'}],['a list',{paid:[]}],
 ])('refuses %s with an explanation, never a crash',(_name,over)=>{
  expect(()=>expenseSchema.safeParse(expense(11993,over))).not.toThrow();
  expect(expenseSchema.safeParse(expense(11993,over)).success).toBe(false);
 });
 it('is read the same way as the older three fields',()=>{
  const old={entryCurrency:'USD' as const,entryTotal:100,entryRate:.92},now={paid:{currency:'GBP' as const,total:100,rate:1.17}};
  expect(entryOf(old)).toEqual({currency:'USD',total:100,rate:.92});
  expect(entryOf(now)).toEqual(now.paid);
  expect([entryOf({}),entryOf({paid:null})]).toEqual([undefined,undefined]);
  const both=[expense(117,now),expense(117,{paid:{rate:1.17,currency:'GBP',total:100}}),expense(117,{paid:{...now.paid,rate:1.170001}}),expense(117)] as any[];
  expect(both.map(e=>sameExpenseEntry(both[0],e))).toEqual([true,true,false,false]);
 });
});

describe('trip rates',()=>{
 it('changes only the currencies sent, and removes the field with the last one',()=>{
  const t=currencyTrip();
  t.settings({rates:{GBP:1.17}});t.settings({rates:{CHF:1.0725,SEK:null}});
  expect(t.trip().rates).toEqual({GBP:1.17,CHF:1.0725});
  t.settings({name:'Lakes',foreignRate:.92});
  expect(t.trip()).toMatchObject({name:'Lakes',foreignRate:.92,rates:{GBP:1.17,CHF:1.0725}});
  t.settings({rates:{GBP:null}});expect(t.trip().rates).toEqual({CHF:1.0725});
  t.settings({rates:{CHF:null}});expect('rates' in t.trip()).toBe(false);
 });
 it.each([{EUR:1},{USD:.92},{JPY:.006},{__proto__x:1},{GBP:0},{GBP:-1},{GBP:1000.1},{GBP:1.1700001},{GBP:'1.17'},'GBP',null,[1]])('refuses %j',rates=>{
  const t=currencyTrip();
  expect(()=>t.settings({rates})).toThrow(InputError);
  expect(t.trip().rates).toBeUndefined();
 });
 it('counts a damaged rate as none',()=>{
  for(const bad of ['1',0,null,-1,1e9,{}] as any[]){
   expect(tripRate({currency:'EUR',rates:{GBP:bad}},'GBP')).toBeUndefined();
   expect(tripRate({currency:'EUR',foreignRate:bad},'USD')).toBeUndefined();
  }
  expect(tripRate({currency:'EUR',rates:null},'GBP')).toBeUndefined();
  const t=currencyTrip();t.put(trip=>{trip.rates={GBP:'1'};});
  expect(()=>t.save('expense',expense(10250,paid('GBP',10250,1)))).toThrow(/not taking GBP/);
 });
 it('names the currencies in use, the trip currency included',()=>{
  expect(currenciesInUse({})).toEqual(['EUR']);
  expect(currenciesInUse({currency:'USD',foreignRate:1.1,rates:{SEK:.09}})).toEqual(['EUR','USD','SEK']);
 });
});

describe('storing a paid amount',()=>{
 it.each(EXTRA_CURRENCIES)('takes %s only while the trip has its rate',currency=>{
  const t=currencyTrip(),total=convertCents(10000,RATES[currency]),value=expense(total,paid(currency,10000)),closed=new RegExp(`not taking ${currency} amounts.*rate`);
  t.settings({foreignRate:.92,rates:Object.fromEntries(EXTRA_CURRENCIES.filter(c=>c!==currency).map(c=>[c,RATES[c]]))});
  expect(()=>t.save('expense',value)).toThrow(closed);
  expect(()=>t.save('stay',{id:'s1',name:'Flat',from:'2026-03-02',to:'2026-03-05',expenseId:'e1',version:0,bookingExpense:{...value,category:'stay'}})).toThrow(closed);
  t.put(trip=>{trip.receipts.push(scanned());});
  expect(()=>t.save('expense',{...value,receiptIds:['r1']})).toThrow(closed);
  expect(t.trip()).toMatchObject({expenses:[],receipts:[{status:'review',version:1}]});
  t.settings({rates:{[currency]:RATES[currency]}});
  t.save('expense',value);
  expect(t.find()).toMatchObject({total,...paid(currency,10000)});
  expect('entryCurrency' in t.find()).toBe(false);
 });
 it('leaves every byte of a trip without the new fields alone, apart from the change',()=>{
  const t=currencyTrip();
  t.settings({foreignRate:.92});
  t.save('expense',expense(7314,{entryCurrency:'USD',entryTotal:7950,entryRate:.92}));t.save('expense',expense(5000,{id:'e2'}));
  const raw=()=>String((t.store.db.prepare('SELECT data FROM trips').get() as any).data),before=raw();
  expect(before).not.toMatch(/"(paid|rates|reading)"/);
  t.save('expense',{...sent(t.find('e2')),title:'Lunch'},1);
  const after=JSON.parse(raw()),expected=JSON.parse(before);
  Object.assign(expected.expenses[1],{title:'Lunch',version:2});expected.version++;expected.activity=after.activity;
  expect(raw()).toBe(JSON.stringify(expected));
 });
 it('keeps the ledger exact through a trip, and still when a rate changes or goes',()=>{
  const t=currencyTrip(),cedar=()=>balance(t.trip()).cedar;
  t.settings({rates:{GBP:1.17,SEK:.0873}});
  t.save('expense',{...pounds(),payers:[{familyId:'cedar',amount:7020},{familyId:'elm',amount:4973}]});
  expect(t.find().allocations.map(a=>a.amount)).toEqual([5997,5996]);expect(cedar()).toBe(1023);
  t.put(trip=>{trip.receipts.push(scanned({reading:{printed:'SEK',currency:'SEK',total:24900,items:[],pages:1}}));});
  t.save('expense',expense(2174,{id:'e2',receiptIds:['r1'],...paid('SEK',24900)},[['elm',2174]],[1392,784,-2]));
  expect(cedar()).toBe(-64);
  t.settings({rates:{GBP:1.2,SEK:null}});expect(cedar()).toBe(-64);
  for(const id of ['e1','e2']){t.save('expense',{...sent(t.find(id)),title:'Renamed',notes:'x',date:'2026-03-04'},1);expect(cedar()).toBe(-64);}
  t.save('expense',{...sent(t.find()),status:'void'},2);t.save('expense',{...sent(t.find()),status:'posted'},3);
  expect(cedar()).toBe(-64);
  expect(settle(balance(t.trip())).transfers).toEqual([{from:'cedar',to:'elm',amount:64}]);
  expect([t.find().paid,t.find('e2').paid]).toEqual([paid('GBP',10250).paid,paid('SEK',24900).paid]);
  t.save('expense',expense(-1170,{id:'e3',...paid('GBP',-1000)}));
  expect(cedar()).toBe(-649);
 });
 it('refuses another amount or rate once the rate is gone, even one with the same total',()=>{
  const t=currencyTrip();t.settings({rates:{GBP:1.17}});t.save('expense',pounds());t.settings({rates:{GBP:null}});
  for(const change of [paid('GBP',10250,1.170001),paid('GBP',11993,1),paid('GBP',10251,1.17)]){
   const total=convertCents(change.paid.total,change.paid.rate);
   expect(()=>t.save('expense',expense(total,{...change,version:1}),1)).toThrow(/not taking GBP/);
  }
  t.save('expense',expense(10250,{paid:null,version:1}),1);
  expect(t.find().total).toBe(10250);expect('paid' in t.find()).toBe(false);
  expect(()=>t.save('expense',pounds({version:2}),2)).toThrow(/not taking GBP/);
 });
 it('void and restore cannot rewrite what was paid',()=>{
  const t=currencyTrip();t.settings({rates:{GBP:1.17}});t.save('expense',pounds());
  for(const change of [paid('GBP',11993,1),{paid:null}])expect(()=>t.save('expense',pounds({...change,status:'void',version:1}),1)).toThrow(/Void or restore/);
 });
 it('keeps the recorded shares when a restatement lands on the same total',()=>{
  const t=currencyTrip();t.settings({rates:{GBP:1.17}});t.save('expense',pounds());
  const shares=t.find().allocations;
  t.save('person',{id:'ben',name:'Ben',familyId:'cedar',weight:1,version:1},1);
  t.save('expense',{...sent(t.find()),...paid('GBP',11993,1)},1);
  expect(t.find()).toMatchObject({...paid('GBP',11993,1),allocations:shares});
 });
 it('needs a single item or a receipt, so that a screen can correct it',()=>{
  const t=currencyTrip();t.settings({rates:{GBP:1.17}});
  expect(()=>t.save('expense',expense(11993,paid('GBP',10250),undefined,[10000,1993]))).toThrow(/single-item expense or a scanned receipt/);
 });
});

describe('a client that does not mention what was paid',()=>{
 // Each row of the table in decision 015, as a plain expense and as the booking cost of a stay.
 describe.each(['expense','stay'] as const)('on %s',kind=>{
  const start=()=>{
   const t=currencyTrip(),base={category:kind==='stay'?'stay':'food'};
   t.settings({foreignRate:.92,rates:{GBP:1.17}});
   const send=(value:any,version:number)=>kind==='expense'?t.save('expense',{...value,...base,version},version)
    :t.save('stay',{id:'s1',name:'Flat',from:'2026-03-02',to:'2026-03-05',expenseId:'e1',version,bookingExpense:{...value,...base,version}},version);
   send(pounds(),0);
   return {...t,send};
  };
  it('states it',()=>{const t=start();t.send(expense(11700,paid('GBP',10000)),1);expect(t.find()).toMatchObject({total:11700,...paid('GBP',10000)});});
  it('says null',()=>{const t=start();t.send(expense(10250,{paid:null}),1);expect(t.find().total).toBe(10250);expect('paid' in t.find()).toBe(false);});
  it('states dollars instead',()=>{
   const t=start(),dollars={entryCurrency:'USD',entryTotal:7950,entryRate:.92};
   expect(()=>t.send(expense(7314,{...dollars,...paid('GBP',10250)}),1)).toThrow();
   t.send(expense(7314,dollars),1);expect(t.find()).toMatchObject({total:7314,...dollars});expect('paid' in t.find()).toBe(false);
   t.send(pounds(),2);expect(t.find()).toMatchObject(paid('GBP',10250));expect('entryCurrency' in t.find()).toBe(false);
  });
  it('leaves it out with the total unchanged',()=>{const t=start();t.send(expense(11993,{title:'Renamed'},[['elm',11993]]),1);expect(t.find()).toMatchObject({title:'Renamed',payers:[{familyId:'elm'}],...paid('GBP',10250)});});
  it('leaves it out with another total',()=>{
   const t=start(),before=t.trip();
   expect(()=>t.send(expense(12000),1)).toThrow(InputError);
   expect(()=>t.send(expense(12000),1)).toThrow(/paid in GBP.*Update the app/);
   expect(t.trip()).toEqual(before);
  });
 });
 it('cannot post a receipt read in another or an undetermined currency as the trip currency',()=>{
  for(const reading of [{printed:'£',currency:'GBP',total:10250,items:[],pages:1},{printed:'kr',total:10250,items:[],pages:1}]){
   const t=currencyTrip();t.settings({rates:{GBP:1.17}});t.put(trip=>{trip.receipts.push(scanned({reading}));});
   const post=(over:object,total=10250)=>t.save('expense',expense(total,{receiptIds:['r1'],...over}));
   expect(()=>post({})).toThrow(/which currency/);
   expect(t.trip().receipts[0].status).toBe('review');
   post({paid:null});expect(t.find().total).toBe(10250);
   t.save('expense',{...sent(t.find()),status:'void'},1);
   expect(t.trip().receipts[0]).toMatchObject({status:'review',reading});
   expect(()=>t.save('expense',expense(10250,{id:'e2',receiptIds:['r1']}))).toThrow(/which currency/);
   t.save('expense',{...sent(t.find()),status:'posted'},2);
   expect(t.trip().receipts[0].status).toBe('posted');
  }
 });
 it('may post one whose reading is from fewer photos than the receipt has now',()=>{
  const t=currencyTrip(),reading={printed:'£',currency:'GBP',total:10250,items:[],pages:1};
  t.put(trip=>{trip.receipts.push(scanned({reading,pages:2}));});
  expect(receiptReading(t.trip().receipts[0])).toBeUndefined();
  t.save('expense',expense(10250,{receiptIds:['r1']}));
 });
});

describe('ten thousand random expenses in every currency',()=>{
 const cases=Number(process.env.FINANCIAL_CASES??10_000);
 it.each(EXTRA_CURRENCIES)('%s: parts add up, no part changes sign, balances sum to zero',currency=>{
  let state=0x5f3759df^currency.charCodeAt(0)<<16^currency.charCodeAt(1);
  const random=(max:number)=>{state^=state<<13;state^=state>>>17;state^=state<<5;return (state>>>0)%max;};
  const cut=(total:number,n:number)=>{const at=[0,...Array.from({length:n-1},()=>random(total+1)).sort((a,b)=>a-b),total];return at.slice(1).map((v,i)=>v-at[i]);};
  const add=(values:number[])=>values.reduce((n,v)=>n+v,0),families=['a','b','c'],people=families.flatMap(f=>[{id:f+1,familyId:f},{id:f+2,familyId:f}]);
  let checked=0;
  for(let i=0;i<cases;i++){
   const rate=Number((RATES[currency]*(.5+random(1_000_000)/1_000_000)).toFixed(6)),sign=random(4)?1:-1;
   const amount=1+random(random(10)?200_000:50_000_000),total=convertCents(amount*sign,rate);
   if(!total||Math.abs(total)>100_000_000)continue;
   const contributions=cut(amount,3).map(v=>v*sign);
   // Items run both ways: goods, and a discount or rounding line taken off again.
   const off=random(50),items=[...cut(amount+off,1+random(4)),-off].map(v=>v*sign);
   const payers=convertParts(contributions,rate,total),lines=convertAmounts(items,rate,total);
   for(const [from,to] of [[contributions,payers],[items,lines]]){
    if(add(to)!==total)throw new Error(`${amount} at ${rate} does not add up`);
    to.forEach((v,at)=>{if(v&&Math.sign(v)!==Math.sign(from[at]))throw new Error(`${from[at]} at ${rate} became ${v}`);});
   }
   const weights=people.map(p=>({id:p.id,weight:random(3)/2}));weights[0].weight=1;
   const value={total,payers:families.map((familyId,at)=>({familyId,amount:payers[at]})),splits:lines.map(line=>({amount:line,weights}))};
   const allocations=allocateExpense(value,people),net=balances(families,[{...value,allocations}],[]);
   if(add(allocations.map(a=>a.amount))!==total||add(Object.values(net))!==0)throw new Error(`${amount} at ${rate} loses money`);
   if(convertCents(-amount*sign,rate)!==-total)throw new Error('A refund is not the exact negative');
   checked++;
  }
  expect(checked).toBeGreaterThan(cases*.9);
 },60_000);
 it('no rate change moves a balance',()=>{
  const t=currencyTrip();t.settings({rates:RATES});
  EXTRA_CURRENCIES.forEach((currency,i)=>{const amount=12_345+i*777;t.save('expense',expense(convertCents(amount,RATES[currency]),{id:currency,...paid(currency,amount)},[[i%2?'cedar':'elm',convertCents(amount,RATES[currency])]]));});
  const {expenses}=t.trip(),before=balance(t.trip());
  for(const value of [3.5,.000001,1000,null]){
   t.settings({rates:Object.fromEntries(EXTRA_CURRENCIES.map(c=>[c,value]))});
   expect(t.trip().expenses).toEqual(expenses);expect(balance(t.trip())).toEqual(before);
  }
 });
});

describe('the currency printed on a receipt',()=>{
 const eur=(rates?:Trip['rates'],foreignRate?:number)=>({currency:'EUR' as const,rates,foreignRate});
 it.each([
  ['$',eur(),'USD'],['$',eur(undefined,.92),'USD'],['$',eur({CAD:.62}),'CAD'],['$',eur({CAD:.62},.92),undefined],['$',{currency:'USD' as const,rates:{CAD:.7}},undefined],['$',{currency:'USD' as const},'USD'],['$',eur({GBP:1.17}),'USD'],
  ['CA$',eur(),'CAD'],['C $',eur(),'CAD'],['cad',eur(),'CAD'],['CAD $',eur(),'CAD'],['A$',eur(),'AUD'],['AU$',eur(),'AUD'],['$AUD',eur(),'AUD'],['US$',eur({CAD:.62}),'USD'],['$ USD',eur({CAD:.62}),'USD'],
  ['kr',eur({DKK:.134}),'DKK'],['kr.',eur({DKK:.134,SEK:.09}),undefined],['kr',eur(),undefined],['kr DKK',eur(),'DKK'],['SEK',eur(),'SEK'],['nok',eur(),'NOK'],
  ['£',eur(),'GBP'],['GBP £',eur(),'GBP'],['CHF',eur(),'CHF'],['SFr.',eur(),'CHF'],['Fr.',eur(),'CHF'],['Kč',eur(),'CZK'],['KČ',eur(),'CZK'],['Kc\u030c',eur(),'CZK'],['zł',eur(),'PLN'],['PLN',eur(),'PLN'],
  ['€',{currency:'USD' as const},'EUR'],['EUR',eur({GBP:1.17}),'EUR'],['Euro',{currency:'USD' as const},'EUR'],
  ['EUROS',eur(),'EUR'],['€ Euros',{currency:'USD' as const},'EUR'],['US Dollars',eur({CAD:.62}),'USD'],['US DOLLAR',eur(),'USD'],['dollars',eur({CAD:.62}),'CAD'],['Dollar',eur({CAD:.62},.92),undefined],
  ['Pounds',eur(),'GBP'],['POUND',eur(),'GBP'],['Franken',eur(),'CHF'],['złoty',eur(),'PLN'],['zloty',eur(),'PLN'],['zl',eur(),'PLN'],['Kc',eur(),'CZK'],['NZ dollars',eur(),undefined],['Egyptian pounds',eur(),undefined],
  ['NZ$',eur(),undefined],['HK$',eur(),undefined],['R$',eur(),undefined],['S$',eur(),undefined],['MX$',eur(),undefined],['¥',eur(),undefined],['Ft',eur(),undefined],['$ EUR',eur(),undefined],['£ €',eur(),undefined],
  ['',eur(),'EUR'],[undefined,{currency:'USD' as const},'USD'],['none',eur(),'EUR'],['',eur(undefined,.92),'EUR'],['',eur({SEK:.0873}),undefined],['N/A',eur({SEK:.0873}),undefined],
 ] as const)('%s on %j is %s',(printed,trip,expected)=>expect(receiptCurrency(printed,trip)).toBe(expected));
 it('orders the date by the receipt, and leaves it empty where both orders fit',()=>{
  const read=(value:string)=>(['USD','GBP','CAD',null] as const).map(c=>normalizeReceiptDate(value,c));
  expect(read('03/04/26')).toEqual(['2026-03-04','2026-04-03','','']);
  expect(read('12/20/26')).toEqual(['2026-12-20','','2026-12-20','2026-12-20']);
  expect(read('20/12/26')).toEqual(['','2026-12-20','2026-12-20','2026-12-20']);
  expect(read('05/05/26')).toEqual(Array(4).fill('2026-05-05'));
  expect(read('2026-03-04')).toEqual(Array(4).fill('2026-03-04'));
 });
});

describe('scanning a receipt in another currency',()=>{
 async function scan(answer:unknown,rates?:Trip['rates'],before:Record<string,unknown>={}){
  const t=currencyTrip();if(rates)t.settings({rates});
  t.put(trip=>{trip.receipts.push(scanned({status:'queued',merchant:'',date:'',...before}));});
  const dir=await mkdtemp(join(tmpdir(),'splitfairy-currency-'));await mkdir(join(dir,'receipts',t.id),{recursive:true});
  for(let page=1;page<=((before.pages as number)??1);page++)await writeFile(receiptPage(dir,t.id,'r1',page),Buffer.from([1,2,3]));
  let prompt='';
  await processReceipt(t.store,dir,'http://vision.invalid','m',claimReceipt(t.store)!,async(_url,init)=>{prompt=JSON.parse(String(init?.body)).messages[0].content;return answer?new Response(JSON.stringify({message:{content:JSON.stringify(answer)}})):new Response('',{status:500});});
  return {...t,prompt,receipt:t.trip().receipts[0]};
 }
 const pub={merchant:'Copper Kettle',date:'03/04/26',currency:'£',total:20.65,items:[{label:'Pie',amount:14.5},{label:'Peas',amount:6.15}]};
 const items=[{label:'Pie',amount:1450},{label:'Peas',amount:615}],empty={total:null,items:[],status:'review'};
 it('keeps the pounds where an older version cannot take them for euros',async()=>{
  const {receipt}=await scan(pub);
  expect(receipt).toMatchObject({...empty,merchant:'Copper Kettle',date:'2026-04-03',reading:{printed:'£',currency:'GBP',total:2065,items,pages:1}});
  expect('currency' in receipt).toBe(false);
 });
 it('counts every photo of a longer receipt, so that no old client posts it as euros',async()=>{
  const {receipt,save}=await scan(pub,{GBP:1.17},{pages:2});
  expect(receipt).toMatchObject({...empty,pages:2,reading:{printed:'£',currency:'GBP',total:2065,items,pages:2}});
  expect(()=>save('expense',expense(2065,{receiptIds:['r1']}))).toThrow(/which currency/);
 });
 it('says when the currency could not be determined, and keeps the numbers',async()=>{
  const {receipt}=await scan({...pub,currency:' kr '});
  expect(receipt).toMatchObject({...empty,date:'',reading:{printed:'kr',total:2065,items,pages:1}});
  expect('currency' in receipt.reading!).toBe(false);
 });
 it('stores euros and dollars as before, and drops a reading of an earlier scan',async()=>{
  const {receipt}=await scan({...pub,currency:'$'},undefined,{reading:{printed:'£',currency:'GBP',total:1,items:[],pages:1}});
  expect(receipt).toEqual(scanned({merchant:'Copper Kettle',currency:'USD',date:'2026-03-04',total:2065,items,version:3}));
 });
 it('leaves no old reading after a failed scan, a retry or combining photos',async()=>{
  const reading={printed:'£',currency:'GBP',total:1,items:[],pages:1},{receipt,store,id,put}=await scan(null,undefined,{reading});
  expect(receipt.status).toBe('failed');expect('reading' in receipt).toBe(false);
  put(trip=>{trip.receipts[0].reading=reading;});
  expect('reading' in store.updateReceipt(organizer,id,'r1','retry').receipts[0]).toBe(false);
  const t=currencyTrip();t.put(trip=>{trip.receipts.push(scanned({reading}),scanned({id:'r2'}));});
  t.store.mergeReceipts(organizer,t.id,[{id:'r1',pages:1,version:1},{id:'r2',pages:1,version:1}],2);
  expect('reading' in t.trip().receipts[0]).toBe(false);
 });
 it('asks the model for the letters beside a sign and for the rounding line',async()=>{
  const {prompt}=await scan(pub);
  expect(prompt).toContain('letters printed next to the sign');expect(prompt).toContain('cash rounding line');
 });
});

describe('exports',()=>{
 it('are the same as for an expense entered in the trip currency',()=>{
  const t=currencyTrip(),csv=()=>statementCsv(buildStatements(t.trip()),'EUR');
  t.settings({rates:{GBP:1.17}});t.save('expense',pounds());const foreign=csv();
  t.save('expense',expense(11993,{paid:null,version:1}),1);
  expect(foreign).toBe(csv());expect(foreign).toContain('11993');
 });
});

describe('over HTTP and MCP',{timeout:30_000},()=>{
 let app:Awaited<ReturnType<typeof createApp>>,cookie='',bearer='',tripId='';const mails:string[]=[];
 beforeAll(async()=>{
  app=await createApp({store:new Store(new DatabaseSync(':memory:')),adminEmail:'admin@example.com',secret:'a very long integration test secret',sendMail:async(_to,_s,body)=>{mails.push(body);},dataDir:'/tmp/splitfairy-currency-tests',startWorker:false});
  await app.inject({method:'POST',url:'/api/v1/auth/request',payload:{email:'admin@example.com'}});
  const code=mails.at(-1)!.match(/\b\d{6}\b/)![0];
  cookie=`splitfairy_session=${(await app.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email:'admin@example.com',code,name:'Ana'}})).cookies.find(c=>c.name==='splitfairy_session')!.value}`;
  bearer=`Bearer ${(await app.inject({method:'POST',url:'/api/v1/me/tokens',headers:{cookie},payload:{name:'Agent'}})).json().token}`;
 });
 afterAll(()=>app.close());
 const post=(body:unknown)=>app.inject({method:'POST',url:`/api/v1/trips/${tripId}/commands`,headers:{cookie},payload:body as object});
 const trip=async():Promise<Trip>=>(await app.inject({method:'GET',url:`/api/v1/trips/${tripId}`,headers:{cookie}})).json().trip;
 const raw=async(name:string,args:Record<string,unknown>)=>{
  const res=await app.inject({method:'POST',url:'/mcp',headers:{authorization:bearer,accept:'application/json, text/event-stream'},payload:{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:{trip_id:tripId,...args}}}});
  const {isError,content}=res.json().result;return {isError:!!isError,text:content[0].text as string};
 };
 const agent=async(name:string,args:Record<string,unknown>)=>{const {isError,text}=await raw(name,args);if(isError)throw new Error(text);return JSON.parse(text);};
 beforeEach(async()=>{
  tripId=(await app.inject({method:'POST',url:'/api/v1/trips',headers:{cookie},payload:{name:'Coast',start:'2026-03-02',end:'2026-03-09',currency:'EUR'}})).json().id;
  for(const [entity,value] of [['family',{id:'cedar',name:'Cedar',version:0}],['family',{id:'elm',name:'Elm',version:0}],['person',{id:'ana',name:'Ana',familyId:'cedar',weight:1,version:0}],['person',{id:'ben',name:'Ben',familyId:'elm',weight:1,version:0}]] as const)
   expect((await post(command(entity,value))).statusCode).toBe(200);
 });
 const open=(rates:Record<string,number|null>)=>agent('update_trip',{rates});

 it('answers a bad field with 400, and a queued command stays on the device with the reason',async()=>{
  const bad=[expense(11993,paid('EUR',11993,1)),expense(11993,paid('GBP',10250,0)),expense(11993,{paid:'GBP'}),expense(11993,paid('GBP',10250,1e21)),pounds()];
  for(const value of bad)expect((await post(command('expense',value))).statusCode).toBe(400);
  for(const rates of [{EUR:1},{GBP:'1'},null,7])expect((await post(command('trip',{rates},(await trip()).version))).statusCode).toBe(400);
  const queued=command('expense',pounds()),refused=await post(queued);
  expect(refused.json().error).toMatch(/not taking GBP amounts/);
  expect(classifyFailure(new ApiError(refused.json().error,refused.statusCode))).toBe('rejected');
  await open({GBP:1.2});
  expect((await post(queued)).statusCode).toBe(200);expect((await post(queued)).statusCode).toBe(200);
  expect((await trip()).expenses).toMatchObject([{total:11993,version:1,...paid('GBP',10250)}]);
 });
 it('names every refusal with a code, and says it in German',async()=>{
  await open({GBP:1.17});await post(command('expense',pounds()));
  const saved=(await trip()).expenses[0],rates=async(value:unknown)=>post(command('trip',{rates:value},(await trip()).version));
  const cases:[Awaited<ReturnType<typeof post>>,string,object|undefined,string][]=[
   [await rates('GBP'),'RATES_INVALID',undefined,'Die Wechselkurse sind ungültig.'],
   [await rates({JPY:.006}),'RATES_CURRENCY',{currency:'JPY'},'Für JPY lässt sich kein Wechselkurs eintragen.'],
   [await rates({SEK:0}),'RATES_VALUE',{currency:'SEK'},'Der Wechselkurs für SEK ist ungültig.'],
   [await post(command('expense',expense(5078,{id:'e2',...paid('CHF',4735)}))),'FOREIGN_ENTRY_CLOSED',{currency:'CHF'},'Diese Reise nimmt keine Beträge in CHF an: Es ist kein Wechselkurs hinterlegt. Ein Organisator kann ihn in den Reiseeinstellungen eintragen.'],
   [await post(command('expense',{...expense(12000),version:saved.version},saved.version)),'PAID_NOT_STATED',{currency:'GBP'},'Diese Ausgabe wurde in GBP bezahlt. Aktualisiere die App, um den Betrag zu ändern.'],
   [await post(command('expense',pounds({id:'e2',entryCurrency:'USD',entryTotal:11993,entryRate:1}))),'PAID_ONE_CURRENCY',undefined,'Ein Betrag kann nur in einer Währung bezahlt sein.'],
   [await post(command('expense',expense(11994,{id:'e2',...paid('GBP',10250)}))),'FOREIGN_MISMATCH',undefined,'Der umgerechnete Betrag passt nicht zur Summe.'],
  ];
  try{
   for(const [res,code,params,german] of cases){
    const body=res.json();expect(res.statusCode,code).toBe(400);expect(body.code).toBe(code);expect(body.params).toEqual(params);
    const error=new ApiError(body.error,400,false,body.code,body.params);
    setLanguage('en');expect(errorText(error)).toBe(body.error);setLanguage('de');expect(errorText(error)).toBe(german);
   }
   const t=currencyTrip();t.put(trip=>{trip.receipts.push(scanned({reading:{printed:'kr',total:10250,items:[],pages:1}}));});
   let refused:any;try{t.save('expense',expense(10250,{receiptIds:['r1']}));}catch(error){refused=error;}
   expect(refused).toMatchObject({statusCode:400,code:'RECEIPT_CURRENCY_NOT_STATED'});
   expect(errorText(refused)).toBe('Es fehlt, in welcher Währung dieser Beleg bezahlt wurde. Aktualisiere die App, um ihn einzutragen.');
  }finally{setLanguage('en');}
 });
 it('lets only an organizer change rates',async()=>{
  const email='member@example.com';
  await app.inject({method:'POST',url:`/api/v1/trips/${tripId}/invites`,headers:{cookie},payload:{email,role:'member'}});
  await app.inject({method:'POST',url:'/api/v1/auth/request',payload:{email}});
  const session=await app.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email,code:mails.at(-1)!.match(/\b\d{6}\b/)![0],name:'Member'}});
  const headers={cookie:`splitfairy_session=${session.cookies.find(c=>c.name==='splitfairy_session')!.value}`};
  const [invite]=(await app.inject({method:'GET',url:'/api/v1/invites',headers})).json();
  await app.inject({method:'POST',url:`/api/v1/invites/${invite.id}/accept`,headers});
  const res=await app.inject({method:'POST',url:`/api/v1/trips/${tripId}/commands`,headers,payload:command('trip',{rates:{GBP:1.17}},(await trip()).version)});
  expect(res.statusCode).toBe(403);expect((await trip()).rates).toBeUndefined();
 });
 it('adds an expense in the currency its parameter names',async()=>{
  expect(await open({GBP:1.17})).toMatchObject({foreign_rate:null,rates:{GBP:1.17}});
  const saved=await agent('add_expense',{title:'Dinner',amount_gbp:102.5,paid_by:'Cedar'});
  expect(saved).toMatchObject({currency:'EUR',total_eur:119.93,paid_gbp:102.5,rate:1.17,owes_eur:{Cedar:59.97,Elm:59.96}});
  expect((await trip()).expenses[0]).toMatchObject(paid('GBP',10250));
  for(const [args,error] of [[{amount_chf:10},/settles in EUR.*not taking CHF.*takes EUR or GBP/],[{amount_gbp:10,amount_eur:10},/one currency only/],[{amount_gbp:1.005},/whole cents/],[{amount_gbp:0},/non-zero/],[{},/^Provide the amount in EUR or GBP$/]] as const)
   await expect(agent('add_expense',{title:'X',paid_by:'Cedar',...args})).rejects.toThrow(error);
  expect((await trip()).expenses).toHaveLength(1);
 });
 it('refuses an amount in a currency it does not know, and ignores other unknown keys',async()=>{
  const sent={title:'Ramen',paid_by:'Cedar'};
  for(const key of ['amount_jpy','paid_gbp'])for(const known of [{},{amount_eur:10}])
   await expect(agent('add_expense',{...sent,...known,[key]:1000})).rejects.toThrow(new RegExp(`^Unknown parameter ${key}\\. .*amount_eur`));
  expect((await trip()).expenses).toHaveLength(0);
  expect(await agent('add_expense',{...sent,amount_eur:10,currency:'EUR',amount:10})).toMatchObject({total_eur:10});
 });
 it('shows every currency under the three familiar names, and takes them back',async()=>{
  await open({GBP:1.17,CHF:1.0725});
  const {id}=await agent('add_expense',{title:'Dinner',amount_gbp:102.5,paid_by:'Cedar'}),names={entryCurrency:'GBP',entryTotal:10250,entryRate:1.17};
  const view=await agent('get_trip',{});
  expect(view.summary.expenses.inOtherCurrency).toBe(1);expect(view.trip.rates).toEqual({GBP:1.17,CHF:1.0725});
  const item=view.trip.expenses[0];expect(item).toMatchObject(names);expect('paid' in item).toBe(false);
  await open({GBP:null});
  const again=await agent('save_item',{entity:'expense',item});
  expect(again).toMatchObject({...names,version:2});expect('paid' in again).toBe(false);
  expect(await agent('save_item',{entity:'expense',item:{id,title:'Supper'}})).toMatchObject({...names,title:'Supper'});
  await expect(agent('save_item',{entity:'expense',item:{id,entryTotal:10251}})).rejects.toThrow(/does not match/);
  await expect(agent('save_item',{entity:'expense',item:{id,entryCurrency:'CHF'}})).rejects.toThrow(/own entryTotal and entryRate/);
  await expect(agent('save_item',{entity:'expense',item:{id,paid:null}})).rejects.toThrow(/entryCurrency, entryTotal and entryRate/);
  expect((await trip()).expenses[0]).toMatchObject({title:'Supper',total:11993,...paid('GBP',10250)});
  expect(await agent('delete_item',{entity:'expense',id})).toEqual({voided:id});
  expect((await trip()).expenses[0]).toMatchObject({status:'void',...paid('GBP',10250)});
 });
 it('refuses a closed currency through save_item, on an expense and on a stay',async()=>{
  const {id:_id,version:_v,...item}=expense(5078,{entryCurrency:'CHF',entryTotal:4735,entryRate:1.0725});
  const stay={name:'Flat',from:'2026-03-02',to:'2026-03-05',expenseId:'b1',bookingExpense:{...item,id:'b1',version:0,category:'stay'}};
  for(const args of [{entity:'expense',item},{entity:'stay',item:stay}])await expect(agent('save_item',args)).rejects.toThrow(/not taking CHF/);
  await open({CHF:1.0725});
  await agent('save_item',{entity:'expense',item});await agent('save_item',{entity:'stay',item:stay});
  expect((await trip()).expenses.map(e=>e.paid)).toEqual(Array(2).fill(paid('CHF',4735).paid));
 });
 it('refuses the old amount and rate under a new currency, on an expense and on a stay',async()=>{
  await open({GBP:1.17,CHF:1.0725});
  const cost={...expense(11993,{entryCurrency:'GBP',entryTotal:10250,entryRate:1.17}),id:'b1',category:'stay'},francs={entryCurrency:'CHF',entryTotal:4735,entryRate:1.0725};
  const {id}=await agent('save_item',{entity:'stay',item:{name:'Flat',from:'2026-03-02',to:'2026-03-05',expenseId:'b1',bookingExpense:cost}});
  const [item]=(await agent('get_trip',{})).trip.expenses,{allocations:_a,authorId:_b,...full}=item;
  const stay=(bookingExpense:object)=>agent('save_item',{entity:'stay',item:{id,bookingExpense}});
  await expect(agent('save_item',{entity:'expense',item:{...item,entryCurrency:'CHF'}})).rejects.toThrow(/own entryTotal and entryRate/);
  await expect(stay({...full,entryCurrency:'CHF'})).rejects.toThrow(/own entryTotal and entryRate/);
  expect((await trip()).expenses).toMatchObject([{version:1,...paid('GBP',10250)}]);
  // The stored field would go past that check, so only its three names are taken.
  for(const raw of [paid('CHF',10250,1.17),paid('GBP',10250),{paid:null}])for(const names of [{},{entryCurrency:'CHF'}])
   await expect(stay({...full,entryCurrency:undefined,entryTotal:undefined,entryRate:undefined,...names,...raw})).rejects.toThrow(/entryCurrency, entryTotal and entryRate/);
  await expect(agent('save_item',{entity:'stay',item:{name:'Hut',from:'2026-03-05',to:'2026-03-06',expenseId:'b2',bookingExpense:{...expense(11993,paid('GBP',10250)),id:'b2',category:'stay'}}})).rejects.toThrow(/entryCurrency, entryTotal and entryRate/);
  expect((await trip()).stays).toHaveLength(1);
  expect((await trip()).expenses).toMatchObject([{version:1,...paid('GBP',10250)}]);
  await stay(full);
  await stay({...expense(5078,francs),id:'b1',category:'stay',version:2});
  expect((await trip()).expenses).toMatchObject([{total:5078,version:3,...paid('CHF',4735)}]);
 });
 it('answers for euros and dollars exactly as before',async()=>{
  const {version}=await trip();
  expect((await raw('update_trip',{foreign_rate:.92})).text).toBe('{"name":"Coast","start":"2026-03-02","end":"2026-03-09","theme":"classic","archived":false,"foreign_rate":0.92}');
  const added=await raw('add_expense',{title:'Hotel',amount_usd:79.5,paid_by:'Cedar',date:'2026-03-03'}),{id,url}=JSON.parse(added.text);
  expect(added.text).toBe(JSON.stringify({id,title:'Hotel',currency:'EUR',total_eur:73.14,paid_usd:79.5,rate:.92,paid_by:'Cedar',owes_eur:{Cedar:36.57,Elm:36.57},url}));
  const stored=await trip(),view=(await raw('get_trip',{sections:['expenses']})).text;
  expect(stored.version).toBe(version+2);
  expect(view).toContain(`"expenses":${JSON.stringify(stored.expenses)}`);
  expect((await raw('add_expense',{title:'X',paid_by:'Cedar'})).text).toBe('Provide the amount in EUR or USD');
  await agent('update_trip',{foreign_rate:null});
  expect((await raw('add_expense',{title:'X',paid_by:'Cedar',amount_usd:1})).text).toBe('This trip settles in EUR. This trip is not taking USD amounts: no exchange rate is set. An organizer can set one in trip settings.');
 });
 it('reads an amount without a trip, too',()=>{
  expect(readAmount({currency:'USD',rates:{GBP:1.2715}},{amount_gbp:102.5})).toEqual({total:13033,entry:{entryCurrency:'GBP',entryTotal:10250,entryRate:1.2715}});
  expect(()=>readAmount({currency:'EUR',rates:{CZK:.0404}},{amount_czk:.12})).toThrow(/non-zero/);
 });
});
