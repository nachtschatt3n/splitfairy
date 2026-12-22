import {describe,expect,it} from 'vitest';
import {MAX_ANSWERS,MAX_COMPARISONS,MAX_PAIRS,answered,openPairs,rememberBoth,similar,similarTo} from '../packages/domain/src/duplicates.js';
import {PAID_CURRENCIES,commandSchema,convertCents,entryFields,type Expense,type Trip} from '../packages/domain/src/model.js';
import {expense} from './support/currency-trip.js';

type Over=Partial<Record<keyof Expense,unknown>>&{plans?:string[]};
/** Posted by Ana on 3 March and paid by Cedar, unless told otherwise. */
const row=(id:string,total:number,{plans,...over}:Over={},payer='cedar')=>{
 const e=expense(total,{id,authorId:'ana',allocations:[],...over},[[payer,total]]) as unknown as Expense;
 if(plans)e.lines[0].splits=plans.map((eventId,i)=>({...e.lines[0].splits[0],amount:i?0:total,eventId}));
 return e;
};
const ledger=(expenses:Expense[],over:Partial<Trip>={})=>({expenses,...over}) as Trip;
const pounds=(total:number,rate:number)=>entryFields({currency:'GBP',total,rate}) as Over;
const crowns=(total:number)=>entryFields({currency:'CZK',total,rate:.0404}) as Over;
const stays=(...costs:string[])=>costs.map((expenseId,i)=>({id:`s${i}`,expenseId})) as unknown as Trip['stays'];
const next={date:'2026-03-04'},other={authorId:'ben'},receipt={receiptIds:['r1']};

