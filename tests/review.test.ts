import {DatabaseSync} from 'node:sqlite';
import {afterEach,describe,expect,it} from 'vitest';
import {createApp} from '../apps/server/src/app.js';
import {tripDays} from '../apps/web/src/journey.js';
import {ConflictError,freshTrip,InputError,Store} from '../apps/server/src/store.js';
import {claimReceipt,resetInterruptedReceipts} from '../apps/server/src/receipt.js';
import {buildStatements} from '../apps/web/src/statements.js';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {compileSplit,initialSplit,SplitEditor} from '../apps/web/src/split.js';
import {draftFromReceipt} from '../apps/web/src/receipt-draft.js';
import {expenseSchema,paymentSchema,type Command,type Receipt} from '../packages/domain/src/model.js';
import {settleStatus} from '../packages/domain/src/settle-status.js';

const actor={id:'u',email:'original@example.invalid',name:'Original',admin:true};
const day='2026-03-01';
const later='2026-03-03';
const connections:DatabaseSync[]=[];
afterEach(()=>{for(const db of connections.splice(0))db.close();});
function setup(){
 const db=new DatabaseSync(':memory:');
 connections.push(db);
 const store=new Store(db);
 store.addUser(actor);
 const trip=store.createTrip(actor,'US trip',day,'2026-03-02','classic',false,'USD');
 let seq=0;
 const save=(entity:Command['entity'],value:unknown,expectedVersion=0)=>
  store.mutate(actor,trip.id,{entity,action:'save',value,expectedVersion,mutationId:'review-'+(++seq)});
 for(const id of ['a','b'])save('family',{id,name:id,version:0});
 save('person',{id:'p',familyId:'b',name:'P',weight:1,version:0});
 const expense=expenseSchema.parse({id:'expense',date:day,title:'Lunch',category:'food',total:300,
  payers:[{familyId:'a',amount:300}],status:'posted',
  lines:[{id:'l',label:'Lunch',amount:300,splits:[{weights:[{id:'p',weight:1}],fixed:[],amount:300}]}]});
 return {store,save,expense,get:()=>store.getTrip(actor,trip.id)};
}

