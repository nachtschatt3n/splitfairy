import {describe,expect,it} from 'vitest';
import {describeItem} from '../apps/web/src/compare.js';
import {overlay} from '../apps/web/src/overlay.js';
import {currencyChoices,draftFromReceipt,expenseFromDraft,printedSign,restoreReview,reviewSummary,storedReview,withCurrency,type ReceiptDraft} from '../apps/web/src/receipt-draft.js';
import {entryFields,entryOf,PAID_CURRENCIES,withPaidKept,type Receipt} from '../packages/domain/src/model.js';
import {command,currencyTrip,expense,scanned,sent} from './support/currency-trip.js';

const GBP={paid:{currency:'GBP' as const,total:10250,rate:1.17}};
const pounds={printed:'£',currency:'GBP',total:8765,items:[{label:'Pie',amount:8765}],pages:1},unclear={printed:'$',total:10544,items:[{label:'Pancakes',amount:10544}],pages:1};
const assigned=(d:ReceiptDraft)=>({...d,payer:'cedar',items:d.items.map(i=>({...i,target:'',needsTarget:false}))});
let n=0;const key=()=>`k${++n}`;
function review(reading:object|undefined,rates:object={GBP:1.17,CAD:.62},over={}){
 const t=currencyTrip();t.settings({foreignRate:.92,rates});t.put(trip=>{trip.receipts.push(scanned({...(reading?{reading}:{}),...over}));});
 const trip=t.trip(),receipt=trip.receipts[0] as Receipt;
 return {t,trip,receipt,draft:draftFromReceipt(receipt,trip,'2026-03-05',key)};
}

describe('what an entry is stored as',()=>{
 it.each(PAID_CURRENCIES.filter(c=>c!=='EUR'))('%s goes there and back',currency=>{
  const entry={currency,total:10250,rate:.5};expect(entryOf(entryFields(entry))).toEqual(entry);
 });
 it('is nothing for the trip currency',()=>expect(entryFields(undefined)).toEqual({}));
});

describe('changes that are still waiting',()=>{
 it('merges rates by currency, as the server will',()=>{
  const t=currencyTrip();t.settings({rates:{GBP:1.17,SEK:.0873}});const before=t.trip();
  const edits=[{rates:{SEK:null,CHF:1.07}},{name:'Lakes'},{rates:{GBP:null,CHF:null}}];
  for(const [i,value] of edits.entries()){
   const shown=overlay(before,edits.slice(0,i+1).map(v=>command('trip',v))),stored=t.settings(value);
   expect([shown.name,shown.rates??{}]).toEqual([stored.name,stored.rates??{}]);
  }
  expect(before.rates).toEqual({GBP:1.17,SEK:.0873});
 });
 it('keeps what was paid when a command leaves it out, and drops it on null',()=>{
  const t=currencyTrip();t.settings({rates:{GBP:1.17}});t.save('expense',expense(11993,GBP));
  const {paid:_,...without}=sent(t.find()),show=(value:object)=>overlay(t.trip(),[command('expense',value,1)]).expenses[0];
  expect(show({...without,title:'Supper'})).toMatchObject({title:'Supper',...GBP});
  for(const value of [{...without,paid:null},{...without,entryCurrency:'USD',entryTotal:13036,entryRate:.92}])expect('paid' in show(value)&&show(value).paid).toBeFalsy();
  // With another total nobody knows what was paid: nothing outdated is shown.
  expect(withPaidKept(expense(12000,{version:1}) as any,t.find()).paid).toBeUndefined();
 });
 it('describes each rate that changes by its currency',()=>{
  const t=currencyTrip();t.settings({rates:{GBP:1.17}});const trip=t.trip();
  expect(describeItem('trip',{rates:{GBP:null,CHF:1.07}},trip)).toEqual([['Exchange rate for GBP','Not set'],['Exchange rate for CHF','1.07']]);
 });
});