type Case=[name:string,asked:boolean,a:Expense,b:Expense,trip?:Partial<Trip>];
const CASES:Case[]=[
 // The table of decision 016.
 ['a dinner entered with different payers',true,row('a',8740),row('b',8740,{title:'Pizzeria',...other},'elm')],
 ['a dinner dated a day later by someone else',true,row('a',8740),row('b',8740,{...next,...other})],
 ['a receipt a day after the same person typed it',true,row('a',8740),row('b',8740,{...next,...receipt})],
 ['50 GBP at two rates',true,row('a',5850,pounds(5000,1.17)),row('b',5900,pounds(5000,1.18))],
 ['50 GBP and the euros it became',true,row('a',5850,pounds(5000,1.17)),row('b',5850)],
 ['100.00 and 100.10 CZK, both 4.04 EUR',false,row('a',404,crowns(10000)),row('b',404,crowns(10010))],
 ['two coffees on one day',true,row('a',350),row('b',350)],
 ['parking every day by one person',false,row('a',2000),row('b',2000,next)],
 ['lunch by one family, a taxi by another',false,row('a',2000),row('b',2000,{category:'transport'},'elm')],
 ['breakfast and lunch, each with its plan',false,row('a',2000,{plans:['p1']}),row('b',2000,{plans:['p2']})],
 ['a charge and its refund',false,row('a',2000),row('b',-2000)],
 // Amounts.
 ['two refunds',true,row('a',-2000),row('b',-2000)],
 ['one cent apart',false,row('a',2000),row('b',2001)],
 ['nothing at all',false,row('a',0),row('b',0)],
 ['100 GBP and 100 CAD worth the same',false,row('a',7000,entryFields({currency:'GBP',total:10000,rate:.7}) as Over),row('b',7000,entryFields({currency:'CAD',total:10000,rate:.7}) as Over)],
 ['the same number in pounds and in euros',false,row('a',5850,pounds(5000,1.17)),row('b',5000)],
 // Days.
 ['two days apart',false,row('a',2000),row('b',2000,{date:'2026-03-05',...other,...receipt})],
 ['over the end of a month',true,row('a',2000,{date:'2026-02-28'}),row('b',2000,{date:'2026-03-01',...other})],
 ['over a leap day',false,row('a',2000,{date:'2028-02-28'}),row('b',2000,{date:'2028-03-01',...other})],
 ['over the end of a year',true,row('a',2000,{date:'2026-12-31'}),row('b',2000,{date:'2027-01-01',...other})],
 ['over a clock change',true,row('a',2000,{date:'2026-03-28'}),row('b',2000,{date:'2026-03-29',...other})],
 ['a day apart, another payer',false,row('a',2000),row('b',2000,{...next,...other,...receipt},'elm')],
 ['a day apart, both with a receipt, one author',false,row('a',2000,{receiptIds:['r2']}),row('b',2000,{...next,...receipt})],
 ['a day apart, both with a receipt, two authors',true,row('a',2000,{receiptIds:['r2']}),row('b',2000,{...next,...receipt,...other})],
 // Payers.
 ['one of several payers in common, another category',true,row('a',2000,{payers:[{familyId:'elm',amount:500},{familyId:'oak',amount:1500}]}),row('b',2000,{category:'other'},'oak')],
 ['a payer of nothing in common',false,row('a',2000,{payers:[{familyId:'elm',amount:2000},{familyId:'oak',amount:0}]}),row('b',2000,{category:'other'},'oak')],
 // Plans and stays.
 ['one plan of several in common',true,row('a',2000,{plans:['p1','p2']}),row('b',2000,{plans:['p2','p3']})],
 ['several plans, none in common',false,row('a',2000,{plans:['p1','p2']}),row('b',2000,{plans:['p3','p4']})],
 ['a plan on one side only',true,row('a',2000,{plans:['p1']}),row('b',2000)],
 ['the costs of two stays',false,row('a',2000,{category:'stay'}),row('b',2000,{category:'stay'}),{stays:stays('a','b')}],
 ['the cost of a stay and a loose one',true,row('a',2000,{category:'stay'}),row('b',2000,{category:'stay'}),{stays:stays('a')}],
 // Status.
 ['a voided one',false,row('a',2000),row('b',2000,{status:'void'})],
 ['a draft',false,row('a',2000,{status:'draft'}),row('b',2000)],
];
describe('two expenses that may be one payment',()=>{
 it.each(CASES)('%s: %s',(_name,asked,a,b,over)=>{
  for(const [x,y] of [[a,b],[b,a]]){
   const trip=ledger([x,y],over);
   expect(similar(trip,x,y)).toBe(asked);
   expect(similarTo(trip,x)).toEqual(asked?[y]:[]);
   expect(openPairs(trip)).toEqual(asked?[[x,y]]:[]);
  }
 });
 it('compares every currency by what was paid',()=>{
  for(const currency of PAID_CURRENCIES){
   const paid=(total:number,rate:number)=>entryFields({currency,total,rate}) as Over;
   const a=row('a',convertCents(10000,.9),paid(10000,.9)),b=row('b',convertCents(10000,.8),paid(10000,.8)),c=row('c',a.total,paid(10001,.9));
   expect(similar(ledger([a,b]),a,b)).toBe(true);expect(similar(ledger([a,c]),a,c)).toBe(false);
  }
 });
 it('takes an expense without an author as the user\'s own',()=>{
  const mine=row('a',2000,{authorId:undefined}),later=row('b',2000,next),trip=ledger([mine,later]);
  expect(similar(trip,mine,later,'ana')).toBe(false);expect(similar(trip,mine,later,'ben')).toBe(true);
  expect(openPairs(trip,'ana')).toEqual([]);expect(similarTo(trip,mine,'ben')).toEqual([later]);
  expect(similar(trip,mine,row('c',2000,{...next,authorId:undefined}))).toBe(false);
 });
 it('never takes an expense for its own double, saved or not',()=>{
  const a=row('a',2000),edited=row('a',2000,{title:'New'});
  expect(similarTo(ledger([a]),edited)).toEqual([]);
  expect(similarTo(ledger([a]),row('new',2000))).toEqual([a]);
 });
 it('lists three equal expenses as three pairs, latest first',()=>{
  const old=row('z',500),a=row('a',2000,next),b=row('b',2000,next),c=row('c',2000,next);
  expect(openPairs(ledger([old,a,b,c,row('y',500)])).map(pair=>pair.map(e=>e.id).join(''))).toEqual(['bc','ab','ac','zy']);
 });
 it('agrees with comparing every two expenses, and changes nothing',()=>{
  let state=0x28a691d3;const pick=<T>(from:readonly T[])=>{state^=state<<13;state^=state>>>17;state^=state<<5;return from[(state>>>0)%from.length];};
  for(let run=0;run<300;run++){
   const expenses=Array.from({length:12},(_,i)=>{
    const paid=pick([null,null,[5000,1.17],[5000,1.18],[5850,1]] as const);
    return row(`e${i}`,paid?convertCents(paid[0],paid[1]):pick([5850,5900,-5850,0]),{date:pick(['2026-02-28','2026-03-01','2026-03-02','2026-03-04']),category:pick(['food','other']),authorId:pick(['ana','ben']),
     receiptIds:pick([[],['r']]),status:pick(['posted','posted','posted','void','draft']),...(paid?pounds(paid[0],paid[1]):{}),...pick([{},{},{plans:['p1']},{plans:['p2']}])},pick(['cedar','elm']));
   });
   const trip=ledger(expenses,{stays:stays(pick(['e1','e2']),pick(['e3','e4']))}),before=JSON.stringify(trip);
   const every=expenses.flatMap((a,i)=>expenses.slice(i+1).filter(b=>similar(trip,a,b)).map(b=>`${a.id} ${b.id}`));
   expect(openPairs(trip).map(pair=>pair.map(e=>e.id).join(' ')).sort()).toEqual(every.sort());
   expect(JSON.stringify(trip)).toBe(before);
  }
 });
 it('stays usable with 2,000 equal expenses',()=>{
  const same=Array.from({length:2000},(_,i)=>row(`e${i}`,2000));
  expect(openPairs(ledger(same))).toHaveLength(MAX_PAIRS);
  // The slowest case: every two have to be compared, and none is asked about.
  const planned=same.map((e,i)=>row(e.id,2000,{plans:[`p${i}`]})),start=performance.now();
  expect(openPairs(ledger(planned))).toEqual([]);
  const took=performance.now()-start;console.info(`openPairs, 2,000 equal expenses compared with each other: ${Math.round(took)} ms`);
  expect(took).toBeLessThan(10_000);
 });
 it('stops after a bounded number of comparisons, latest first, however many expenses are alike in amount and day',()=>{
  let reads=0;
  const plain=Array.from({length:16_000},(_,i)=>row(`e${i}`,2000,{plans:[i>15_997?'last':`p${i}`]})),many=plain.map(e=>Object.defineProperty({...e},'id',{enumerable:true,get:()=>{reads++;return e.id;}}));
  const pairs=openPairs(ledger(many)).map(pair=>pair.map(e=>e.id).join(' '));
  // Comparing all of them would read an ID more than 250 million times.
  expect(reads).toBeLessThan(5*MAX_COMPARISONS);expect(pairs).toEqual(['e15998 e15999']);
 },60_000);
});

