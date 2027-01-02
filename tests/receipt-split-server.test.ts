import {execFileSync} from 'node:child_process';
import {mkdir,mkdtemp,realpath,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {Store} from '../apps/server/src/store.js';
import {WHOLE,draftFromReceipt,expenseFromDraft,restoreReview,storedReview,type ReceiptDraft} from '../apps/web/src/receipt-draft.js';
import {draftFromExpense,lineId,resolveDraft,type Splits} from '../apps/web/src/receipt-split.js';
import {startSplit} from '../apps/web/src/split.js';
import {command,currencyTrip,organizer,scanned,sent} from './support/currency-trip.js';
import {missing} from './support/tools.js';
/** D17 and D19 on the server, and for the release a rollback goes back to. */
const RELEASE='v1.5.0';
let commit:string|null=null;try{commit=execFileSync('git',['rev-parse','--verify','--quiet',`refs/tags/${RELEASE}^{commit}`],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();}catch{/* no such tag here */}
if(!commit&&process.env.CI)throw new Error(`CI must provide the ${RELEASE} tag`);
let n=0;const key=()=>`k${++n}`;
function world(){
 const t=currencyTrip();t.save('person',{id:'leo',name:'Leo',familyId:'cedar',weight:1,version:0});
 t.put(trip=>{trip.receipts=[scanned({total:1001,items:[{label:'A',amount:1101},{label:'B',amount:-100}]})];});
 const draft=draftFromReceipt(t.trip().receipts[0],t.trip(),'',key);
 const build=(d:ReceiptDraft=draft,splits:Splits={})=>expenseFromDraft(resolveDraft(d,splits,t.trip()),t.trip(),'r1',key);
 const post=(value:any)=>t.save('expense',value,value.version);
 return {...t,draft,build,post,owed:()=>['cedar','elm'].map(f=>t.trip().expenses[0].allocations.reduce((s,a)=>s+(a.familyId===f?a.amount:0),0))};
}
describe('the split kept beside the items',()=>{
 it('is stored, and comes back when an older app or an assistant leaves it out',()=>{
  const w=world(),e=w.build();w.post(e);
  const saved=w.trip().expenses[0];expect(saved.split).toEqual(e.split);expect(saved.lines.map(l=>l.whole)).toEqual([true,true]);expect(w.owed()).toEqual([501,500]);
  const {split:_,...rest}=sent(saved);w.post({...rest,title:'Renamed',lines:rest.lines.map(({whole:_w,...l})=>l)});
  expect(w.trip().expenses[0]).toMatchObject({title:'Renamed',split:e.split,lines:e.lines});expect(w.owed()).toEqual([501,500]);
 });
 it('is dropped when it does not say what the items say',()=>{
  const wrong:((e:any)=>void)[]=[e=>{e.split.fixed[0].amount++;e.split.fixed[1].amount--;},e=>{e.split.amount=1;},e=>{e.lines[0].whole=undefined;},e=>{e.split={amount:1001,eventId:null,weights:[{id:'nobody',weight:1}],fixed:[],personFixed:[]};},e=>{e.split.eventId='gone';}];
  for(const change of wrong){
   const w=world(),e=structuredClone(w.build());change(e);w.post(e);
   const saved=w.trip().expenses[0];expect(saved.split).toBeUndefined();expect(saved.lines.some(l=>l.whole)).toBe(false);expect(w.owed()).toEqual([501,500]);
  }
 });
 it('can be changed after confirming, with the recorded one in the history, and only by whoever may edit',()=>{
  const w=world();w.post(w.build());
  const {draft,splits}=draftFromExpense(w.trip().expenses[0],w.trip());
  const next={...sent(w.trip().expenses[0]),...expenseFromDraft(resolveDraft(draft,{...splits,[WHOLE]:{...startSplit(w.trip()),mode:'equal'}},w.trip()),w.trip(),'r1',key),id:w.trip().expenses[0].id,version:1};
  const guest={id:'u2',email:'guest@example.invalid',name:'Guest',admin:false};w.store.addUser(guest);
  expect(()=>w.store.mutate(guest,w.id,command('expense',next,1))).toThrow();
  w.post(next);expect(w.owed()).toEqual([667,334]);expect(w.trip().receipts[0]).toMatchObject({status:'posted'});
  expect(w.store.expenseRevisions(organizer,w.id,next.id)).toHaveLength(1);
  // Voiding keeps it and releases the receipt.
  w.post({...sent(w.trip().expenses[0]),status:'void'});expect(w.trip().expenses[0].split).toMatchObject({mode:'equal'});expect(w.trip().receipts[0].status).toBe('review');
 });
 it('needs the people who join the plan now',()=>{
  const w=world();w.save('event',{id:'meal',title:'Meal',date:'2026-03-03',kind:'dinner',participants:[{id:'ana',weight:1},{id:'ben',weight:1}],version:0});
  const e=w.build({...w.draft,plan:'meal'}),event=w.trip().events[0];
  w.save('event',{...event,participants:[{id:'ben',weight:1}]},event.version);
  expect(()=>w.post(e)).toThrow();
 });
 it.each([['renamed',['ana','ben'],551],['joined by somebody else',['ana','ben','leo'],734]] as const)('an older receipt for a plan that was %s can be changed',(_,people,cedar)=>{
  const w=world(),join=(ids:readonly string[])=>ids.map(id=>({id,weight:1}));w.save('event',{id:'meal',title:'Meal',date:'2026-03-03',kind:'dinner',participants:join(['ana','ben']),version:0});
  const {split:_s,...old}=w.build({...w.draft,plan:'meal'});w.post({...old,lines:old.lines.map(({whole:_w,...l})=>({...l,splits:l.splits.map(x=>({...x,personFixed:[]}))}))});
  const event=w.trip().events[0];w.save('event',{...event,title:'Late meal',participants:join(people)},event.version);
  const saved=w.trip().expenses[0],{draft,splits}=draftFromExpense(saved,w.trip());
  draft.items[1]={...draft.items[1],target:'family:elm',kept:undefined};
  w.post({...sent(saved),...expenseFromDraft(resolveDraft(draft,splits,w.trip()),w.trip(),'r1',lineId),id:saved.id,version:1});
  expect(w.trip().expenses[0].version).toBe(2);expect(w.owed()).toEqual([cedar,1001-cedar]);
 });
});
describe('the normal split of a trip',()=>{
 it('is set by an organizer, and a client that does not know it leaves it alone',()=>{
  const w=world(),guest={id:'u2',email:'guest@example.invalid',name:'Guest',admin:false};w.store.addUser(guest);
  expect(()=>w.store.mutate(guest,w.id,command('trip',{normalSplit:'equal'},w.trip().version))).toThrow();
  for(const wrong of ['exact','',null,1,{}])expect(()=>w.save('trip',{normalSplit:wrong},w.trip().version)).toThrow('Unknown normal split');
  w.save('trip',{normalSplit:'equal'},w.trip().version);w.save('trip',{name:'Renamed'},w.trip().version);expect(w.trip()).toMatchObject({name:'Renamed',normalSplit:'equal'});
  w.save('trip',{normalSplit:'families'},w.trip().version);expect('normalSplit' in w.trip()).toBe(false);
  expect(w.trip().activity.slice(0,3).map(a=>a.description)).toEqual(['changed the normal split','save trip','changed the normal split']);
 });
 it.each([['families',[501,500]],['equal',[667,334]],['shares',[601,400]]] as const)('starts a new receipt with %s',(mode,owed)=>{
  const w=world();w.save('person',{...w.trip().people.find(p=>p.id==='leo')!,weight:.5},1);w.save('trip',{normalSplit:mode},w.trip().version);
  w.post(w.build(draftFromReceipt(w.trip().receipts[0],w.trip(),'',key)));expect(w.owed()).toEqual(owed);expect(w.trip().expenses[0].split?.mode).toBe(mode);
 });
 it('leaves saved expenses, open reviews and reviews of v1.6.0 as they are',()=>{
  const w=world(),{start:_,...older}=w.draft,before=w.build();
  w.save('trip',{normalSplit:'equal'},w.trip().version);
  for(const draft of [w.draft,older])expect(w.build(draft).split).toEqual(before.split);
  const fresh=draftFromReceipt(w.trip().receipts[0],w.trip(),'',key);
  for(const [start,expected] of [[undefined,'families'],['equal','equal'],['damaged','families']] as const)expect(restoreReview({draft:{...w.draft,start:start as any},splits:{}},fresh,w.trip().receipts[0]).start).toBe(expected);
  w.post(before);w.save('trip',{normalSplit:'shares'},w.trip().version);expect(w.owed()).toEqual([501,500]);
  const {draft,splits}=draftFromExpense(w.trip().expenses[0],w.trip());expect(resolveDraft(draft,splits,w.trip()).whole).toMatchObject({mode:'families'});
 });
});
describe.skipIf(missing(commit,`the ${RELEASE} tag`))(`${RELEASE}, run from its own code`,{timeout:30_000},()=>{
 let work='',old:any;
 beforeAll(async()=>{
  work=await realpath(await mkdtemp(join(tmpdir(),'splitfairy-split-old-')));const source=join(work,'old');await mkdir(source);
  execFileSync('tar',['-x','-C',source],{input:execFileSync('git',['archive',commit!,'apps','packages','package.json','tsconfig.json'],{maxBuffer:1e8})});
  await symlink(await realpath(resolve('node_modules')),join(source,'node_modules'));
  const load=(path:string)=>import(join(source,path));old={...await load('apps/server/src/store.ts'),...await load('apps/web/src/receipt-draft.ts')};
 },60_000);
 afterAll(()=>rm(work,{recursive:true,force:true}));
 it('reads, renames, voids and posts such an expense with the same amounts',()=>{
  const w=world();w.post(w.build());const before=w.trip().expenses[0].allocations,previous=new old.Store(w.store.db);
  const now=()=>previous.getTrip(organizer,w.id).expenses[0],send=(value:any)=>previous.mutate(organizer,w.id,command('expense',value,value.version));
  expect(now().allocations).toEqual(before);
  send({...sent(now()),title:'Market'});send({...sent(now()),status:'void'});send({...sent(now()),status:'posted'});expect(now().allocations).toEqual(before);
  // Back here: still the same amounts, and the split can be changed.
  const again=new Store(w.store.db).getTrip(organizer,w.id).expenses[0];expect(again).toMatchObject({title:'Market',allocations:before});
  expect(draftFromExpense(again,w.trip()).draft.items).toHaveLength(2);
 });
 it('opens a review begun here, with every amount',()=>{
  const w=world(),receipt=w.trip().receipts[0],stored=JSON.parse(JSON.stringify(storedReview(w.draft,{[WHOLE]:startSplit(w.trip())},receipt,w.trip())));
  const back=old.restoreReview(stored,old.draftFromReceipt(receipt,w.trip(),'',key),receipt);
  expect(back.items.map((i:any)=>[i.label,i.amount])).toEqual([['A','11.01'],['B','-1.00']]);
 });
});
