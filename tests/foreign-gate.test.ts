import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {afterAll,beforeAll,beforeEach,describe,expect,it} from 'vitest';
import {createApp} from '../apps/server/src/app.js';
import {readAmount} from '../apps/server/src/mcp.js';
import {Store} from '../apps/server/src/store.js';
import {ApiError} from '../apps/web/src/api.js';
import {classifyFailure} from '../apps/web/src/offline.js';
import {overlay} from '../apps/web/src/overlay.js';
import {entryCurrencies,foreignEntryOpen,type Trip} from '../packages/domain/src/model.js';

/** Turning the trip rate off must stop NEW foreign readings on every way in, and must leave the ones
 *  already recorded readable, editable and exactly as they were. */
let app:Awaited<ReturnType<typeof createApp>>,cookie='',bearer='',tripId='';
const mails:string[]=[];
beforeAll(async()=>{
 app=await createApp({store:new Store(new DatabaseSync(':memory:')),adminEmail:'admin@example.com',secret:'a very long integration test secret',sendMail:async(_to,_s,body)=>{mails.push(body);},dataDir:'/tmp/splitfairy-gate-tests',startWorker:false});
 await app.inject({method:'POST',url:'/api/v1/auth/request',payload:{email:'admin@example.com'}});
 const code=mails.at(-1)!.match(/\b\d{6}\b/)![0];
 cookie=`splitfairy_session=${(await app.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email:'admin@example.com',code,name:'Ana'}})).cookies.find(c=>c.name==='splitfairy_session')!.value}`;
 bearer=`Bearer ${(await app.inject({method:'POST',url:'/api/v1/me/tokens',headers:{cookie},payload:{name:'Agent'}})).json().token}`;
});
afterAll(()=>app.close());

const command=(entity:string,value:Record<string,unknown>,expectedVersion=0,mutationId=randomUUID())=>({mutationId,entity,action:'save',expectedVersion,value});
const post=(body:unknown)=>app.inject({method:'POST',url:`/api/v1/trips/${tripId}/commands`,headers:{cookie},payload:body as object});
const trip=async():Promise<Trip>=>(await app.inject({method:'GET',url:`/api/v1/trips/${tripId}`,headers:{cookie}})).json().trip;
const find=async(id='e1')=>(await trip()).expenses.find(e=>e.id===id)!;
const accept=async(body:unknown)=>{const res=await post(body);expect(res.statusCode,res.body).toBe(200);return res.json().trip as Trip;};
const refuse=async(body:unknown)=>{const res=await post(body);expect(res.statusCode,res.body).toBe(400);expect(res.json().error).toMatch(/not taking USD amounts.*rate/);};
const setRate=async(foreignRate:number|null)=>accept(command('trip',{foreignRate},(await trip()).version));
const sent=(e:object)=>{const {allocations:_a,authorId:_b,...value}=e as Trip['expenses'][number];return value;};
const reading={entryCurrency:'USD',entryTotal:7950,entryRate:.92};
const expense=(over:Record<string,unknown>={},total=7314)=>({id:'e1',title:'Airport hotel',date:'2026-03-03',category:'stay',total,payers:[{familyId:'f1',amount:total}],
 lines:[{id:'l1',label:'Airport hotel',amount:total,splits:[{amount:total,eventId:null,weights:[{id:'p1',weight:1}],fixed:[],personFixed:[]}]}],notes:'',receiptIds:[],status:'posted',version:0,...over});
const agent=async(name:string,args:Record<string,unknown>)=>{
 const res=await app.inject({method:'POST',url:'/mcp',headers:{authorization:bearer,accept:'application/json, text/event-stream'},payload:{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:{trip_id:tripId,...args}}}});
 const {isError,content}=res.json().result;return {isError:!!isError,text:content[0].text as string};
};

beforeEach(async()=>{
 tripId=(await app.inject({method:'POST',url:'/api/v1/trips',headers:{cookie},payload:{name:'Winter road trip',start:'2026-03-02',end:'2026-03-09',currency:'EUR'}})).json().id;
 await accept(command('family',{id:'f1',name:'Avery',version:0}));
 await accept(command('person',{id:'p1',name:'Robin',familyId:'f1',weight:1,email:'',version:0}));
});

