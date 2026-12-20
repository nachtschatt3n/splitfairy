import {describe,it,expect} from 'vitest';
import {convertCents,convertParts,expenseSchema,rate,RATE_PLACES} from '../packages/domain/src/model.js';
import {balances} from '../packages/domain/src/accounting.js';
import {DatabaseSync} from 'node:sqlite';
import {Store,InputError} from '../apps/server/src/store.js';
import type {Command} from '../packages/domain/src/model.js';

/** A trip settles in ONE currency. A foreign expense records what was typed in and the rate used;
 *  the ledger itself stays in trip-currency cents, so balances and settle-up remain exact. */
const base={id:'e1',title:'Hotel DFW',date:'2026-12-19',category:'stay' as const,
 payers:[{familyId:'A',amount:7314}],lines:[{id:'l1',label:'Hotel DFW',amount:7314,splits:[{amount:7314,eventId:null,weights:[{id:'p1',weight:1}],fixed:[],personFixed:[]}]}],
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

describe('converting several contributions',()=>{
 it('keeps converted payer contributions adding up to the converted total',()=>{
  const parts=[3333,3333,3334];
  const total=convertCents(10000,.92);
  const converted=convertParts(parts,.92,total);
  expect(converted.reduce((n,v)=>n+v,0)).toBe(total);
 });
 it('absorbs the drift on the largest contribution',()=>{
  const converted=convertParts([100,900],.925,convertCents(1000,.925));
  expect(converted.reduce((n,v)=>n+v,0)).toBe(925);
  expect(converted[0]).toBe(93); // 92.5 rounds up on its own
  expect(converted[1]).toBe(832); // the largest absorbs the cent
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
  const trip=store.createTrip(actor,'XMAS in the USA','2026-12-18','2027-01-07','classic',false,'EUR');
  store.mutate(actor,trip.id,cmd('family',{id:'f1',name:'Weber',version:0},0,'m-f'));
  store.mutate(actor,trip.id,cmd('person',{id:'p1',name:'Mathias',familyId:'f1',weight:1,email:'',version:0},0,'m-p'));
  return trip;
 };
 const expense=(over:Record<string,unknown>)=>({id:'e1',title:'Hotel DFW',date:'2026-12-19',category:'stay',
  total:7314,payers:[{familyId:'f1',amount:7314}],
  lines:[{id:'l1',label:'Hotel DFW',amount:7314,splits:[{amount:7314,eventId:null,weights:[{id:'p1',weight:1}],fixed:[],personFixed:[]}]}],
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
 it('refuses an unusable trip rate',()=>{
  const trip=euroTrip();
  for(const bad of [0,-1,'abc',1e9]) expect(()=>store.mutate(actor,trip.id,cmd('trip',{foreignRate:bad},store.getTrip(actor,trip.id).version,`m-bad-${bad}`))).toThrow(InputError);
 });
});
