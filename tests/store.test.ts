import {describe,it,expect,beforeEach} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {Store,ConflictError,InputError} from '../apps/server/src/store.js';
import type {Command} from '../packages/domain/src/model.js';
const db=new DatabaseSync(':memory:');
const store=new Store(db);
beforeEach(()=>store.resetForTests());
const actor={id:'u1',email:'a@example.com',name:'A',admin:true};
const cmd=(entity:Command['entity'],value:unknown,expectedVersion=0,mutationId='m1')=>({entity,value,expectedVersion,mutationId,action:'save' as const});
describe('trip mutation store',()=>{
 it('applies different entity changes and suppresses duplicate retry',()=>{
  store.addUser(actor);const trip=store.createTrip(actor,'Italy', '2026-10-01','2026-10-09');
  const first=store.mutate(actor,trip.id,cmd('family',{id:'f1',name:'Family A',version:0}));
  expect(first.families).toHaveLength(1);
  expect(store.mutate(actor,trip.id,cmd('family',{id:'f1',name:'Family A',version:0})).families).toHaveLength(1);
  store.mutate(actor,trip.id,cmd('shopping',{id:'s1',text:'eggs',eventId:null,done:false,version:0},0,'m2'));
  expect(store.getTrip(actor,trip.id).shopping[0].text).toBe('eggs');
 });
 it('rejects stale changes without losing another entity',()=>{
  store.addUser(actor);const trip=store.createTrip(actor,'Italy','2026-10-01','2026-10-09');
  store.mutate(actor,trip.id,cmd('family',{id:'f1',name:'Family A',version:0}));
  expect(()=>store.mutate(actor,trip.id,cmd('family',{id:'f1',name:'Family B',version:0},0,'m2'))).toThrow(ConflictError);
  expect(store.getTrip(actor,trip.id).families[0].name).toBe('Family A');
 });
 it('blocks unrelated users from reading the trip',()=>{
  store.addUser(actor);const trip=store.createTrip(actor,'Italy','2026-10-01','2026-10-09');
  expect(()=>store.getTrip({id:'u2',email:'other@example.com',name:'Other',admin:false},trip.id)).toThrow();
 });
 it('requires organizer to manage families',()=>{
  store.addUser(actor);const trip=store.createTrip(actor,'Italy','2026-10-01','2026-10-09');
  const other={id:'u2',email:'b@example.com',name:'B',admin:false};store.addUser(other);store.respondToInvite(other,store.addMember(actor,trip.id,other.email,'member'),'accept');
  expect(()=>store.mutate(other,trip.id,cmd('family',{id:'f1',name:'Family A',version:0}))).toThrow();
 });
 it('freezes posted amounts and rejects changed event participants',()=>{
  store.addUser(actor);const trip=store.createTrip(actor,'Italy','2026-10-01','2026-10-09');
  store.mutate(actor,trip.id,cmd('family',{id:'f1',name:'A',version:0}));
  store.mutate(actor,trip.id,cmd('person',{id:'p1',name:'Ann',familyId:'f1',weight:1,version:0},0,'m2'));
  store.mutate(actor,trip.id,cmd('event',{id:'e1',title:'Dinner',date:'2026-10-01',kind:'dinner',owner:'',notes:'',participants:[{id:'p1',weight:1}],version:0},0,'m3'));
  const expense={id:'x1',title:'Groceries',date:'2026-10-01',category:'food',total:100,payers:[{familyId:'f1',amount:100}],lines:[{id:'l1',label:'Eggs',amount:100,splits:[{amount:100,eventId:'e1',eventVersion:1,weights:[{id:'p1',weight:1}],fixed:[]}]}],notes:'',receiptIds:[],status:'posted',version:0};
  store.mutate(actor,trip.id,cmd('expense',expense,0,'m4'));
  expect(store.getTrip(actor,trip.id).expenses[0].allocations).toEqual([{personId:'p1',familyId:'f1',amount:100}]);
  store.mutate(actor,trip.id,cmd('event',{id:'e1',title:'Dinner',date:'2026-10-01',kind:'dinner',owner:'',notes:'',participants:[],version:1},1,'m5'));
  expect(()=>store.mutate(actor,trip.id,cmd('expense',{...expense,id:'x2'},0,'m6'))).toThrow(ConflictError);
 });
});
describe('receipt lifecycle',()=>{
 function setup(){
  store.addUser(actor);const trip=store.createTrip(actor,'Italy','2026-10-01','2026-10-09');
  store.mutate(actor,trip.id,cmd('family',{id:'f1',name:'A',version:0},0,'r1'));
  store.mutate(actor,trip.id,cmd('person',{id:'p1',name:'Ann',familyId:'f1',weight:1,version:0},0,'r2'));
  const t=store.getTrip(actor,trip.id);t.receipts.push({id:'rc',status:'review',items:[{label:'Eggs',amount:300}],total:300,merchant:'Shop',date:'2026-10-01',error:null,version:1,authorId:actor.id});
  store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(t),t.id);
  const expense={id:'x1',title:'Shop',date:'2026-10-01',category:'food',total:300,payers:[{familyId:'f1',amount:300}],lines:[{id:'l1',label:'Eggs',amount:300,splits:[{amount:300,eventId:null,weights:[{id:'p1',weight:1}],fixed:[]}]}],notes:'',receiptIds:['rc'],status:'posted',version:0};
  return {tripId:trip.id,expense};
 }
 it('marks a receipt posted and refuses to post it twice',()=>{
  const {tripId,expense}=setup();
  store.mutate(actor,tripId,cmd('expense',expense,0,'r3'));
  expect(store.getTrip(actor,tripId).receipts[0]).toMatchObject({status:'posted',expenseId:'x1'});
  expect(()=>store.mutate(actor,tripId,cmd('expense',{...expense,id:'x2',lines:[{...expense.lines[0],id:'l2'}]},0,'r4'))).toThrow(/not ready/);
 });
 it('releases the receipt back to review when its expense is voided',()=>{
  const {tripId,expense}=setup();
  store.mutate(actor,tripId,cmd('expense',expense,0,'r3'));
  store.mutate(actor,tripId,cmd('expense',{...expense,status:'void'},1,'r4'));
  expect(store.getTrip(actor,tripId).receipts[0]).toMatchObject({status:'review',expenseId:null});
 });
 it('opens a failed scan for manual correction once',()=>{
  const {tripId}=setup();
  const trip=store.getTrip(actor,tripId);
  trip.receipts[0].status='failed';
  trip.receipts[0].error='Unreadable';
  store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),tripId);
  expect(store.updateReceipt(actor,tripId,'rc','manual').receipts[0]).toMatchObject({status:'review',error:null});
  expect(()=>store.updateReceipt(actor,tripId,'rc','manual')).toThrow(/failed/);
 });
 it('retries failed and dismisses reviewable receipts only',()=>{
  const {tripId}=setup();
  expect(()=>store.updateReceipt(actor,tripId,'rc','retry')).toThrow(/failed/);
  expect(store.updateReceipt(actor,tripId,'rc','dismiss').receipts[0].status).toBe('dismissed');
  expect(()=>store.updateReceipt(actor,tripId,'rc','dismiss')).toThrow();
 });
 it('reports impossible splits as input errors, not server errors',()=>{
  const {tripId,expense}=setup();
  const bad={...expense,receiptIds:[],lines:[{...expense.lines[0],splits:[{amount:300,eventId:null,weights:[{id:'ghost',weight:1}],fixed:[]}]}]};
  expect(()=>store.mutate(actor,tripId,cmd('expense',bad,0,'r5'))).toThrow(InputError);
 });
 it('keeps people who are planned into events',()=>{
  const {tripId}=setup();
  store.mutate(actor,tripId,cmd('event',{id:'e1',title:'Dinner',date:'2026-10-01',kind:'dinner',owner:'',notes:'',participants:[{id:'p1',weight:1}],version:0},0,'r6'));
  expect(()=>store.mutate(actor,tripId,{mutationId:'r7',entity:'person',action:'delete',expectedVersion:1,value:{id:'p1'}})).toThrow(/planned events/);
 });
});
describe('review fixes',()=>{
 const member={id:'u2',email:'b@example.com',name:'B',admin:false};
 function base(){
  store.addUser(actor);store.addUser(member);const trip=store.createTrip(actor,'Italy','2026-10-01','2026-10-09');store.respondToInvite(member,store.addMember(actor,trip.id,member.email,'member'),'accept');
  store.mutate(actor,trip.id,cmd('family',{id:'f1',name:'A',version:0},0,'b1'));
  store.mutate(actor,trip.id,cmd('family',{id:'f2',name:'B',version:0},0,'b2'));
  store.mutate(actor,trip.id,cmd('person',{id:'p1',name:'Ann',familyId:'f1',weight:1,version:0},0,'b3'));
  return trip.id;
 }
 it('only lets the author or an organizer delete a repayment',()=>{
  const id=base();
  store.mutate(actor,id,cmd('payment',{id:'pay',from:'f2',to:'f1',amount:500,date:'2026-10-02',version:0},0,'b4'));
  expect(()=>store.mutate(member,id,{mutationId:'b5',entity:'payment',action:'delete',expectedVersion:1,value:{id:'pay'}})).toThrow(/Access denied/);
  expect(store.getTrip(actor,id).payments).toHaveLength(1);
 });
 it('validates repayment fields strictly',()=>{
  const id=base();
  expect(()=>store.mutate(member,id,cmd('payment',{id:'x'.repeat(5000),from:'f2',to:'f1',amount:5,date:'2026-10-02',version:0},0,'b6'))).toThrow();
  expect(()=>store.mutate(member,id,cmd('payment',{id:'p',from:'f2',to:'f1',amount:5,date:'soon',version:0},0,'b7'))).toThrow();
 });
 it('lets an organizer unarchive a trip',()=>{
  const id=base();
  const t=store.mutate(actor,id,{mutationId:'b8',entity:'trip',action:'save',expectedVersion:store.getTrip(actor,id).version,value:{archived:true}});
  expect(store.mutate(actor,id,{mutationId:'b9',entity:'trip',action:'save',expectedVersion:t.version,value:{archived:false}}).archived).toBe(false);
 });
 it('keeps stored splits across family moves, metadata and void/restore, then validates deliberate edits',()=>{
  const id=base();
  const expense={id:'taxi',title:'Taxi',date:'2026-10-01',category:'transport',total:10000,
   payers:[{familyId:'f1',amount:6000},{familyId:'f2',amount:4000}],
   lines:[{id:'l',label:'Taxi',amount:10000,splits:[{amount:10000,weights:[{id:'p1',weight:1}]}]}],
   notes:'',receiptIds:[],status:'posted',version:0};
  const save=(value:unknown,version:number)=>store.mutate(actor,id,cmd('expense',value,version,'t'+version)).expenses[0];
  const posted=save(expense,0);
  store.mutate(actor,id,cmd('person',{id:'p1',name:'Ann',familyId:'f2',weight:.5},1,'move'));
  const renamed=save({...expense,title:'Ride',lines:[{...expense.lines[0],label:'Ride'}],allocations:[]},1);
  expect(renamed.allocations).toEqual([{personId:'p1',familyId:'f1',amount:10000}]);
  expect(renamed.payers).toEqual(posted.payers);
  expect(()=>save({...renamed,payers:[{familyId:'f2',amount:1}]},2)).toThrow(/Payers/);
  expect(()=>save({...renamed,status:'void',payers:[{familyId:'f2',amount:10000}]},2)).toThrow(/void/i);
  const voided=save({...renamed,status:'void'},2);
  expect(voided.allocations).toEqual(posted.allocations);
  expect(save({...voided,status:'posted'},3).allocations).toEqual(posted.allocations);
  expect(save({...expense,lines:[{...expense.lines[0],splits:[{amount:10000,weights:[],fixed:[{familyId:'f2',amount:10000}]}]}]},4).allocations).toEqual([{personId:null,familyId:'f2',amount:10000}]);
  const revision=db.prepare("SELECT data FROM expense_revisions WHERE trip_id=? AND expense_id='taxi' AND version=4").get(id);
  expect(JSON.parse(String(revision?.data)).allocations).toEqual(posted.allocations);
 });
 it('voids an event expense after the event changed, and keeps paying families',()=>{
  const id=base();
  store.mutate(actor,id,cmd('event',{id:'e1',title:'Dinner',date:'2026-10-01',kind:'dinner',owner:'',notes:'',participants:[{id:'p1',weight:1}],version:0},0,'c1'));
  const expense={id:'x',title:'Dinner',date:'2026-10-01',category:'food',total:100,payers:[{familyId:'f2',amount:100}],lines:[{id:'l',label:'Dinner',amount:100,splits:[{amount:100,eventId:'e1',eventVersion:1,weights:[{id:'p1',weight:1}],fixed:[]}]}],notes:'',receiptIds:[],status:'posted',version:0};
  store.mutate(actor,id,cmd('expense',expense,0,'c2'));
  store.mutate(actor,id,cmd('event',{id:'e1',title:'Dinner',date:'2026-10-01',kind:'dinner',owner:'',notes:'',participants:[],version:1},1,'c3'));
  expect(()=>store.mutate(actor,id,{mutationId:'c4',entity:'family',action:'delete',expectedVersion:1,value:{id:'f2'}})).toThrow(/in use/);
  const renamed=store.mutate(actor,id,cmd('expense',{...expense,title:'Late dinner'},1,'c5')).expenses[0];
  const voided=store.mutate(actor,id,cmd('expense',{...renamed,status:'void'},2,'c6')).expenses[0];
  expect(voided.status).toBe('void');
  // Older voids lost their allocations; recover the last matching saved revision.
  const legacy=store.getTrip(actor,id);
  legacy.expenses[0].allocations=[];
  db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(legacy),id);
  expect(store.mutate(actor,id,cmd('expense',{...voided,status:'posted'},3,'c7')).expenses[0].allocations).toEqual(renamed.allocations);
 });
});
describe('planning',()=>{
 it('allows plans nobody has joined yet and keeps shopping items when a plan is deleted',()=>{
  store.addUser(actor);const trip=store.createTrip(actor,'Italy','2026-10-01','2026-10-09');
  store.mutate(actor,trip.id,cmd('event',{id:'e1',title:'Dinner',date:'2026-10-02',kind:'dinner',owner:'',notes:'',participants:[],version:0},0,'q1'));
  store.mutate(actor,trip.id,cmd('shopping',{id:'s1',text:'Lemons',eventId:'e1',done:false,version:0},0,'q2'));
  const after=store.mutate(actor,trip.id,{mutationId:'q3',entity:'event',action:'delete',expectedVersion:1,value:{id:'e1'}});
  expect(after.events).toHaveLength(0);expect(after.shopping[0]).toMatchObject({text:'Lemons',eventId:null});
 });
 it('blocks deleting a plan with a live expense, but not once that expense is voided',()=>{
  store.addUser(actor);const {id}=store.createTrip(actor,'Italy','2026-10-01','2026-10-09');
  store.mutate(actor,id,cmd('family',{id:'F',name:'Linden',version:0},0,'v1'));
  store.mutate(actor,id,cmd('person',{id:'p',name:'Jonas',familyId:'F',weight:1,email:'',version:0},0,'v2'));
  const ev=store.mutate(actor,id,cmd('event',{id:'e',title:'Dinner',date:'2026-10-02',kind:'dinner',owner:'',notes:'',participants:[{id:'p',weight:1}],version:0},0,'v3')).events[0];
  const expense={id:'x',title:'Fish',date:'2026-10-02',category:'food',total:3000,payers:[{familyId:'F',amount:3000}],lines:[{id:'l',label:'Fish',amount:3000,splits:[{amount:3000,eventId:'e',eventVersion:ev.version,weights:[{id:'p',weight:1}]}]}],notes:'',receiptIds:[],status:'posted',version:0};
  const posted=store.mutate(actor,id,cmd('expense',expense,0,'v4')).expenses[0];
  expect(()=>store.mutate(actor,id,{mutationId:'v5',entity:'event',action:'delete',expectedVersion:ev.version,value:{id:'e'}})).toThrow(/linked to an expense/);
  store.mutate(actor,id,cmd('expense',{...posted,status:'void'},posted.version,'v6'));
  const after=store.mutate(actor,id,{mutationId:'v7',entity:'event',action:'delete',expectedVersion:ev.version,value:{id:'e'}});
  expect(after.events).toHaveLength(0);
  expect(after.expenses[0].lines[0].splits[0].eventId).toBeNull();
 });
});
describe('packing list',()=>{
 it('stores who brings what, rejects unknown families, and frees items when a family is deleted',()=>{
  store.addUser(actor);const trip=store.createTrip(actor,'Italy','2026-10-01','2026-10-09');
  store.mutate(actor,trip.id,cmd('family',{id:'f1',name:'A',version:0},0,'g1'));
  const saved=store.mutate(actor,trip.id,cmd('gear',{id:'x',text:'Beach tent',familyId:'f1',quantity:2,version:0},0,'g2'));
  expect(saved.gear![0]).toMatchObject({text:'Beach tent',familyId:'f1',quantity:2,packed:false,note:''});
  expect(()=>store.mutate(actor,trip.id,cmd('gear',{id:'y',text:'Grill',familyId:'nope',version:0},0,'g3'))).toThrow(/Unknown family/);
  const after=store.mutate(actor,trip.id,{mutationId:'g4',entity:'family',action:'delete',expectedVersion:1,value:{id:'f1'}});
  expect(after.gear![0]).toMatchObject({familyId:null,version:2});
 });
 it('works on trips saved before the packing list existed',()=>{
  store.addUser(actor);const trip=store.createTrip(actor,'Old','2026-10-01','2026-10-09');
  const t=store.getTrip(actor,trip.id);delete (t as any).gear;store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(t),t.id);
  expect(store.mutate(actor,trip.id,cmd('gear',{id:'x',text:'Cooler',familyId:null,version:0},0,'g5')).gear).toHaveLength(1);
 });
});
describe('transport for packing',()=>{
 it('links items to a car or flight, rejects unknown ones, and keeps items when a car is removed',()=>{
  store.addUser(actor);const trip=store.createTrip(actor,'Italy','2026-10-01','2026-10-09');
  store.mutate(actor,trip.id,cmd('family',{id:'f1',name:'Linden',version:0},0,'t1'));
  const car=store.mutate(actor,trip.id,cmd('transport',{id:'c',name:'Linden car',kind:'car',familyId:'f1',version:0},0,'t2'));
  expect(car.transport![0]).toMatchObject({name:'Linden car',kind:'car',familyId:'f1',note:''});
  store.mutate(actor,trip.id,cmd('gear',{id:'g',text:'Roof box',familyId:'f1',transportId:'c',version:0},0,'t3'));
  expect(()=>store.mutate(actor,trip.id,cmd('gear',{id:'h',text:'Tent',transportId:'nope',version:0},0,'t4'))).toThrow(/Unknown transport/);
  const after=store.mutate(actor,trip.id,{mutationId:'t5',entity:'transport',action:'delete',expectedVersion:1,value:{id:'c'}});
  expect(after.transport).toHaveLength(0);expect(after.gear![0]).toMatchObject({text:'Roof box',transportId:null});
 });
});
describe('journey: stays, travel legs and routes',()=>{
 function base(){
  store.addUser(actor);const trip=store.createTrip(actor,'Portugal','2026-10-01','2026-10-11');
  store.mutate(actor,trip.id,cmd('family',{id:'U',name:'Linden',version:0},0,'j1'));
  store.mutate(actor,trip.id,cmd('person',{id:'m',name:'Jonas',familyId:'U',weight:1,version:0},0,'j2'));
  store.mutate(actor,trip.id,cmd('transport',{id:'plane',name:'Linden plane',kind:'plane',familyId:'U',version:0},0,'j3'));
  store.mutate(actor,trip.id,cmd('transport',{id:'car',name:'Rowan car',kind:'car',familyId:null,version:0},0,'j4'));
  return trip.id;
 }
 it('stores stays and rejects a check-out before the first night or an unknown booking cost',()=>{
  const id=base();
  const t=store.mutate(actor,id,cmd('stay',{id:'s',name:'Casa Alfama',from:'2026-10-01',to:'2026-10-02',checkIn:'15:00',version:0},0,'j5'));
  expect(t.stays![0]).toMatchObject({name:'Casa Alfama',address:'',checkIn:'15:00',checkOut:'',expenseId:null});
  expect(()=>store.mutate(actor,id,cmd('stay',{id:'x',name:'Bad',from:'2026-10-05',to:'2026-10-04',version:0},0,'j6'))).toThrow(/Check-out/);
  expect(()=>store.mutate(actor,id,cmd('stay',{id:'y',name:'Bad',from:'2026-10-05',to:'2026-10-06',expenseId:'nope',version:0},0,'j7'))).toThrow(/booking cost/);
 });
 it('keeps http recipe links and flight numbers, and refuses anything else',()=>{
  const id=base();
  const t=store.mutate(actor,id,cmd('event',{id:'d',title:'Cataplana',date:'2026-10-02',kind:'dinner',recipeUrl:'https://www.chefkoch.de/rezepte/123/cataplana.html',participants:[],version:0},0,'k1'));
  expect(t.events[0].recipeUrl).toBe('https://www.chefkoch.de/rezepte/123/cataplana.html');
  expect(()=>store.mutate(actor,id,cmd('event',{id:'x',title:'Bad',date:'2026-10-02',kind:'dinner',recipeUrl:'javascript:alert(1)',participants:[],version:0},0,'k2'))).toThrow();
  const l=store.mutate(actor,id,cmd('leg',{id:'f',transportId:'plane',from:'FRA',to:'LIS',departDate:'2026-10-01',arriveDate:'2026-10-01',flightNo:'lh1172',version:0},0,'k3'));
  expect(l.legs![0].flightNo).toBe('LH1172');
  expect(()=>store.mutate(actor,id,cmd('leg',{id:'g',transportId:'plane',from:'FRA',to:'LIS',departDate:'2026-10-01',arriveDate:'2026-10-01',flightNo:'not a flight',version:0},0,'k4'))).toThrow(/flight number/);
 });
 it('remembers whose cart a ticked item is in, forgets it when unticked, and tells listeners about every change',async()=>{
  store.addUser(actor);const {id}=store.createTrip(actor,'Italy','2026-10-01','2026-10-09');
  const seen:string[]=[];const off=store.onTripChange(t=>seen.push(t));
  store.mutate(actor,id,cmd('family',{id:'W',name:'Wolf',version:0},0,'c1'));
  const item=store.mutate(actor,id,cmd('shopping',{id:'s',text:'Butter',eventId:null,done:true,boughtBy:'W',version:0},0,'c2')).shopping[0];
  expect(item.boughtBy).toBe('W');
  expect(store.mutate(actor,id,cmd('shopping',{...item,done:false},item.version,'c3')).shopping[0].boughtBy).toBeNull();
  expect(()=>store.mutate(actor,id,cmd('shopping',{id:'x',text:'Milk',eventId:null,done:true,boughtBy:'ghost',version:0},0,'c4'))).toThrow(/Unknown family/);
  await new Promise(r=>setImmediate(r));off();
  expect(seen.filter(t=>t===id).length).toBeGreaterThanOrEqual(3);
 });
 it('records which family buys a shopping item, and frees it when the family goes',()=>{
  const id=base();
  store.mutate(actor,id,cmd('family',{id:'M',name:'Rowan',version:0},0,'b0'));
  expect(store.mutate(actor,id,cmd('shopping',{id:'s',text:'Lemons',eventId:null,buyerId:'M',done:false,version:0},0,'b1')).shopping[0].buyerId).toBe('M');
  expect(store.mutate(actor,id,cmd('shopping',{id:'e',text:'Bread',eventId:null,done:false,version:0},0,'b2')).shopping[1].buyerId).toBeNull();
  expect(()=>store.mutate(actor,id,cmd('shopping',{id:'x',text:'Oops',eventId:null,buyerId:'ghost',done:false,version:0},0,'b3'))).toThrow(/Unknown family/);
  const t=store.getTrip(actor,id);const fam=t.families.find(f=>f.id==='M')!;
  expect(store.mutate(actor,id,{mutationId:'b4',entity:'family',action:'delete',expectedVersion:fam.version,value:{id:'M'}}).shopping[0].buyerId).toBeNull();
 });
 it('stores restaurants with an address and keeps shopping items off them',()=>{
  const id=base();
  const t=store.mutate(actor,id,cmd('event',{id:'r',title:'Tasca do Chico',date:'2026-10-02',kind:'restaurant',address:'Rua do Diário de Notícias 39, Lisboa',participants:[{id:'m',weight:1}],version:0},0,'r1'));
  expect(t.events[0]).toMatchObject({kind:'restaurant',address:'Rua do Diário de Notícias 39, Lisboa'});
  expect(()=>store.mutate(actor,id,cmd('shopping',{id:'s',text:'Bread',eventId:'r',done:false,version:0},0,'r2'))).toThrow(/no shopping list/);
 });
 it('keeps who is staying, rejects unknown guests, and protects guests from deletion',()=>{
  const id=base();
  const t=store.mutate(actor,id,cmd('stay',{id:'s',name:'Casa',from:'2026-10-01',to:'2026-10-03',guests:[{id:'m',weight:1}],version:0},0,'g1'));
  expect(t.stays![0].guests).toEqual([{id:'m',weight:1}]);
  expect(()=>store.mutate(actor,id,cmd('stay',{id:'x',name:'Bad',from:'2026-10-01',to:'2026-10-02',guests:[{id:'ghost',weight:1}],version:0},0,'g2'))).toThrow(/Unknown guest/);
  expect(()=>store.mutate(actor,id,{mutationId:'g3',entity:'person',action:'delete',expectedVersion:1,value:{id:'m'}})).toThrow(/stays first/);
  // Stays saved before guests existed still load as an empty list.
  expect(store.mutate(actor,id,cmd('stay',{id:'old',name:'Old',from:'2026-10-04',to:'2026-10-05',version:0},0,'g4')).stays![1].guests).toEqual([]);
 });
 it('stores travel legs with their vehicle and travellers, and protects both from deletion',()=>{
  const id=base();
  const t=store.mutate(actor,id,cmd('leg',{id:'l',transportId:'plane',from:'FRA',to:'LIS',departDate:'2026-10-01',departTime:'07:10',arriveDate:'2026-10-01',arriveTime:'09:05',people:['m'],version:0},0,'j8'));
  expect(t.legs![0]).toMatchObject({from:'FRA',to:'LIS',people:['m']});
  expect(()=>store.mutate(actor,id,cmd('leg',{id:'b',transportId:'plane',from:'A',to:'B',departDate:'2026-10-02',departTime:'10:00',arriveDate:'2026-10-02',arriveTime:'09:00',version:0},0,'j9'))).toThrow(/Arrival/);
  expect(()=>store.mutate(actor,id,{mutationId:'j10',entity:'transport',action:'delete',expectedVersion:1,value:{id:'plane'}})).toThrow(/Travel legs/);
  expect(()=>store.mutate(actor,id,{mutationId:'j11',entity:'person',action:'delete',expectedVersion:1,value:{id:'m'}})).toThrow(/travel/);
 });
 it('keeps an ordered route for packed items and upgrades a single transport to a route',()=>{
  const id=base();
  const a=store.mutate(actor,id,cmd('gear',{id:'cot',text:'Travel cot',route:['plane','car'],version:0},0,'j12'));
  expect(a.gear![0]).toMatchObject({route:['plane','car'],transportId:'plane'});
  const b=store.mutate(actor,id,cmd('gear',{id:'old',text:'Tent',transportId:'car',version:0},0,'j13'));
  expect(b.gear!.find(g=>g.id==='old')).toMatchObject({route:['car'],transportId:'car'});
  const c=store.mutate(actor,id,{mutationId:'j14',entity:'transport',action:'delete',expectedVersion:1,value:{id:'car'}});
  expect(c.gear!.find(g=>g.id==='cot')).toMatchObject({route:['plane'],transportId:'plane'});
 });
 it('gives meals and activities an optional time',()=>{
  const id=base();
  const t=store.mutate(actor,id,cmd('event',{id:'e',title:'Dinner',date:'2026-10-01',kind:'dinner',time:'20:00',participants:[],version:0},0,'j15'));
  expect(t.events[0].time).toBe('20:00');
  expect(()=>store.mutate(actor,id,cmd('event',{id:'f',title:'Bad',date:'2026-10-01',kind:'dinner',time:'25:00',participants:[],version:0},0,'j16'))).toThrow();
 });
});
describe('invitation lifecycle',()=>{
 it('ignores legacy invitations, retains legacy memberships and reads unchanged EUR amounts',()=>{
  store.addUser(actor);
  const old=store.createTrip(actor,'Legacy','2026-09-01','2026-09-05');
  delete old.currency;
  db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(old),old.id);
  db.prepare('INSERT INTO invites VALUES(?,?,?)').run(old.id,'legacy@example.com','organizer');
  const reopened=new Store(db);
  expect(reopened.getTrip(actor,old.id).currency).toBe('EUR');
  expect(reopened.listTrips(actor)[0].currency).toBe('EUR');
  expect(reopened.canLogin('legacy@example.com',actor.email)).toBe(false);
  expect(db.prepare('SELECT * FROM invites').all()).toHaveLength(1);
 });
 it('expires at seven days, blocks stale replies and records access changes',()=>{
  const guest={...actor,id:'guest',email:'guest@example.com',admin:false};
  store.addUser(actor);store.addUser(guest);
  const {id}=store.createTrip(actor,'New','2026-09-01','2026-09-05');
  const start=Date.now();
  const first=store.addMember(actor,id,guest.email,'member');
  expect(store.listTrips(guest)).toEqual([]);
  const expires=Date.parse(store.invitations(guest)[0].expiresAt);
  expect(expires-start).toBeGreaterThanOrEqual(7*86400_000);
  expect(expires-Date.now()).toBeLessThanOrEqual(7*86400_000);
  db.prepare('UPDATE trip_invitations SET expires=?').run(Date.now());
  expect(store.canLogin(guest.email,actor.email)).toBe(false);
  expect(()=>store.respondToInvite(guest,first,'accept')).toThrow();
  const second=store.addMember(actor,id,guest.email,'member');
  store.setRole(actor,id,guest.email,'viewer');
  expect(()=>store.respondToInvite(guest,second,'accept')).toThrow();
  store.respondToInvite(guest,store.invitations(guest)[0].id,'accept');
  expect(()=>store.mutate(guest,id,cmd('shopping',{id:'x',text:'Tea',eventId:null,done:false}))).toThrow(/Access denied/);
  store.removeMember(actor,id,guest.email);
  expect(store.listTrips(guest)).toEqual([]);
  expect(db.prepare('SELECT action FROM access_audit ORDER BY rowid').all().map(row=>row.action)).toEqual(['invite','invite','role','accept','revoke']);
 });
});