describe('a receipt in one of the new currencies',()=>{
 it('starts from what was read, at that currency\'s rate',()=>{
  const {draft,trip}=review(pounds);
  expect(draft).toMatchObject({currency:'GBP',rate:'1.17',total:'87.65',items:[{label:'Pie',amount:'87.65'}]});
  expect(expenseFromDraft(assigned(draft),trip,'r1',key)).toMatchObject({total:10255,paid:{currency:'GBP',total:8765,rate:1.17}});
 });
 it('has no currency, rate or sign until someone answers',()=>{
  const {draft,trip}=review(unclear);expect(draft).toMatchObject({currency:'',rate:'',total:'105.44'});
  const summary=reviewSummary({...draft,payer:'cedar'},trip);expect(summary.ready).toBe(false);expect(summary.problems.join()).toContain('Choose the currency');expect(summary.problems.join()).not.toMatch(/[€$£]/);
  expect(withCurrency(draft,'CAD',trip).rate).toBe('0.62');expect(withCurrency(withCurrency(draft,'CAD',trip),'USD',trip).rate).toBe('0.92');expect(withCurrency(draft,'SEK',trip).rate).toBe('');
 });
 it('says so when the answer is the trip currency, and says nothing extra for an ordinary receipt',()=>{
  const asked=review(unclear),plain=review(undefined,{},{total:2000,items:[{label:'Bread',amount:2000}]});
  expect(expenseFromDraft(assigned(withCurrency(asked.draft,'EUR',asked.trip)),asked.trip,'r1',key)).toMatchObject({total:10544,paid:null});
  expect('paid' in expenseFromDraft(assigned(plain.draft),plain.trip,'r1',key)!).toBe(false);
 });
 it.each([
  ['$',{CAD:.62},['CAD','USD','AUD']],['$',{},['USD','CAD','AUD']],['kr',{DKK:.134},['DKK','SEK','NOK']],['Dollars',{},['USD','CAD','AUD']],
  ['',{SEK:.0873},['EUR','SEK']],['NZ$',{SEK:.0873},['EUR','SEK']],['¥',{},['EUR']],
 ])('asks about %j with %j',(printed,rates,likely)=>{
  const t=currencyTrip();t.settings({rates});const choices=currencyChoices(printed,t.trip());
  expect(choices.likely).toEqual(likely);expect([...choices.likely,...choices.others].sort()).toEqual([...PAID_CURRENCIES].sort());
 });
 it('does not quote a word for nothing',()=>expect(['none','N/A','NULL','unknown',' ',undefined,'$ ','NOK'].map(printedSign)).toEqual(['','','','','','','$','NOK']));
});

describe('a review kept on the device',()=>{
 it.each([['read',pounds,(d:ReceiptDraft)=>d],['open',unclear,(d:ReceiptDraft)=>d],['answered',unclear,(d:ReceiptDraft)=>({...d,currency:'CAD' as const,rate:'0.62'})]])('comes back as it was: %s',(_name,reading,change)=>{
  const {draft,trip,receipt}=review(reading),mine={...change(draft),title:'Mine'},kept=JSON.parse(JSON.stringify(storedReview(mine,{},receipt,trip)));
  expect(kept.draft).toMatchObject({currency:'EUR',rate:'',total:'',items:[]});expect(restoreReview(kept,draft,receipt)).toEqual(mine);
 });
 it('is stored for an ordinary receipt exactly as before',()=>{
  const {draft,trip,receipt}=review(undefined,{},{currency:'USD',total:2000});
  expect(storedReview(draft,{},receipt,trip)).toEqual({draft,splits:{}});
 });
 it('from an older version keeps the typing and takes the currency that was read',()=>{
  const {draft,receipt}=review(pounds),old={...draft,currency:'EUR' as const,rate:'',title:'Old pie',total:'',items:[]};
  expect(restoreReview({draft:old,splits:{}},draft,receipt)).toMatchObject({title:'Old pie',currency:'GBP',rate:'1.17',total:'87.65',items:draft.items});
  const typed=[{key:'k',label:'Pie',amount:'80',target:''}];
  expect(restoreReview({draft:{...old,total:'80',items:typed},splits:{}},draft,receipt)).toMatchObject({currency:'GBP',total:'80',items:typed});
  const open=review(unclear);expect(restoreReview({draft:{...old,total:'80'},splits:{}},open.draft,open.receipt)).toMatchObject({currency:'',rate:'',total:'80'});
 });
});
