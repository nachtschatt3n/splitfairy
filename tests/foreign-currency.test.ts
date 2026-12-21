import {describe,it,expect} from 'vitest';
import {convertCents,convertParts,expenseSchema,rate,RATE_PLACES} from '../packages/domain/src/model.js';
import {balances} from '../packages/domain/src/accounting.js';
import {readEntry} from '../apps/web/src/money.js';
import {readContributions} from '../apps/web/src/expenses.js';
import {DatabaseSync} from 'node:sqlite';
import {Store,InputError} from '../apps/server/src/store.js';
import type {Command} from '../packages/domain/src/model.js';

/** A trip settles in ONE currency. A foreign expense records what was typed in and the rate used;
 *  the ledger itself stays in trip-currency cents, so balances and settle-up remain exact. */
const base={id:'e1',title:'Airport hotel',date:'2026-03-03',category:'stay' as const,
 payers:[{familyId:'A',amount:7314}],lines:[{id:'l1',label:'Airport hotel',amount:7314,splits:[{amount:7314,eventId:null,weights:[{id:'p1',weight:1}],fixed:[],personFixed:[]}]}],
 notes:'',receiptIds:[],status:'posted' as const,version:0};

describe('foreign currency entry',()=>{
 it('converts a dollar amount into trip-currency cents',()=>{
  expect(convertCents(7950,.92)).toBe(7314);
  expect(convertCents(10000,.92)).toBe(9200);
 });
 it('rounds a refund to the exact negative of the matching charge',()=>{
  // Math.round(-0.5) is -0, so a naive implementation drifts a cent on refunds.
  expect(convertCents(-7950,.92)).toBe(-convertCents(7950,.92));
  expect(convertCents(-1,.5)).toBe(-1);
  expect(convertCents(1,.5)).toBe(1);
 });
 it('rejects a rate that is zero, negative, infinite or too precise',()=>{
  for(const bad of [0,-1,Infinity,NaN,.1234567]) expect(rate.safeParse(bad).success).toBe(false);
  expect(rate.safeParse(.92).success).toBe(true);
  expect(Number((.123456).toFixed(RATE_PLACES))).toBe(.123456);
 });

 it('accepts an expense paid in dollars on a euro trip',()=>{
  const parsed=expenseSchema.safeParse({...base,total:7314,entryCurrency:'USD',entryTotal:7950,entryRate:.92});
  expect(parsed.success).toBe(true);
 });
 it('accepts an expense with no foreign amount at all (legacy rows)',()=>{
  expect(expenseSchema.safeParse({...base,total:7314}).success).toBe(true);
 });
 it('rejects a converted total that does not match the ledger total',()=>{
  const parsed=expenseSchema.safeParse({...base,total:9999,entryCurrency:'USD',entryTotal:7950,entryRate:.92});
  expect(parsed.success).toBe(false);
 });
 it('rejects a foreign amount missing its currency or rate',()=>{
  expect(expenseSchema.safeParse({...base,total:7314,entryTotal:7950}).success).toBe(false);
  expect(expenseSchema.safeParse({...base,total:7314,entryCurrency:'USD',entryTotal:7950}).success).toBe(false);
 });
 it('rejects a foreign amount whose sign contradicts the total',()=>{
  expect(expenseSchema.safeParse({...base,total:7314,entryCurrency:'USD',entryTotal:-7950,entryRate:.92}).success).toBe(false);
 });

 it('keeps balances exact and in the trip currency when currencies are mixed',()=>{
  // One expense paid in USD, one in EUR; the ledger holds only EUR cents.
  const usd={total:7314,payers:[{familyId:'A',amount:7314}],allocations:[{personId:null,familyId:'A',amount:3657},{personId:null,familyId:'B',amount:3657}]};
  const eur={total:5000,payers:[{familyId:'B',amount:5000}],allocations:[{personId:null,familyId:'A',amount:2500},{personId:null,familyId:'B',amount:2500}]};
  expect(balances(['A','B'],[usd,eur],[])).toEqual({A:1157,B:-1157});
 });
});