describe('the answer "two payments"',()=>{
 const a=row('b1',2000),b=row('a1',2000,{authorId:'ben'});
 const asked=(trip:Trip)=>openPairs(trip).map(pair=>pair.map(e=>e.id).join(' '));
 const answer=(over:Partial<Trip>={})=>{const trip=ledger([structuredClone(a),structuredClone(b)],over);rememberBoth(trip,trip.expenses[0],trip.expenses[1]);return trip;};
 it('is stored once, in sorted order, and counts from both sides',()=>{
  const trip=answer();
  expect(trip.notDuplicates).toEqual([{ids:['a1','b1'],seen:['2026-03-03 2000','2026-03-03 2000']}]);
  rememberBoth(trip,trip.expenses[1],trip.expenses[0]);expect(trip.notDuplicates).toHaveLength(1);
  expect(answered(trip,a,b)&&answered(trip,b,a)).toBe(true);expect(similar(trip,a,b)).toBe(true);
  expect(asked(trip)).toEqual([]);expect(similarTo(trip,a)).toEqual([]);
 });
 it('counts for these amounts and dates only',()=>{
  const trip=answer();
  Object.assign(trip.expenses[0],{title:'Other',notes:'x',category:'activity'});expect(asked(trip)).toEqual([]);
  for(const e of trip.expenses)Object.assign(e,row(e.id,2100));expect(asked(trip)).toEqual(['b1 a1']);
  rememberBoth(trip,trip.expenses[0],trip.expenses[1]);expect(trip.notDuplicates).toEqual([{ids:['a1','b1'],seen:['2026-03-03 2100','2026-03-03 2100']}]);
  trip.expenses[0].date='2026-03-04';trip.expenses[0].authorId='zoe';expect(asked(trip)).toEqual(['b1 a1']);
 });
 it('says nothing about a third equal expense',()=>{
  const trip=answer();trip.expenses.push(row('c1',2000));expect(asked(trip)).toEqual(['a1 c1','b1 c1']);
 });
 it('drops answers that no longer count, and keeps those about a voided expense',()=>{
  const trip=answer(),[c,d,e,f]=['c','d','e','f'].map(id=>row(id,700));trip.expenses.push(c,d,e,f);
  rememberBoth(trip,c,d);rememberBoth(trip,e,f);
  c.date='2026-03-06';e.status='void';e.date='2026-03-07';
  rememberBoth(trip,d,f);
  expect(trip.notDuplicates!.map(x=>x.ids.join(' '))).toEqual(['a1 b1','e f','d f']);
  Object.assign(e,{status:'posted',date:'2026-03-03'});expect(answered(trip,e,f)).toBe(true);
 });
 it.each([null,'x',5,{},[null],[5],[{}],[{ids:['a1','b1']}],[{ids:['a1'],seen:['x','y']}],[{ids:['a1','b1'],seen:[1,2]}],[{ids:['b1','a1'],seen:['2026-03-03 2000','2026-03-03 2000']}]])('asks again over a damaged one: %j',damaged=>{
  const trip=ledger([a,b],{notDuplicates:damaged as never});
  expect(answered(trip,a,b)).toBe(false);expect(asked(trip)).toEqual(['b1 a1']);
  rememberBoth(trip,a,b);expect(asked(trip)).toEqual([]);expect(trip.notDuplicates).toHaveLength(1);
 });
 it('keeps the latest 2,000',()=>{
  const expenses=Array.from({length:MAX_ANSWERS+2},(_,i)=>row(`e${i}`,2000)),trip=ledger(expenses);
  trip.notDuplicates=expenses.slice(1,-1).map(e=>({ids:['e0',e.id],seen:['2026-03-03 2000','2026-03-03 2000']}));
  rememberBoth(trip,expenses[0],expenses.at(-1)!);
  expect(trip.notDuplicates).toHaveLength(MAX_ANSWERS);
  expect(answered(trip,expenses[0],expenses[1])).toBe(false);expect(answered(trip,expenses[0],expenses.at(-1)!)).toBe(true);
 });
});