describe('review regression',()=>{
 it('A13 requires a configured public site for production sign-in links',async()=>{
  const {store}=setup();
  const config={store,adminEmail:actor.email,secret:'synthetic test configuration for link generation',
   secureCookies:true,dataDir:'unused',startWorker:false,sendMail:async()=>{}};
  const valid=await createApp({...config,publicUrl:'https://splitfairy.example.invalid'});
  await valid.ready();
  await valid.close();
  // Fail closed at production startup before any request can supply the public origin.
  const start=async()=>{
   const app=await createApp(config);
   try{await app.ready();}finally{await app.close();}
  };
  await expect(start()).rejects.toThrow(/public.?url|public origin/i);
 });

 it('A14 does not silently keep the former administrator after a configured rotation',async()=>{
  const {store}=setup();
  const replacement={id:'next',name:'Next',email:'next@example.invalid',admin:false};
  store.addUser(replacement);
  const app=await createApp({store,adminEmail:replacement.email,secret:'synthetic administrator rotation configuration',
   dataDir:'unused',startWorker:false,sendMail:async()=>{}});
  try{
   await app.ready();
   expect([store.userById(actor.id)?.admin,store.userById(replacement.id)?.admin]).toEqual([false,true]);
  }finally{await app.close();}
 });

 it('B14 blocks statements for a posted expense with missing historical allocations',()=>{
  const {save,expense}=setup();
  const trip=save('expense',expense);
  expect(buildStatements(trip).map(s=>s.balance)).toEqual([300,-300]);
  trip.expenses[0].allocations=[];
  for(const familyId of ['b','a']){
   trip.people[0].familyId=familyId;
   expect(settleStatus(trip,later).valid).toBe(false);
   expect.soft(()=>buildStatements(trip)).toThrow(/allocat|balance|histor|invalid/i);
  }
 });

 it('B15 nets multiple valid entries and produces executable repayments',()=>{
  const {save,expense}=setup();
  const amount=60_000_000;
  expense.total=expense.payers[0].amount=expense.lines[0].amount=expense.lines[0].splits[0].amount=amount;
  const first=save('expense',expense);
  expect(settleStatus(first,later).owed).toBe(amount);
  const both=save('expense',{...expense,id:'second'});
  const status=settleStatus(both,later);
  expect(status.valid).toBe(true);
  expect(status.owed).toBe(2*amount);
  both.payments=status.transfers.map((transfer,i)=>({...paymentSchema.parse({...transfer,id:'p'+i,date:day}),authorId:actor.id}));
  expect(settleStatus(both,later)).toMatchObject({valid:true,open:false,owed:0});
 });

 it.each([400,-400])('B17 keeps excluded people out of a saved shares split at %i cents',total=>{
  const trip=freshTrip('t','Test',day,later);
  trip.people=['a','b','c'].map(id=>({id,name:id,weight:1,familyId:id,version:1}));
  trip.families=trip.people.map(({id,name,version})=>({id,name,version}));
  const weights=[{id:'a',weight:2},{id:'b',weight:1}];
  const initial=initialSplit(trip,trip.people,{mode:'shares',weights,fixed:[],personFixed:[],amount:300,eventId:null});
  const result=compileSplit(initial,trip.people,total,trip);
  expect(result).toMatchObject({weights});
 });

 it.each(['posted','void'] as const)('B18 prevents a %s expense from reverting to a draft',status=>{
  const {save,expense,get}=setup();
  const posted=save('expense',expense);
  expect(settleStatus(posted,later).owed).toBe(300);
  if(status==='void')save('expense',{...expense,status,version:1},1);
  const before=get();
  const version=before.expenses[0].version;
  expect.soft(()=>save('expense',{...expense,status:'draft',version},version)).toThrow(InputError);
  expect.soft(get().expenses).toEqual(before.expenses);
  if(status==='posted'){
   expect.soft(settleStatus(get(),later).owed).toBe(300);
   expect(()=>save('trip',{archived:true},get().version)).toThrow(InputError);
  }
 });

 it('B16 an old retry cannot recreate a deliberately removed repayment after pruning',()=>{
  const {store,get}=setup();
  const id=get().id;
  const command:Command={entity:'payment',action:'save',mutationId:'old-payment',expectedVersion:0,
   value:{id:'payment',amount:1250,date:day,from:'b',to:'a',version:0}};
  const posted=store.mutate(actor,id,command);
  expect(posted.payments).toHaveLength(1);
  expect(store.mutate(actor,id,command)).toEqual(posted);
  store.mutate(actor,id,{entity:'payment',action:'delete',mutationId:'remove-payment',value:{id:'payment'},expectedVersion:1});
  expect(get().payments).toHaveLength(0);
  store.prune(Date.now()+181*86_400_000);
  // A stale replay can be rejected or acknowledged without writing again.
  try{store.mutate(actor,id,command);}catch(error){expect(error).toBeInstanceOf(ConflictError);}
  expect(get().payments).toHaveLength(0);
 });

 it('E09 shows every day of an accepted 63-day trip across a clock change',()=>{
  const {store}=setup();
  const trip=store.createTrip(actor,'Extended trip','2026-03-01','2026-05-02');
  const days=tripDays(trip);
  expect(new Set(days).size).toBe(63);
  expect(days.at(-1)).toBe(trip.end);
 });

 it('G04 rejects fractional cents and negative payments without modifying the ledger',()=>{
  const {save,get}=setup();
  const before=get();
  for(const amount of [100.5,-100,0]){
   expect(()=>save('payment',{id:'p1',amount,date:day,from:'b',to:'a',version:0})).toThrow();
   expect(get()).toEqual(before);
  }
  expect(save('payment',{id:'p1',amount:101,date:day,from:'b',to:'a',version:0}).payments[0].amount).toBe(101);
 });

 it('D08 does not assign a grocery receipt to an unrelated activity',()=>{
  const {get}=setup();
  const trip=get();
  trip.events=[{id:'hike',kind:'activity',date:day,title:'Hike',participants:[{id:'p',weight:1}],owner:'',notes:'',version:1}];
  const receipt:Receipt={id:'r',merchant:'Shop',status:'review',date:day,items:[{label:'Bread',amount:100}],
   total:100,error:null,authorId:actor.id,version:1};
  const draft=draftFromReceipt(receipt,trip,later,()=>'item');
  expect(draft.items[0].target).toBe('');
 });

 it('D09 advances the trip version when receipt processing starts and recovers',()=>{
  const {store,get}=setup();
  const trip=get();
  trip.receipts.push({id:'r',status:'queued',version:1,authorId:actor.id,merchant:'',date:'',items:[],total:null,error:null});
  store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),trip.id);
  expect(claimReceipt(store)).toEqual({tripId:trip.id,receiptId:'r'});
  const claimed=get();
  expect(claimed.receipts[0].status).toBe('processing');
  expect.soft(claimed.version).toBeGreaterThan(trip.version);
  resetInterruptedReceipts(store);
  expect(get().receipts[0].status).toBe('queued');
  expect(get().version).toBeGreaterThan(claimed.version);
 });
});

it('review regression B14 only a matching prior revision can repair missing history after a family move',()=>{
 const {store,save,expense,get}=setup();
 const posted=save('expense',expense);
 save('expense',{...expense,title:'Renamed'},1);
 const changed=save('person',{...posted.people[0],familyId:'a'},1);
 changed.expenses[0].allocations=[];
 store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(changed),changed.id);
 expect(settleStatus(get(),later).valid).toBe(false);
 const replacement={...expense,lines:[{...expense.lines[0],splits:[{amount:300,weights:[],fixed:[{familyId:'a',amount:300}]}]}]};
 expect(()=>save('expense',replacement,2)).toThrow(/historical/i);
 const repaired=save('expense',expense,2);
 expect(repaired.expenses[0].allocations).toEqual(posted.expenses[0].allocations);
 expect(buildStatements(repaired).map(row=>row.balance)).toEqual([300,-300]);
 expect(store.expenseRevisions(actor,repaired.id,expense.id)).toHaveLength(2);
});

it.each(['equal','families'] as const)('review regression B20 %s USD preview matches the stored uneven cent',mode=>{
 const {save,expense}=setup();
 save('family',{id:'c',name:'Third'});
 save('person',{id:'q',familyId:'a',name:'Q',weight:1});
 const trip=save('person',{id:'r',familyId:'c',name:'R',weight:1});
 const value=initialSplit(trip,trip.people,null,mode);
 const html=renderToStaticMarkup(createElement(SplitEditor,{trip,people:trip.people,total:100,value,onChange:()=>{}}));
 expect(html).toContain('$0.33–$0.34 per '+(mode==='equal'?'person':'family'));
 const compiled=compileSplit(value,trip.people,100,trip);
 if('error' in compiled)throw new Error(compiled.error);
 const saved=save('expense',{...expense,total:100,payers:[{familyId:'a',amount:100}],
  lines:[{id:'one',label:'Lunch',amount:100,splits:[{...compiled,amount:100}]}]});
 expect(saved.expenses[0].allocations.map(a=>a.amount).sort()).toEqual([33,33,34]);
});
