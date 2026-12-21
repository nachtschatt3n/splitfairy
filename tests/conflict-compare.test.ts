import {DatabaseSync} from 'node:sqlite';
import {afterEach,beforeEach,expect,it} from 'vitest';
import {Store,ConflictError} from '../apps/server/src/store.js';
import {describeItem,differences,propose} from '../apps/web/src/compare.js';
import {buildingOn,type Pending} from '../apps/web/src/offline.js';
import type {Command,Trip} from '../packages/domain/src/model.js';

const owner={id:'owner',name:'Owner',email:'owner@example.invalid',admin:true};
let store:Store,id:string,count:number;
const get=()=>store.getTrip(owner,id);
const command=(entity:Command['entity'],value:unknown,expectedVersion=0,action:Command['action']='save'):Command=>({mutationId:`m${++count}`,entity,action,expectedVersion,value});
const send=(...args:Parameters<typeof command>)=>store.mutate(owner,id,command(...args));
/** Reviews a queued change against the server's trip and sends it as the app would. */
const reapply=(queued:Command)=>{
 const proposal=propose(queued,get(),'fresh')!;
 expect(proposal.blocked).toBeUndefined();
 return store.mutate(owner,id,{...queued,mutationId:`m${++count}`,value:proposal.next??queued.value,expectedVersion:proposal.expectedVersion});
};
const changed=(queued:Command,trip=get())=>differences(queued.entity,propose(queued,trip,'fresh')!,trip);
beforeEach(()=>{
 count=0;store=new Store(new DatabaseSync(':memory:'));store.addUser(owner);
 id=store.createTrip(owner,'Lake week','2026-05-01','2026-05-08').id;
 for(const [family,person] of [['cedar','Alex'],['elm','Jordan']]){
  send('family',{id:family,name:cap(family)});
  send('person',{id:person.toLowerCase(),name:person,familyId:family,weight:1});
 }
});
afterEach(()=>store.db.close());
const cap=(text:string)=>text[0].toUpperCase()+text.slice(1);

