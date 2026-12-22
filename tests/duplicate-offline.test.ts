import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {allocateExpense} from '../packages/domain/src/accounting.js';
import {openPairs} from '../packages/domain/src/duplicates.js';
import type {Command,Expense,PairAnswer,Trip} from '../packages/domain/src/model.js';
import {builtBy,overlay} from '../apps/web/src/overlay.js';
import {buildingOn,type Pending} from '../apps/web/src/offline.js';
import {canChange} from '../apps/web/src/money.js';
import {t as app} from '../apps/web/src/i18n/app.js';
import {setLanguage} from '../apps/web/src/language.js';
import {dinner,freshId,pairTrip,people,type PairTrip} from './support/pair-trip.js';
import {sent} from './support/currency-trip.js';

let world:PairTrip;
beforeEach(()=>{world=pairTrip();});
afterEach(()=>world.db.close());
const resolve=(trip:Trip,answer:PairAnswer,kept:string,other:string,value:object={}):Command=>{
 const [k,o]=[kept,other].map(id=>trip.expenses.find(e=>e.id===id)!);
 return {mutationId:freshId(),entity:'expense',action:'resolve',expectedVersion:k.version,value:{...sent(k),...value},pair:{answer,id:other,version:o.version}};
};
const saved=(value:object,notDuplicateOf?:Command['notDuplicateOf']):Command=>({mutationId:freshId(),entity:'expense',action:'save',expectedVersion:0,value,...(notDuplicateOf?{notDuplicateOf}:{})});
const ids=(trip:Trip,me?:string)=>openPairs(trip,me).map(pair=>pair.map(e=>e.id));

describe('an answer shown before the server has it',()=>{
 it.each<[PairAnswer,object]>([['both',{}],['one',{}],['merge',{notes:'Card\nCash tip'}],['merge',{notes:undefined}]])('is what the server makes of it: %s %j',(answer,value)=>{
  world.scan({id:'r1',total:2000,authorId:'ben'});
  world.save('ana',dinner('a',{notes:'Card'}));world.save('ben',dinner('b',{notes:'Cash tip',receiptIds:['r1']}));
  const before=world.trip(),command=resolve(before,answer,'a','b',value),shown=overlay(before,[command]);
  world.send('olga',command);
  const after=world.trip();
  expect(shown.expenses).toEqual(after.expenses);
  expect(shown.notDuplicates).toEqual(after.notDuplicates);
  expect(ids(shown)).toEqual([]);
  // Whoever edits one of them next builds on the answer, unless it changed neither.
  expect(shown.expenses.map(builtBy)).toEqual({both:[undefined,undefined],one:[undefined,command.mutationId],merge:[command.mutationId,command.mutationId]}[answer]);
  expect(before.expenses.map(e=>e.status)).toEqual(['posted','posted']);
 });
 it('adds nothing to an answer the server already has, or to one it will refuse',()=>{
  for(const id of ['a','b'])world.save('ana',dinner(id));
  const before=world.trip(),keep=resolve(before,'one','a','b'),merge=resolve(before,'merge','b','a',{notes:'Mine'});
  world.send('olga',keep);
  const after=world.trip();
  for(const late of [keep,merge])expect(overlay(after,[late])).toEqual(after);
  expect(overlay(after,[{...keep,pair:{...keep.pair!,id:'gone'}}])).toEqual(after);
  expect(overlay(after,[{...keep,value:null}])).toEqual(after);
 });
 it('leaves a stay as it is until the server has moved it',()=>{
  world.save('ana',dinner('a',{category:'stay'}));world.save('ben',dinner('b',{category:'stay'}));
  world.send('olga',{entity:'stay',value:{id:'cabin',name:'Cabin',from:'2026-03-02',to:'2026-03-04',guests:[],schedule:[],expenseId:'b'}});
  const before=world.trip(),shown=overlay(before,[resolve(before,'one','a','b')]);
  expect(shown.stays).toEqual(before.stays);
 });
});