describe('new foreign entry while the trip has no rate',()=>{
 it('is refused over REST, and taken again once a rate is set',async()=>{
  await refuse(command('expense',expense(reading)));
  expect((await trip()).expenses).toEqual([]);
  await setRate(.95);
  await accept(command('expense',expense(reading)));
  await setRate(null);
  await refuse(command('expense',expense({...reading,id:'e2'})));
  await accept(command('expense',expense({id:'e3'})));
 });
 it('is refused as the booking cost of a stay',async()=>{
  const stay={id:'s1',name:'Harbour flat',from:'2026-03-02',to:'2026-03-05',expenseId:'e1',version:0,bookingExpense:expense(reading)};
  await refuse(command('stay',stay));
  expect((await trip()).stays??[]).toEqual([]);
  await setRate(.92);
  await accept(command('stay',stay));
 });
 it('is refused when a scanned receipt is confirmed, and leaves the receipt waiting for review',async()=>{
  const receipt={id:'r1',status:'review',items:[],total:null,merchant:'',date:'',error:null,version:1,authorId:'u',currency:'USD'};
  const store=new Store(new DatabaseSync(':memory:')),owner={id:'u',email:'a@example.invalid',name:'A',admin:true};
  store.addUser(owner);
  const own=store.createTrip(owner,'Trip','2026-03-02','2026-03-09','classic',false,'EUR');
  store.mutate(owner,own.id,command('family',{id:'f1',name:'Avery',version:0}) as any);
  store.mutate(owner,own.id,command('person',{id:'p1',name:'Robin',familyId:'f1',weight:1,email:'',version:0}) as any);
  const seeded=store.getTrip(owner,own.id);seeded.receipts.push(receipt as any);
  store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(seeded),own.id);
  expect(()=>store.mutate(owner,own.id,command('expense',expense({...reading,receiptIds:['r1']})) as any)).toThrow(/not taking USD amounts/);
  expect(store.getTrip(owner,own.id).receipts[0]).toMatchObject({status:'review',version:1});
 });
 it('is refused through both MCP write tools',async()=>{
  const added=await agent('add_expense',{title:'Taxi',amount_usd:79.5,paid_by:'Avery'});
  expect(added).toMatchObject({isError:true,text:expect.stringMatching(/not taking USD amounts/)});
  const {id:_id,version:_v,...item}=expense(reading);
  const saved=await agent('save_item',{entity:'expense',item});
  expect(saved).toMatchObject({isError:true,text:expect.stringMatching(/not taking USD amounts/)});
  expect((await trip()).expenses).toEqual([]);
 });
});

describe('a queued offline foreign expense whose rate was turned off meanwhile',()=>{
 it('gets a refusal the queue parks for review, and the same command goes through once a rate is back',async()=>{
  await setRate(.92);
  const queued=command('expense',expense(reading));
  await setRate(null);
  const res=await post(queued);
  // 'rejected' keeps the entry on the device with the reason. A 5xx would retry for ever, unexplained.
  expect(classifyFailure(new ApiError(res.json().error,res.statusCode))).toBe('rejected');
  await refuse(queued);
  await setRate(.8);
  await accept(queued);
  expect(await find()).toMatchObject({...reading,total:7314});
 });
 it('is still acknowledged when it had already been saved and only the answer was lost',async()=>{
  await setRate(.92);
  const queued=command('expense',expense(reading));
  await accept(queued);await setRate(null);
  expect((await accept(queued)).expenses).toHaveLength(1);
 });
});