const full:Record<string,[value:Record<string,any>,edits:Record<string,any>]>={
 family:[{name:'A',solo:false},{name:'B',solo:true}],
 person:[{name:'A',familyId:'cedar',weight:1,email:''},{name:'B',familyId:'elm',weight:.5,email:'a@example.invalid'}],
 event:[{title:'A',date:'2026-05-02',time:'',kind:'lunch',address:'',recipeUrl:'',owner:'',notes:'',participants:[{id:'alex',weight:1}]},
  {title:'B',date:'2026-05-03',time:'10:00',kind:'dinner',address:'Pier',recipeUrl:'https://example.invalid/r',owner:'Alex',notes:'Bring cash',participants:[{id:'alex',weight:.5}]}],
 shopping:[{text:'A',eventId:null,buyerId:null,done:false,boughtBy:null},{text:'B',eventId:'picnic',buyerId:'elm',done:true,boughtBy:'elm'}],
 gear:[{text:'A',familyId:'cedar',route:[],quantity:1,note:'',packed:false,visibility:'everyone'},{text:'B',familyId:'elm',route:['van'],quantity:2,note:'Blue',packed:true,visibility:'family'}],
 transport:[{name:'A',kind:'car',familyId:null,note:''},{name:'B',kind:'bus',familyId:'elm',note:'Roof box'}],
 stay:[{name:'A',address:'',from:'2026-05-01',to:'2026-05-03',checkIn:'',checkOut:'',note:'',url:'',schedule:[],guests:[],expenseId:null},
  {name:'B',address:'Pier',from:'2026-05-02',to:'2026-05-04',checkIn:'15:00',checkOut:'10:00',note:'Key',url:'https://example.invalid/b',schedule:[{id:'s',familyId:'elm',personId:null,arriveDate:'2026-05-02',arriveTime:'',departDate:'',departTime:''}],guests:[{id:'alex',weight:1}],expenseId:'cost'}],
 leg:[{transportId:'van',from:'A',to:'B',departDate:'2026-05-01',departTime:'',arriveDate:'2026-05-02',arriveTime:'',people:[],note:'',flightNo:''},
  {transportId:'boat',from:'C',to:'D',departDate:'2026-05-02',departTime:'08:00',arriveDate:'2026-05-03',arriveTime:'09:00',people:['alex'],note:'Gate',flightNo:'LH1172'}],
 payment:[{from:'cedar',to:'elm',amount:100,date:'2026-05-02'},{from:'elm',to:'cedar',amount:101,date:'2026-05-03'}],
 trip:[{name:'A',start:'2026-05-01',end:'2026-05-08',theme:'classic',foreignRate:null,archived:false,reminders:true},{name:'B',start:'2026-05-02',end:'2026-05-09',theme:'coast',foreignRate:.9,archived:true,reminders:false}],
};
it.each(Object.entries(full))('shows every editable field of a %s in words, so no difference is hidden',(entity,[value,edits])=>{
 const trip:Trip={...get(),events:[{id:'picnic',title:'Picnic',date:'2026-05-02',kind:'lunch',owner:'',notes:'',participants:[],version:1}],
  transport:['van','boat'].map(t=>({id:t,name:t,kind:'car',familyId:null,note:'',version:1})),
  expenses:[{id:'cost',title:'Cabin',date:'2026-05-01',category:'stay',total:900,payers:[{familyId:'cedar',amount:900}],lines:[],notes:'',receiptIds:[],status:'posted',version:1,authorId:'owner',allocations:[{personId:'alex',familyId:'cedar',amount:900}]}]};
 const text=(v:unknown)=>JSON.stringify(describeItem(entity as Command['entity'],v,trip));
 expect(Object.keys(edits).sort()).toEqual(Object.keys(value).sort());
 for(const [key,edit] of Object.entries(edits)){
  expect(text({...value,[key]:edit}),key).not.toBe(text(value));
  expect(text({...value,[key]:edit}),key).not.toMatch(/undefined|null|\[object/);
 }
});

it('reapplies a stale edit against the current version and nothing older',()=>{
 send('shopping',{id:'milk',text:'Milk',eventId:null,done:false});
 const mine=command('shopping',{id:'milk',text:'Oat milk',eventId:null,buyerId:null,done:false,boughtBy:null,version:1},1);
 send('shopping',{id:'milk',text:'Whole milk',eventId:null,done:false},1);
 expect(()=>store.mutate(owner,id,mine)).toThrow(ConflictError);
 expect(changed(mine)).toEqual([{label:'Item',before:'Whole milk',after:'Oat milk'}]);
 const stale=propose(mine,get(),'fresh')!;
 send('shopping',{id:'milk',text:'Goat milk',eventId:null,done:false},2);
 expect(()=>store.mutate(owner,id,{...mine,mutationId:'late',value:stale.next,expectedVersion:stale.expectedVersion})).toThrow(ConflictError);
 expect(reapply(mine).shopping[0]).toMatchObject({text:'Oat milk',version:4});
 expect(changed(mine)).toEqual([]);
});
it('restores an item removed on the server and leaves out links to removed things',()=>{
 send('event',{id:'picnic',title:'Picnic',date:'2026-05-02',kind:'lunch',participants:[]});
 send('shopping',{id:'milk',text:'Milk',eventId:'picnic',done:false});
 const mine=command('shopping',{id:'milk',text:'Oat milk',eventId:'picnic',buyerId:null,done:false,boughtBy:null,version:1},1);
 send('event',{id:'picnic'},1,'delete');
 expect(propose(mine,get(),'fresh')).toMatchObject({trimmed:true,expectedVersion:2,next:{eventId:null}});
 send('shopping',{id:'milk'},2,'delete');
 expect(propose(mine,get(),'fresh')).toMatchObject({current:null,expectedVersion:0});
 expect(reapply(mine).shopping).toMatchObject([{id:'milk',text:'Oat milk',eventId:null,version:1}]);
});
it('blocks a change whose required link is gone and settles a removal only once',()=>{
 send('family',{id:'spare',name:'Spare'});
 const repayment=command('payment',{id:'p',from:'spare',to:'elm',amount:500,date:'2026-05-02'}),removal=command('family',{id:'spare'},1,'delete');
 send('family',{id:'spare',name:'Spruce'},1);
 expect(changed(removal)).toContainEqual({label:'Name',before:'Spruce',after:''});
 expect(reapply(removal).families.map(f=>f.id)).toEqual(['cedar','elm']);
 expect(propose(removal,get(),'fresh')).toMatchObject({current:null,next:null});
 expect(propose(repayment,get(),'fresh')?.blocked).toContain('no longer on this trip');
});
it('compares a trip edit only on the settings it changes',()=>{
 const mine=command('trip',{foreignRate:.9},get().version);
 send('trip',{name:'Lake fortnight',end:'2026-05-14'},get().version);
 expect(()=>store.mutate(owner,id,mine)).toThrow(ConflictError);
 expect(changed(mine)).toEqual([{label:'Exchange rate',before:'Not set',after:'0.9'}]);
 expect(reapply(mine)).toMatchObject({name:'Lake fortnight',end:'2026-05-14',foreignRate:.9});
});

const cost=(total:number,version=0,costId='cost')=>({id:costId,title:'Stay: Cabin',date:'2026-05-01',category:'stay',total,payers:[{familyId:'cedar',amount:total}],status:'posted',version,receiptIds:[],notes:'',
 lines:[{id:'l',label:'Cabin',amount:total,splits:[{amount:total,eventId:null,weights:[{id:'alex',weight:1},{id:'jordan',weight:1}],fixed:[]}]}]});
const cabin=(bookingExpense?:any,extra={})=>({id:'cabin',name:'Cabin',from:'2026-05-01',to:'2026-05-04',expenseId:bookingExpense?.status==='posted'?bookingExpense.id:null,...(bookingExpense?{bookingExpense}:{}),...extra});
it('shows the money a stale booking change would move and applies it to the current cost',()=>{
 send('stay',cabin(cost(30001)));
 const mine=command('stay',cabin(cost(20001,1)),1);
 send('stay',cabin(cost(40000,1)),1);
 expect(changed(mine)).toEqual([
  {label:'Booking cost',before:'€400.00',after:'€200.01'},
  {label:'Booking paid by',before:'Cedar €400.00',after:'Cedar €200.01'},
  {label:'Booking shared by',before:'Alex €200.00\nJordan €200.00',after:'Alex €100.01\nJordan €100.00'},
 ]);
 const saved=reapply(mine);
 expect(saved.expenses).toMatchObject([{id:'cost',total:20001,version:3,allocations:[{personId:'alex',amount:10001},{personId:'jordan',amount:10000}]}]);
 expect(saved.stays).toMatchObject([{expenseId:'cost',version:3}]);
});
it('keeps the server’s booking cost when the stale edit did not touch money',()=>{
 send('stay',cabin());
 const mine=command('stay',cabin(undefined,{note:'Key box'}),1);
 send('stay',cabin(cost(40000)),1);
 expect(changed(mine)).toEqual([{label:'Notes',before:'',after:'Key box'}]);
 const saved=reapply(mine);
 expect(saved.stays?.[0]).toMatchObject({note:'Key box',expenseId:'cost'});
 expect(saved.expenses).toMatchObject([{total:40000,version:1}]);
});
it('never books a stay twice when two people added its cost',()=>{
 send('stay',cabin());
 const mine=command('stay',cabin(cost(20000,0,'mine')),1);
 send('stay',cabin(cost(40000,0,'theirs')),1);
 expect(reapply(mine).expenses).toMatchObject([{id:'theirs',total:20000,version:2}]);
 // The stay is gone, but its cost stays on the trip as an ordinary expense.
 send('stay',{id:'cabin'},3,'delete');
 expect(propose(command('stay',cabin(cost(100,2,'theirs')),3),get(),'fresh')?.blocked).toContain('separate expense');
});
it('voids the current booking cost, and books a new one after the old was voided',()=>{
 send('stay',cabin(cost(30000)));
 const clear=command('stay',cabin({...cost(30000,1),status:'void'}),1),reprice=command('stay',cabin(cost(25000,1)),1);
 send('stay',cabin(cost(40000,1)),1);
 expect(changed(clear)).toContainEqual({label:'Booking cost',before:'€400.00',after:'None'});
 expect(reapply(clear).expenses).toMatchObject([{id:'cost',status:'void',total:40000}]);
 expect(reapply(reprice).expenses).toMatchObject([{id:'cost',status:'void'},{id:'fresh',status:'posted',total:25000}]);
});
it('voids an expense as it now stands and leaves other expense changes to their own review',()=>{
 send('expense',cost(1000));
 const mine=command('expense',{...cost(1000,1),status:'void'},1);
 send('expense',cost(3000,1),1);
 expect(changed(mine)).toEqual([{label:'Status',before:'Posted',after:'Voided'}]);
 expect(reapply(mine).expenses).toMatchObject([{status:'void',total:3000}]);
 expect(propose(command('expense',cost(1,1),1),get(),'fresh')).toBeNull();
});

it('holds back later changes to the same item, including through a stay and its cost',()=>{
 let seq=0;
 const queued=(entity:Command['entity'],value:object,state:Pending['state']='pending'):Pending=>{const c=command(entity,value);return {id:c.mutationId,tripId:'t',command:c,state,seq:++seq};};
 const before=queued('shopping',{id:'milk'}),refused=queued('shopping',{id:'milk'}),other=queued('shopping',{id:'eggs'}),same=queued('shopping',{id:'milk'}),parked=queued('shopping',{id:'milk'},'rejected'),sameId=queued('gear',{id:'milk'});
 expect(buildingOn(refused,[sameId,parked,same,other,refused,before]).map(e=>e.id)).toEqual([same.id]);
 const stay=queued('stay',{id:'cabin'}),priced=queued('stay',{id:'cabin',bookingExpense:{id:'cost'}}),expense=queued('expense',{id:'cost'});
 expect(buildingOn(stay,[expense,priced,stay]).map(e=>e.id)).toEqual([priced.id,expense.id]);
});