describe('"Two payments: save" without a connection',()=>{
 it('is remembered at once, and only for what was shown',()=>{
  world.save('ana',dinner('a'));world.save('ana',dinner('b',{payer:'elm'}));
  const before=world.trip(),mine=dinner('mine'),seen=(id:string)=>{const {date,total}=before.expenses.find(e=>e.id===id)!;return {id,date,total};};
  expect(ids(overlay(before,[saved(mine)]),'ben').filter(pair=>pair.includes('mine'))).toHaveLength(2);
  const answered=saved(mine,[seen('a'),{...seen('b'),total:1999},{...seen('a'),id:'gone'}]),shown=overlay(before,[answered]);
  expect(ids(shown,'ben').filter(pair=>pair.includes('mine'))).toEqual([['b','mine']]);
  world.send('ben',answered);
  expect(shown.notDuplicates).toEqual(world.trip().notDuplicates);
  expect(ids(world.trip())).toEqual(ids(shown,'ben'));
 });
 it('can be followed by an answer about the queued expense',()=>{
  world.save('ana',dinner('a'));
  const before=world.trip(),add=saved(dinner('mine')),first=overlay(before,[add]),answer=resolve(first,'one','a','mine');
  const shown=overlay(before,[add,answer]);
  expect(answer.pair!.version).toBe(1);
  expect(shown.expenses.map(e=>[e.id,e.status,e.version])).toEqual([['a','posted',1],['mine','void',2]]);
  for(const command of [add,answer])world.send('ben',command);
  expect(world.trip().expenses.map(e=>[e.id,e.status,e.version])).toEqual([['a','posted',1],['mine','void',2]]);
 });
});

it('keeps the author of an expense that somebody else edits',()=>{
 world.save('ana',dinner('a'));
 const before=world.trip(),shown=overlay(before,[{...saved({...sent(before.expenses[0]),title:'Pizzeria'}),expectedVersion:1}]);
 expect(shown.expenses[0]).toMatchObject({title:'Pizzeria',authorId:'ana',version:2});
 expect(shown.expenses[0].allocations).toEqual(allocateExpense({total:2000,payers:before.expenses[0].payers,splits:before.expenses[0].lines[0].splits},before.people));
});
it('lets whoever queued an expense change it, and nobody else',()=>{
 const trip=world.trip(),queued={} as Expense;
 expect(canChange(trip,people.ana,'member',queued)).toBe(true);
 expect([canChange(trip,null,'member',queued),canChange(trip,people.ana,'viewer',queued),canChange({...trip,archived:true},people.olga,'organizer',queued),canChange(trip,people.ana,'member',{authorId:'ben'})]).toEqual([false,false,false,false]);
});
it('holds back later changes to either expense when an answer is refused, and the answer when one of them is',()=>{
 let seq=0;
 const entry=(command:Partial<Command>):Pending=>{const id=freshId();return {id,tripId:'t',state:'pending',seq:++seq,command:{mutationId:id,entity:'expense',action:'save',expectedVersion:0,value:{},...command} as Command};};
 const a=entry({value:{id:'a'}}),answer=entry({action:'resolve',value:{id:'a'},pair:{answer:'one',id:'b',version:1}}),b=entry({value:{id:'b'}}),c=entry({value:{id:'c'}});
 expect(buildingOn(answer,[a,answer,b,c]).map(e=>e.id)).toEqual([b.id]);
 expect(buildingOn(a,[a,answer,b,c]).map(e=>e.id)).toEqual([answer.id,b.id]);
});
it('says in the activity log what was answered, in both languages',()=>{
 const said=['keep expense','void expense','merge expense'],english=said.map(app.activity);
 expect(english.join()).not.toMatch(/keep|\bvoid\b|merge\b/);
 setLanguage('de');try{for(const [i,text] of said.map(app.activity).entries()){expect(text).toMatch(/^hat .+Ausgabe/);expect(text).not.toBe(english[i]);}}finally{setLanguage('en');}
});