describe('converting one amount',()=>{
 it('rounds an exact half-cent away from zero instead of trusting binary floating point',()=>{
  // 50 x 1.15 is exactly 57.5 cents, but the binary64 product is 57.49999999999999, which
  // rounded DOWN to 57 and made the stored total a cent short of the amount that was typed.
  expect(convertCents(50,1.15)).toBe(58);
  expect(convertCents(90,1.15)).toBe(104);
  expect(convertCents(25,1.14)).toBe(29);
  expect(convertCents(-50,1.15)).toBe(-58); // a refund stays the exact negative of the charge
 });
 it('keeps a rate with every allowed decimal place exact',()=>{
  expect(convertCents(1000000,.123456)).toBe(123456);
  expect(convertCents(1,1000)).toBe(1000);
 });
});

describe('converting several contributions',()=>{
 it('keeps converted payer contributions adding up to the converted total',()=>{
  const parts=[3333,3333,3334];
  const total=convertCents(10000,.92);
  const converted=convertParts(parts,.92,total);
  expect(converted.reduce((n,v)=>n+v,0)).toBe(total);
 });
 it('hands out the leftover cents by largest remainder',()=>{
  const converted=convertParts([100,900],.925,convertCents(1000,.925));
  expect(converted.reduce((n,v)=>n+v,0)).toBe(925);
  expect(converted[0]).toBe(93); // both parts sit on .5, so the first takes the cent
  expect(converted[1]).toBe(832);
 });
 it('never turns a family that paid into a family that was repaid',()=>{
  // Four families each paid a cent. The whole remainder used to land on one of them, which
  // flipped its sign: it read as a refund of a cent to a family that had in fact paid one.
  const total=convertCents(4,.55);
  const converted=convertParts([1,1,1,1],.55,total);
  expect(converted.reduce((n,v)=>n+v,0)).toBe(total);
  expect(converted.some(v=>v<0)).toBe(false);
  expect(converted).toEqual([1,1,0,0]);
 });
 it('refuses contributions that do not add up to what the total was converted from',()=>{
  // Converting hands out exactly the total's cents, so an unchecked short or long set would be
  // made to add up: the first used to credit a family 55.20 for 50.00, the second to go negative.
  const total=convertCents(10000,.92);
  expect(()=>convertParts([5000,4000],.92,total)).toThrow(/add up/i);
  expect(()=>convertParts([15000,20000],.92,total)).toThrow(/add up/i);
 });
 it('refuses contributions that do not all run the same way',()=>{
  expect(()=>convertParts([10000,-1000],.92,convertCents(9000,.92))).toThrow(/same way/i);
 });
 it('refuses an unreadable contribution instead of converting it',()=>{
  expect(()=>convertParts([Number.NaN,10000],.92,convertCents(10000,.92))).toThrow(/Invalid cents/);
 });
 it('handles refunds and empty lists',()=>{
  expect(convertParts([],.92,0)).toEqual([]);
  const refund=convertParts([-2500,-7500],.92,convertCents(-10000,.92));
  expect(refund.reduce((n,v)=>n+v,0)).toBe(-9200);
 });
});

