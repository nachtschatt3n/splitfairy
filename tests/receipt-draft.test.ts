import {describe,it,expect} from 'vitest';
import {CUSTOM,draftFromReceipt,expenseFromDraft,familyTarget,parseCents,personTarget,reviewSummary} from '../apps/web/src/receipt-draft.js';
import {allocateExpense} from '../packages/domain/src/accounting.js';
import {freshTrip} from '../apps/server/src/store.js';
import type {Receipt} from '../packages/domain/src/model.js';
const trip=freshTrip('t','Italy','2026-10-01','2026-10-05');
trip.families=[{id:'A',name:'Rossi',version:1},{id:'B',name:'Weber',version:1}];
trip.people=[{id:'a1',name:'Ana',familyId:'A',weight:1,version:1},{id:'a2',name:'Leo',familyId:'A',weight:.5,version:1},{id:'b1',name:'Ben',familyId:'B',weight:1,version:1}];
trip.events=[{id:'dinner',title:'Pasta night',date:'2026-10-02',kind:'dinner',owner:'',notes:'',participants:[{id:'a1',weight:1},{id:'b1',weight:1}],version:3},{id:'hike',title:'Hike',date:'2026-10-03',kind:'activity',owner:'',notes:'',participants:[],version:1}];
const receipt:Receipt={id:'r',status:'review',merchant:'Coop',date:'2026-10-02',total:1250,items:[{label:'Pasta',amount:400},{label:'Sunscreen',amount:900},{label:'Bottle deposit',amount:-50}],error:null,version:2,authorId:'u'};
let n=0;const key=()=>`k${n++}`;
/** A review in which somebody has chosen the dinner for every item. */
const forDinner=()=>{const draft=draftFromReceipt(receipt,trip,'2026-10-04',key);for(const item of draft.items)item.target='dinner';return draft;};
describe('receipt review draft',()=>{
 it('parses European and dotted amounts strictly',()=>{expect(parseCents('4,99')).toBe(499);expect(parseCents('-0.5')).toBe(-50);expect(parseCents('4.999')).toBeNull();expect(parseCents('abc')).toBeNull();});
 it('never chooses the only meal on the receipt date by itself',()=>{const draft=draftFromReceipt(receipt,trip,'2026-10-04',key);expect(draft.items.every(i=>i.target==='')).toBe(true);expect(draft.total).toBe('12.50');});
 it('summarises totals per assignment and reconciles with the receipt',()=>{
  const draft=forDinner();draft.payer='B';draft.items[1].target='';
  const summary=reviewSummary(draft,trip);
  expect(summary.ready).toBe(true);expect(summary.difference).toBe(0);
  expect(summary.groups).toEqual([{target:'',name:'As above',people:3,amount:900,items:1},{target:'dinner',name:'Pasta night',people:2,amount:350,items:2}]);
 });
 it('blocks confirmation on mismatch, bad amounts and events nobody joins',()=>{
  const draft=forDinner();draft.items[0].amount='3.00';draft.items[1].amount='x';draft.items[2].target='hike';
  const summary=reviewSummary(draft,trip);
  expect(summary.ready).toBe(false);
  expect(summary.problems.join(' ')).toMatch(/amount like/);expect(summary.problems.join(' ')).toMatch(/Hike has nobody/);
 });
 it('builds a balanced expense that the domain can allocate',()=>{
  const draft=forDinner();draft.payer='B';draft.items[1].target='';
  const expense=expenseFromDraft(draft,trip,'r',key);
  expect(expense).toMatchObject({title:'Coop',date:'2026-10-02',total:1250,payers:[{familyId:'B',amount:1250}],receiptIds:['r'],status:'posted'});
  expect(expense.lines[0].splits[0]).toMatchObject({eventId:'dinner',eventVersion:3,weights:trip.events[0].participants});
  const allocations=allocateExpense({total:expense.total,payers:expense.payers,splits:expense.lines.flatMap(l=>l.splits)},trip.people);
  expect(allocations.reduce((s,a)=>s+a.amount,0)).toBe(1250);
  const byFamily=(f:string)=>allocations.filter(a=>a.familyId===f).reduce((s,a)=>s+a.amount,0);
  // Pasta night (350) split Ana/Ben; sunscreen (900) equally between the families.
  expect(byFamily('A')).toBe(175+450);expect(byFamily('B')).toBe(175+450);
 });
 it('charges an item to one family only, split among its people',()=>{
  const draft=forDinner();draft.payer='B';
  draft.items[1].target=familyTarget('A');
  const summary=reviewSummary(draft,trip);
  expect(summary.ready).toBe(true);
  expect(summary.groups.find(g=>g.target===familyTarget('A'))).toMatchObject({name:'Only Rossi',people:2,amount:900});
  const expense=expenseFromDraft(draft,trip,'r',key);
  const sunscreen=expense.lines.find(l=>l.label==='Sunscreen')!;
  expect(sunscreen.splits[0]).toMatchObject({eventId:null,weights:[{id:'a1',weight:1},{id:'a2',weight:.5}]});
  const alloc=allocateExpense({total:expense.total,payers:expense.payers,splits:expense.lines.flatMap(l=>l.splits)},trip.people);
  const byFamily=(f:string)=>alloc.filter(a=>a.familyId===f).reduce((n,a)=>n+a.amount,0);
  // Pasta night (350) split Ana/Ben; sunscreen (900) only the Rossis.
  expect(byFamily('A')).toBe(175+900);expect(byFamily('B')).toBe(175);
 });
 it('charges an item to one person, or to a custom split from the split editor',()=>{
  const draft=forDinner();draft.payer='B';
  draft.items[1].target=personTarget('a2');
  let summary=reviewSummary(draft,trip);
  expect(summary.groups.find(g=>g.target===personTarget('a2'))).toMatchObject({name:'Only Leo',people:1,amount:900});
  // A custom split that is not finished blocks confirming and says why.
  draft.items[1].target=CUSTOM;draft.items[1].custom={error:'The amounts add up to €5.00, not €9.00.'};
  summary=reviewSummary(draft,trip);
  expect(summary.ready).toBe(false);expect(summary.problems.join(' ')).toMatch(/Sunscreen: The amounts add up/);
  draft.items[1].custom={mode:'exact',weights:[],fixed:[],personFixed:[{personId:'a1',amount:600},{personId:'b1',amount:300}],people:2};
  summary=reviewSummary(draft,trip);
  expect(summary.ready).toBe(true);
  expect(summary.groups.find(g=>g.name==='Sunscreen · custom split')).toMatchObject({people:2,amount:900});
  const expense=expenseFromDraft(draft,trip,'r',key);
  const alloc=allocateExpense({total:expense.total,payers:expense.payers,splits:expense.lines.flatMap(l=>l.splits)},trip.people);
  const byFamily=(f:string)=>alloc.filter(a=>a.familyId===f).reduce((n,a)=>n+a.amount,0);
  expect(byFamily('A')).toBe(175+600);expect(byFamily('B')).toBe(175+300);
 });
});

it('D08 requires a valid date and bounded integer extractions',()=>{
 for(const date of ['','2026-02-31']){
  const draft=draftFromReceipt({...receipt,date},trip,receipt.date,key);
  expect(draft.date).toBe('');
  expect(reviewSummary(draft,trip).problems).toContain('Choose a date.');
  draft.date=receipt.date;
  // Nothing else is missing: the items follow the split of the receipt.
  expect(reviewSummary(draft,trip).ready).toBe(true);
 }
 for(const amount of [100_000_001,-100_000_001,1.1]){
  const draft=draftFromReceipt({...receipt,total:amount,items:[{label:'Bread',amount}]},trip,receipt.date,key);
  expect(draft.total).toBe('');
  expect(draft.items[0].amount).toBe('');
  expect(reviewSummary(draft,trip).ready).toBe(false);
 }
});
