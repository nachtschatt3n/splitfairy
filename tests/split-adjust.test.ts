import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {allocateExpense} from '../packages/domain/src/accounting.js';
import type {Split} from '../packages/domain/src/model.js';
import {freshTrip} from '../apps/server/src/store.js';
import {SplitEditor,compileSplit,initialSplit,restates,type SplitState} from '../apps/web/src/split.js';

const trip=freshTrip('t','Coast','2026-10-01','2026-10-09');
trip.families=['A','B','C'].map(id=>({id,name:`Family ${id}`,version:1}));
trip.people=[['a','Ada','A'],['b','Ben','B'],['c','Cleo','C']].map(([id,name,familyId])=>({id,name,familyId,weight:1,version:1}));
const stay=trip.people.filter(p=>p.id!=='c');
const saved=(split:object,amount:number):Split=>({amount,eventId:null,...split} as Split);
const shares=(split:object,amount:number)=>{
 const owed:Record<string,number>={};
 for(const row of allocateExpense({total:amount,payers:[{familyId:'A',amount}],splits:[saved(split,amount)]},trip.people))owed[row.personId!]=(owed[row.personId!]??0)+row.amount;
 return owed;
};
const compiled=(state:SplitState,amount:number,people=trip.people)=>{const result=compileSplit(state,people,amount,trip);if('error' in result)throw new Error(result.error);return result;};
/** A stay for two of the three, with something on top for one of them. */
const cost=()=>saved(compiled({...initialSplit(trip,stay,null,'adjust'),adjust:{a:'20.00'}},20000,stay),20000);

describe('an Adjustments split keeps its people',()=>{
 it('charges nobody new when only the amount changes',()=>{
  const split=cost();
  expect(shares(split,20000)).toEqual({a:11000,b:9000});
  expect(shares(compiled(initialSplit(trip,trip.people,split),21000),21000)).toEqual({a:11500,b:9500});
  expect(shares(compiled(initialSplit(trip,trip.people,split),-21000),-21000)).toEqual({a:-11500,b:-9500});
  expect(restates(trip,trip.people,split)).toBe(true);
  expect(restates(trip,stay,split)).toBe(true);
 });
 it('starts with everyone, and lets people in and out',()=>{
  const fresh=initialSplit(trip,trip.people,null,'adjust');
  expect(shares(compiled(fresh,300),300)).toEqual({a:100,b:100,c:100});
  const opened=initialSplit(trip,trip.people,cost());
  expect(shares(compiled({...opened,people:[...opened.people,'c']},21000),21000)).toEqual({a:8334,b:6333,c:6333});
  // Somebody who does not share the rest still owes exactly what is written next to them.
  expect(shares(compiled({...opened,people:['b']},21000),21000)).toEqual({a:2000,b:19000});
 });
 it('keeps someone who only has an amount of their own out of the rest',()=>{
  const split=saved({mode:'adjust',weights:[{id:'a',weight:1}],fixed:[],personFixed:[{personId:'c',amount:500}]},2500);
  expect(shares(compiled(initialSplit(trip,trip.people,split),3500),3500)).toEqual({a:3000,c:500});
  const all=saved({mode:'adjust',weights:[],fixed:[],personFixed:[{personId:'c',amount:500}]},500);
  expect(restates(trip,trip.people,all)).toBe(true);
 });
 it('says so when nobody is left for the rest',()=>{
  const state:SplitState={...initialSplit(trip,trip.people,null,'adjust'),people:[],adjust:{a:'2.00'}};
  expect(compileSplit(state,trip.people,300,trip)).toEqual({error:'Choose at least one person.'});
  expect(shares(compiled(state,200),200)).toEqual({a:200});
  const html=renderToStaticMarkup(createElement(SplitEditor,{trip,people:trip.people,total:300,value:{...state,adjust:{}},onChange:()=>{}}));
  expect(html).toContain('Choose at least one person.');
 });
 it('shows who shares the rest, and how many they are',()=>{
  const html=renderToStaticMarkup(createElement(SplitEditor,{trip,people:trip.people,total:21000,value:initialSplit(trip,trip.people,cost()),onChange:()=>{}}));
  expect(html.match(/<input[^>]*type="checkbox"[^>]*>/g)!.map(box=>[/aria-label="([^"]*)"/.exec(box)![1],box.includes('checked')])).toEqual([['Ada shares the rest',true],['Ben shares the rest',true],['Cleo shares the rest',false]]);
  expect(html).toContain('€190.00 shared equally (2 people), €20.00 in adjustments');
 });
});