describe('server rules for foreign amounts',()=>{
 const db=new DatabaseSync(':memory:');
 const store=new Store(db);
 const actor={id:'u1',email:'a@example.com',name:'A',admin:true};
 const cmd=(entity:Command['entity'],value:unknown,expectedVersion=0,mutationId='m1')=>({entity,value,expectedVersion,mutationId,action:'save' as const});
 /** A euro trip with one family and one person, ready to take an expense. */
 const euroTrip=()=>{
  store.resetForTests();store.addUser(actor);
  const trip=store.createTrip(actor,'Winter road trip','2026-03-02','2026-03-09','classic',false,'EUR');
  store.mutate(actor,trip.id,cmd('family',{id:'f1',name:'Avery',version:0},0,'m-f'));
  store.mutate(actor,trip.id,cmd('person',{id:'p1',name:'Robin',familyId:'f1',weight:1,email:'',version:0},0,'m-p'));
  // Foreign amounts are only taken while the trip has a rate; the refusals are in foreign-gate.test.ts.
  store.mutate(actor,trip.id,cmd('trip',{foreignRate:.92},store.getTrip(actor,trip.id).version,'m-open'));
  return trip;
 };
 const expense=(over:Record<string,unknown>)=>({id:'e1',title:'Airport hotel',date:'2026-03-03',category:'stay',
  total:7314,payers:[{familyId:'f1',amount:7314}],
  lines:[{id:'l1',label:'Airport hotel',amount:7314,splits:[{amount:7314,eventId:null,weights:[{id:'p1',weight:1}],fixed:[],personFixed:[]}]}],
  notes:'',receiptIds:[],status:'posted',version:0,...over});

 it('stores a dollar expense on a euro trip and keeps the ledger in euros',()=>{
  const trip=euroTrip();
  const next=store.mutate(actor,trip.id,cmd('expense',expense({entryCurrency:'USD',entryTotal:7950,entryRate:.92}),0,'m-e'));
  const saved=next.expenses[0];
  expect(saved.total).toBe(7314);
  expect(saved.entryCurrency).toBe('USD');
  expect(saved.entryTotal).toBe(7950);
  expect(saved.allocations.reduce((n,a)=>n+a.amount,0)).toBe(7314);
 });
 it('refuses a foreign amount in the trip currency, so an amount has one spelling',()=>{
  const trip=euroTrip();
  expect(()=>store.mutate(actor,trip.id,cmd('expense',expense({entryCurrency:'EUR',entryTotal:7314,entryRate:1}),0,'m-e')))
   .toThrow(InputError);
 });
 it('refuses a foreign amount that does not convert to the stored total',()=>{
  const trip=euroTrip();
  expect(()=>store.mutate(actor,trip.id,cmd('expense',expense({entryCurrency:'USD',entryTotal:9999,entryRate:.92}),0,'m-e'))).toThrow();
 });
 it('lets an organizer set and clear the trip rate without touching saved expenses',()=>{
  const trip=euroTrip();
  store.mutate(actor,trip.id,cmd('expense',expense({entryCurrency:'USD',entryTotal:7950,entryRate:.92}),0,'m-e'));
  const version=()=>store.getTrip(actor,trip.id).version;
  const rated=store.mutate(actor,trip.id,cmd('trip',{foreignRate:.95},version(),'m-r'));
  expect(rated.foreignRate).toBe(.95);
  // The saved expense keeps the rate it was entered with.
  expect(rated.expenses[0].entryRate).toBe(.92);
  expect(rated.expenses[0].total).toBe(7314);
  const cleared=store.mutate(actor,trip.id,cmd('trip',{foreignRate:null},version(),'m-r2'));
  expect(cleared.foreignRate).toBeUndefined();
 });
 // An amount typed in the wrong currency must be correctable afterwards: re-stating it converts the
 // expense once, moves the ledger total, and leaves the previous reading in the revision history.
 const restate=(over:Record<string,unknown>,version:number)=>({id:'e1',title:'Airport hotel',date:'2026-03-03',category:'stay',
  notes:'',receiptIds:[],status:'posted',version,...over});
 const whole=(total:number,over:Record<string,unknown>={})=>({total,payers:[{familyId:'f1',amount:total}],
  lines:[{id:'l1',label:'Airport hotel',amount:total,splits:[{amount:total,eventId:null,weights:[{id:'p1',weight:1}],fixed:[],personFixed:[]}]}],...over});

 it('re-states a euro expense as the dollar amount it really was',()=>{
  const trip=euroTrip();
  // Entered as 79.50 with the trip currency left on euros, which is the defect being corrected.
  const added=store.mutate(actor,trip.id,cmd('expense',expense(whole(7950)),0,'m-e')).expenses[0];
  expect(added.total).toBe(7950);
  expect(added.entryCurrency).toBeUndefined();
  const fixed=store.mutate(actor,trip.id,
   cmd('expense',restate(whole(7314,{entryCurrency:'USD',entryTotal:7950,entryRate:.92}),added.version),added.version,'m-fix')).expenses[0];
  expect(fixed.total).toBe(7314);
  expect(fixed.entryCurrency).toBe('USD');
  expect(fixed.entryTotal).toBe(7950);
  expect(fixed.entryRate).toBe(.92);
  expect(fixed.payers.reduce((n,p)=>n+p.amount,0)).toBe(7314);
  expect(fixed.allocations.reduce((n,a)=>n+a.amount,0)).toBe(7314);
  // The euro reading it replaced is still auditable.
  expect(store.expenseRevisions(actor,trip.id,'e1').some(r=>r.expense.total===7950)).toBe(true);
 });
 it('re-states a dollar expense back to the trip currency and drops the foreign fields',()=>{
  const trip=euroTrip();
  const added=store.mutate(actor,trip.id,cmd('expense',expense(whole(7314,{entryCurrency:'USD',entryTotal:7950,entryRate:.92})),0,'m-e')).expenses[0];
  const back=store.mutate(actor,trip.id,cmd('expense',restate(whole(7950),added.version),added.version,'m-back')).expenses[0];
  expect(back.total).toBe(7950);
  expect(back.entryCurrency).toBeUndefined();
  expect(back.entryTotal).toBeUndefined();
  expect(back.entryRate).toBeUndefined();
  expect(back.allocations.reduce((n,a)=>n+a.amount,0)).toBe(7950);
 });
 it('refuses a re-statement whose converted amount no longer matches the total',()=>{
  const trip=euroTrip();
  const added=store.mutate(actor,trip.id,cmd('expense',expense(whole(7950)),0,'m-e')).expenses[0];
  // Currency and rate claimed, but the ledger total was left at the euro reading.
  expect(()=>store.mutate(actor,trip.id,
   cmd('expense',restate(whole(7950,{entryCurrency:'USD',entryTotal:7950,entryRate:.92}),added.version),added.version,'m-bad'))).toThrow();
 });

 it('refuses a void that rewrites what the expense claims was paid',()=>{
  const trip=euroTrip();
  const added=store.mutate(actor,trip.id,
   cmd('expense',expense({entryCurrency:'USD',entryTotal:7950,entryRate:.92}),0,'m-e')).expenses[0];
  // Same trip-currency total, a different story about what was handed over: 7950 USD at .92 and
  // 7314 USD at 1 both convert to 7314. Void and restore may not be a way to re-state an amount,
  // because the guard that would have caught a re-statement is skipped for them.
  const {allocations:_a,authorId:_b,...bare}=added;
  expect(()=>store.mutate(actor,trip.id,cmd('expense',
   {...bare,status:'void',entryTotal:7314,entryRate:1},added.version,'m-void'))).toThrow(InputError);
  // Voiding it untouched still works.
  const voided=store.mutate(actor,trip.id,cmd('expense',{...bare,status:'void'},added.version,'m-void-ok')).expenses[0];
  expect(voided.status).toBe('void');
  expect(voided.entryTotal).toBe(7950);
 });

 it('keeps historical shares when a re-statement lands on the same total',()=>{
  // 7314 USD at 1 and 7314 EUR are the same trip-currency total, so the split did not change and the
  // shares recorded at the time must survive — even though the people have since been rearranged.
  // Folding the reading into sameExpenseSplit made this look like a new split and recomputed them.
  const trip=euroTrip();
  store.mutate(actor,trip.id,cmd('family',{id:'f2',name:'Baxter',version:0},0,'m-f2'));
  const added=store.mutate(actor,trip.id,cmd('expense',expense(whole(7314)),0,'m-e')).expenses[0];
  expect(added.allocations).toEqual([{familyId:'f1',personId:'p1',amount:7314}]);
  // The person moves to the other family; what they already owed stays where it was recorded.
  const person=store.getTrip(actor,trip.id).people.find(x=>x.id==='p1')!;
  store.mutate(actor,trip.id,cmd('person',{...person,familyId:'f2'},person.version,'m-move'));
  const restated=store.mutate(actor,trip.id,cmd('expense',
   restate(whole(7314,{entryCurrency:'USD',entryTotal:7314,entryRate:1}),added.version),
   added.version,'m-same')).expenses[0];
  expect(restated.total).toBe(7314);
  expect(restated.entryCurrency).toBe('USD');
  expect(restated.allocations).toEqual([{familyId:'f1',personId:'p1',amount:7314}]);
 });

 it('refuses a foreign amount on an expense whose amount cannot be edited',()=>{
  const trip=euroTrip();
  // Several items: the edit screen keeps the split, so nothing could ever correct or clear a reading.
  const lines=[{id:'l1',label:'Room',amount:4000,splits:[{amount:4000,eventId:null,weights:[{id:'p1',weight:1}],fixed:[],personFixed:[]}]},
               {id:'l2',label:'Breakfast',amount:3314,splits:[{amount:3314,eventId:null,weights:[{id:'p1',weight:1}],fixed:[],personFixed:[]}]}];
  expect(()=>store.mutate(actor,trip.id,
   cmd('expense',expense({entryCurrency:'USD',entryTotal:7950,entryRate:.92,lines}),0,'m-two'))).toThrow(InputError);
  // The same expense without the reading is fine, so it is the reading that is refused, not the items.
  expect(store.mutate(actor,trip.id,cmd('expense',expense({lines}),0,'m-two-ok')).expenses[0].lines).toHaveLength(2);
 });

 it('refuses an unusable trip rate',()=>{
  const trip=euroTrip();
  for(const bad of [0,-1,'abc',1e9]) expect(()=>store.mutate(actor,trip.id,cmd('trip',{foreignRate:bad},store.getTrip(actor,trip.id).version,`m-bad-${bad}`))).toThrow(InputError);
 });
});

