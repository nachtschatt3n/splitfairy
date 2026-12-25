import {describe,expect,it} from 'vitest';
import {readOf,scoreCredits,totalTooLow} from '../scripts/engineering/score-credits.js';
import {FIXTURES,receiptSvg,type Fixture} from './receipts/fixtures.js';

// The scorer itself runs by hand, against a model. What it counts is checked here, without one.
const sum=(rows:{amount:number}[]=[])=>rows.reduce((n,row)=>n+row.amount,0);
const held=FIXTURES.filter(f=>f.holdOut),added=FIXTURES.filter(f=>f.expect.credits&&!f.holdOut),find=(id:string)=>FIXTURES.find(f=>f.id===id)!;
const perfect=({expect:e}:Fixture)=>({total:e.total,items:e.items,credits:e.credits??[]});

describe('the receipts for measuring the reader',()=>{
 it('are the 22 from before, 14 for credits, seven with one, and eight hold-outs, four with one',()=>{
  const withCredit=(list:Fixture[])=>list.filter(f=>f.expect.credits!.length).length;
  expect([FIXTURES.length-added.length-held.length,added.length,withCredit(added),held.length,withCredit(held)]).toEqual([22,14,7,8,4]);
  expect(new Set(FIXTURES.map(f=>f.id)).size).toBe(44);
 });
 it('add up, but for the three that must not',()=>{
  const open=[...added,...held].filter(f=>sum(f.expect.items)-sum(f.expect.credits)!==f.expect.total).map(f=>f.id);
  expect(open).toEqual(['credit-gift-card-full-total','no-credit-mismatch','hold-credit-gift-and-card']);
 });
 it('print every line of the expected reading, on one photo or two',()=>{
  const escaped=(text:string)=>text.replace(/&/g,'&amp;');
  for(const f of [...added,...held]){
   const printed=receiptSvg(f)+(f.second?receiptSvg(f,2):'');
   for(const {label} of [...f.expect.items,...f.expect.credits!])expect(printed,f.id).toContain(`>${escaped(label)}<`);
  }
  const two=find('credit-second-photo');
  expect(receiptSvg(two)).not.toContain('Prämie');expect(receiptSvg(two,2)).toContain('Prämie');expect(receiptSvg(two,2)).not.toContain(two.header[0]);
 });
});

describe('scoring credits',()=>{
 const two=find('credit-two'),before=find('credit-before-sum'),score=(f:Fixture,over:object={})=>{const {notes,...counts}=scoreCredits(f.expect,{...perfect(f),...over});return {...counts,notes:notes.map(n=>n.trim().replace(/\s+/g,' '))};};
 it('finds all and invents none in a right reading',()=>{
  for(const f of FIXTURES)expect([f.id,score(f)]).toEqual([f.id,{found:f.expect.credits?.length??0,invented:0,hidden:0,notes:[]}]);
 });
 it('calls a missed credit hidden only when the totals match without it',()=>{
  expect(score(two,{credits:[two.expect.credits![0]]})).toEqual({found:1,invented:0,hidden:0,notes:['CREDIT MISSED Gift Card (2500)']});
  // The full total instead, or the credit read as a discount: nothing asks any more.
  expect(score(two,{credits:[],total:8154})).toMatchObject({found:0,hidden:2});
  expect(score(before,{credits:[],items:[...before.expect.items,{label:'Gutschein',amount:-500}]})).toMatchObject({hidden:1,notes:['CREDIT HIDDEN Gutschein eingelöst (500), and the totals match']});
 });
 it('tells a wrong amount from an invented credit',()=>{
  expect(score(before,{credits:[{label:'GUTSCHEIN eingelöst',amount:1430}]})).toEqual({found:0,invented:0,hidden:0,notes:['CREDIT AMOUNT Gutschein eingelöst: expected 500, read 1430']});
  expect(score(before,{credits:[...before.expect.credits!,{label:'Bar',amount:1430}]})).toMatchObject({found:1,invented:1});
  for(const id of ['no-credit-points','us-coupon-discount'])expect(score(find(id),{credits:[{label:'Rewards balance',amount:650}]})).toMatchObject({invented:1,hidden:0});
 });
 it('counts a total read too low on receipts without a credit only',()=>{
  const ordinary=find('no-credit-change').expect;
  expect([1339,1340,1341,null].map(total=>totalTooLow(ordinary,{total}))).toEqual([true,false,false,false]);
  expect(totalTooLow(two.expect,{total:1})).toBe(false);
 });
 it('takes a reading from where the reader stored it',()=>{
  const base={id:'r',status:'review' as const,merchant:'',date:'2026-10-19',error:null,version:1,authorId:'u'},items=[{label:'Boots',amount:6400}],credits={lines:[{label:'Store Credit',amount:1500}],pages:1};
  expect(readOf({...base,items,total:4900,currency:'EUR',credits})).toEqual({currency:'EUR',date:'2026-10-19',total:4900,items,credits:credits.lines});
  expect(readOf({...base,items:[],total:null,reading:{printed:'£',currency:'GBP',total:4900,items,pages:1},credits})).toMatchObject({currency:'GBP',total:4900,items,credits:credits.lines});
 });
});