describe('the command',()=>{
 const pair={answer:'both',id:'b',version:1},seen=[{id:'b',date:'2026-03-03',total:2000}];
 const valid=(over:object)=>commandSchema.safeParse({mutationId:'m',entity:'expense',action:'save',expectedVersion:1,value:{id:'a'},...over}).success;
 it('takes `pair` with `resolve` and `notDuplicateOf` with `save`, for expenses only',()=>{
  expect([{},{action:'delete'},{notDuplicateOf:[]},{notDuplicateOf:seen},{action:'resolve',pair}].map(valid)).toEqual([true,true,true,true,true]);
  for(const answer of ['both','one','merge'])expect(valid({action:'resolve',pair:{...pair,answer}})).toBe(true);
  for(const wrong of [{action:'resolve'},{pair},{action:'delete',pair},{action:'delete',notDuplicateOf:seen},{action:'resolve',pair,notDuplicateOf:seen},{action:'resolve',pair:{...pair,answer:'none'}},{action:'resolve',pair:{answer:'both',id:'b'}},
   {notDuplicateOf:Array(21).fill(seen[0])},{notDuplicateOf:[{...seen[0],date:'yesterday'}]},{notDuplicateOf:[{...seen[0],total:1.5}]}])expect(valid(wrong)).toBe(false);
  for(const entity of ['stay','payment','trip'])for(const over of [{action:'resolve',pair},{notDuplicateOf:seen}])expect(valid({entity,...over})).toBe(false);
 });
});