describe('reading the amounts typed for several payers',()=>{
 const families=[{id:'f1'},{id:'f2'}];
 it('reads each contribution in the currency the amount was typed in',()=>{
  expect(readContributions({f1:'50.00',f2:'50.00'},families,10000))
   .toEqual([{familyId:'f1',amount:5000},{familyId:'f2',amount:5000}]);
 });
 it('refuses a set that does not add up to the amount that was typed',()=>{
  expect(readContributions({f1:'50.00',f2:'40.00'},families,10000)).toBe('mismatch');
  expect(readContributions({f1:'150.00',f2:'200.00'},families,10000)).toBe('mismatch');
 });
 it('refuses an unreadable amount rather than throwing out of the form',()=>{
  expect(readContributions({f1:'abc',f2:'100.00'},families,10000)).toBe('invalid');
 });
 it('carries the refund direction onto every contribution',()=>{
  expect(readContributions({f1:'30.00',f2:'70.00'},families,-10000))
   .toEqual([{familyId:'f1',amount:-3000},{familyId:'f2',amount:-7000}]);
 });
});

describe('reading the currency an expense is being edited in',()=>{
 it('reports no foreign reading when the trip currency is chosen',()=>{
  // A rate left over in the box must not make a trip-currency amount foreign.
  expect(readEntry('EUR','EUR','0.92')).toBeNull();
 });
 it('reads a usable rate',()=>{
  expect(readEntry('EUR','USD','0.92')).toEqual({currency:'USD',rate:.92});
  expect(readEntry('EUR','USD','0,92')).toEqual({currency:'USD',rate:.92});
 });
 it('refuses to read an unusable rate instead of falling back to the trip currency',()=>{
  // Falling back would store a dollar amount as euros, which is the defect this feature corrects.
  for(const bad of ['','0','-1','abc','0.1234567','1e9'])expect(readEntry('EUR','USD',bad)).toBe('invalid');
 });
});