describe('a foreign expense already recorded when the rate is turned off',()=>{
 beforeEach(async()=>{await setRate(.92);await accept(command('expense',expense(reading)));await setRate(null);});
 it('takes unrelated edits without touching the reading, the total or the shares',async()=>{
  const before=await find();
  await accept(command('expense',{...sent(before),title:'Hotel near the airport',notes:'Late check-in',category:'other',date:'2026-03-04'},before.version));
  const after=await find();
  expect(after).toMatchObject({title:'Hotel near the airport',notes:'Late check-in',...reading,total:7314});
  expect([after.payers,after.lines,after.allocations]).toEqual([before.payers,before.lines,before.allocations]);
  const {isError}=await agent('save_item',{entity:'expense',item:{id:'e1',notes:'From the agent'}});
  expect(isError).toBe(false);
  expect(await find()).toMatchObject({notes:'From the agent',...reading,total:7314});
 });
 it('can be voided and restored',async()=>{
  const before=await find();
  await accept(command('expense',{...sent(before),status:'void'},before.version));
  await accept(command('expense',{...sent(before),status:'posted'},before.version+1));
  expect(await find()).toMatchObject({status:'posted',...reading,total:7314});
 });
 it('refuses another amount or another rate, even one that converts to the same total',async()=>{
  const before=await find();
  await refuse(command('expense',expense({...reading,entryTotal:10000,version:before.version},9200),before.version));
  await refuse(command('expense',expense({...reading,entryTotal:7314,entryRate:1,version:before.version}),before.version));
  // The rate alone, still converting 7950 to 7314: only comparing the rate itself can catch this one.
  await refuse(command('expense',expense({...reading,entryRate:.920001,version:before.version}),before.version));
  expect(await find()).toEqual(before);
 });
 it('can be put into the trip currency, but not back again',async()=>{
  const before=await find();
  await accept(command('expense',expense({version:before.version},7950),before.version));
  const plain=await find();
  expect(plain.entryCurrency).toBeUndefined();expect(plain.total).toBe(7950);
  await refuse(command('expense',expense({...reading,version:plain.version}),plain.version));
 });
});

describe('which currencies an amount may be stated in',()=>{
 it('is the trip currency alone without a rate, plus whatever is already stated',()=>{
  expect(entryCurrencies({currency:'EUR'})).toEqual(['EUR']);
  expect(entryCurrencies({currency:'USD'})).toEqual(['USD']);
  expect(entryCurrencies({})).toEqual(['EUR']);
  expect(entryCurrencies({currency:'EUR'},'USD')).toEqual(['EUR','USD']);
  expect(entryCurrencies({currency:'EUR',foreignRate:.92})).toEqual(['EUR','USD']);
 });
 it('counts a rate cleared offline, which the overlay shows as null, as off',async()=>{
  await setRate(.92);
  const pending=overlay(await trip(),[command('trip',{foreignRate:null}) as any]);
  expect(foreignEntryOpen(pending)).toBe(false);
 });
});

describe('the amount an agent sent',()=>{
 it('is read in the currency it was sent in',()=>{
  expect(readAmount({currency:'EUR'},{amount_eur:12.34})).toEqual({total:1234});
  expect(readAmount({currency:'USD',foreignRate:1.1},{amount_eur:10})).toEqual({total:1100,entry:{entryCurrency:'EUR',entryTotal:1000,entryRate:1.1}});
  expect(()=>readAmount({currency:'EUR',foreignRate:.92},{})).toThrow('Provide the amount in EUR or USD');
  expect(()=>readAmount({currency:'USD',foreignRate:.92},{})).toThrow('Provide the amount in USD or EUR');
  expect(()=>readAmount({currency:'EUR',foreignRate:.92},{amount_eur:1,amount_usd:1})).toThrow(/one currency/);
 });
 it('never takes its label from a position in the list, whatever the trip settles in',()=>{
  // No third currency is supported. One is forced in here because two hide the defect: the positional
  // pick recorded dollars as euros, and took euros for the trip's own money without any rate.
  const pounds={currency:'GBP' as 'EUR',foreignRate:.5};
  expect(readAmount(pounds,{amount_usd:50})).toEqual({total:2500,entry:{entryCurrency:'USD',entryTotal:5000,entryRate:.5}});
  expect(readAmount(pounds,{amount_eur:50})).toEqual({total:2500,entry:{entryCurrency:'EUR',entryTotal:5000,entryRate:.5}});
  expect(()=>readAmount({currency:'GBP' as 'EUR'},{amount_eur:50})).toThrow(/not taking EUR amounts/);
 });
});
