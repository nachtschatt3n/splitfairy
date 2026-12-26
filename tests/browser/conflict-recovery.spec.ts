import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import AxeBuilder from '@axe-core/playwright';
import {expect,test as base,type Page} from '@playwright/test';
import sharp from 'sharp';
import {createApp} from '../../apps/server/src/app.js';
import {Store} from '../../apps/server/src/store.js';
import type {Command,Expense} from '../../packages/domain/src/model.js';

// The app in the browser against the real server code, so refusals, versions and private items are the server's own.
const owner={id:'owner',name:'Owner',email:'owner@example.invalid',admin:true};
const friend={id:'friend',name:'Friend',email:'friend@example.invalid',admin:false};
type Entry={id:string;state:string;seq:number;command:Command};

async function setup(page:Page,dataDir:string){
 const store=new Store(new DatabaseSync(':memory:'));
 for(const user of [owner,friend])store.addUser(user);
 store.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update('synthetic').digest('hex'),owner.id,Date.now()+600_000);
 const app=await createApp({store,dataDir,adminEmail:owner.email,secret:'synthetic test configuration only',startWorker:false,sendMail:async()=>{}});
 const id=store.createTrip(owner,'Lake week','2026-05-01','2026-05-08',undefined,false,'EUR').id;
 store.db.prepare('INSERT INTO memberships(trip_id,email,role) VALUES(?,?,?)').run(id,friend.email,'organizer');
 let count=0;
 /** What someone else did on another device, straight to the server. */
 const other=(entity:Command['entity'],value:unknown,expectedVersion=0,action:Command['action']='save')=>
  store.mutate(friend,id,{mutationId:`other-${++count}`,entity,action,expectedVersion,value});
 for(const [family,person,email] of [['cedar','Alex',owner.email],['elm','Jordan',friend.email]]){
  other('family',{id:family,name:family==='cedar'?'Cedar':'Elm'});
  other('person',{id:person.toLowerCase(),name:person,familyId:family,weight:1,email});
 }
 const state={offline:false,sent:[] as Command[],uploads:[] as string[],loseUpload:false};
 await page.addInitScript(user=>localStorage.setItem('splitfairy-personal-device',user),owner.id);
 await page.route('**/api/v1/**',async route=>{
  if(state.offline)return route.abort('internetdisconnected');
  const request=route.request(),url=new URL(request.url()),body=request.postData();
  if(url.pathname.endsWith('/events'))return route.fulfill({status:204});
  if(url.pathname.endsWith('/commands'))state.sent.push(request.postDataJSON());
  const upload=url.pathname.endsWith('/receipts')&&request.method()==='POST';
  if(upload)state.uploads.push(request.postDataJSON().uploadId);
  const account=request.headers()['x-splitfairy-account'];
  const reply=await app.inject({method:request.method() as 'GET',url:url.pathname+url.search,
   headers:{cookie:'splitfairy_session=synthetic',...(body?{'content-type':'application/json'}:{}),...(account?{'x-splitfairy-account':account}:{})},...(body?{payload:body}:{})});
  // The server has committed the photo; only the answer is lost, and the connection with it.
  if(upload&&state.loseUpload){state.loseUpload=false;state.offline=true;return route.abort('connectionreset');}
  await route.fulfill({status:reply.statusCode,contentType:'application/json',body:reply.payload});
 });
 await page.goto(`/trips/${id}/people`);
 await expect(page.getByText('All synced')).toBeVisible();
 const signal=(name:'online'|'offline')=>page.evaluate(event=>{window.dispatchEvent(new Event(event));},name);
 const offline=async()=>{state.offline=true;await signal('offline');await expect(page.getByText('Offline',{exact:true})).toBeVisible();};
 const online=async()=>{state.offline=false;await signal('online');};
 /** Puts an edit in this device's queue, the way the app's save does. */
 const queue=(entity:Command['entity'],value:unknown,expectedVersion:number,action:Command['action']='save')=>page.evaluate(async({id,command})=>{
  const path='/apps/web/src/offline.ts',client=await import(path);
  const mutationId=crypto.randomUUID();
  await client.queue(id,{mutationId,...command});
  return mutationId;
 },{id,command:{entity,value,expectedVersion,action}});
 const outbox=()=>page.evaluate(async id=>{const path='/apps/web/src/offline.ts',client=await import(path);return client.pendingFor(id);},id) as Promise<Entry[]>;
 const get=()=>store.getTrip(owner,id);
 return {app,store,id,other,state,offline,online,queue,outbox,get,parked:page.locator('.conflict')};
}
type World=Awaited<ReturnType<typeof setup>>;
const test=base.extend<{world:World}>({world:async({page},use)=>{
 const dataDir=mkdtempSync(join(tmpdir(),'sf-conflict-')),world=await setup(page,dataDir);
 await use(world);
 await page.unrouteAll({behavior:'ignoreErrors'});
 await world.app.close();world.store.db.close();rmSync(dataDir,{recursive:true});
}});
const answer=(page:Page,accept:boolean)=>{const asked:string[]=[];page.once('dialog',d=>{asked.push(d.message());void(accept?d.accept():d.dismiss());});return asked;};
const milk=(text:string,extra={})=>({id:'milk',text,eventId:null,buyerId:null,done:false,boughtBy:null,version:1,...extra});

test('a stale edit is compared in words and reapplied once, on purpose',async({page,world})=>{
 const {other,state,parked,get,outbox}=world;
 other('shopping',milk('Milk'));
 await world.offline();
 const queued=await world.queue('shopping',milk('Oat milk',{buyerId:'cedar'}),1);
 other('shopping',milk('Whole milk'),1);
 await world.online();
 await expect(parked).toContainText('Your shopping change clashed with a newer edit');
 await expect(parked.getByRole('button',{name:'Retry unchanged'})).toHaveCount(0);
 await parked.getByText('Compare with the server').click();
 const rows=parked.locator('dl > div');
 await expect(rows).toHaveText([/Item.*On server · Whole milk.*Yours · Oat milk/s,/Who buys it.*On server · Anyone.*Yours · Cedar/s]);
 await expect(parked).not.toContainText('buyerId');
 for(const colorScheme of ['light','dark'] as const){
  await page.emulateMedia({colorScheme});
  expect((await new AxeBuilder({page}).include('.conflict').withRules(['color-contrast']).analyze()).violations).toEqual([]);
 }
 const save=parked.getByRole('button',{name:'Save my version'});
 const asked=answer(page,false);
 await save.click();
 await expect.poll(()=>asked.length).toBe(1);
 expect(asked[0]).toContain('including other members’ edits');
 expect(await outbox()).toMatchObject([{id:queued,state:'conflict'}]);
 expect(state.sent).toHaveLength(1);

 // Someone is faster again: the reviewed version is refused, kept, and compared with the newest one.
 other('shopping',milk('Goat milk'),2);
 answer(page,true);
 await save.click();
 await expect.poll(()=>state.sent.length).toBe(2);
 await expect(parked).toHaveCount(1);
 await parked.getByText('Compare with the server').click();
 await expect(rows.first()).toContainText('On server · Goat milk');
 expect(get().shopping[0]).toMatchObject({text:'Goat milk',version:3});

 answer(page,true);
 await save.click();
 await expect(parked).toHaveCount(0);
 await expect(page.getByText('All synced')).toBeVisible();
 expect(get().shopping).toMatchObject([{id:'milk',text:'Oat milk',buyerId:'cedar',version:4}]);
 expect(state.sent.map(c=>c.expectedVersion)).toEqual([1,2,3]);
 expect(new Set(state.sent.map(c=>c.mutationId)).size).toBe(3);
 expect(state.sent[0].mutationId).toBe(queued);
 expect(await outbox()).toEqual([]);
});

test('a second offline edit never slips over somebody else’s change after the first was refused',async({page,world})=>{
 const {other,state,parked,get}=world;
 other('shopping',milk('Milk'));
 await world.offline();
 const first=await world.queue('shopping',milk('Oat milk'),1);
 // This expects version 2, which is exactly what the other person's edit produces.
 await world.queue('shopping',milk('Oat milk, 2 l',{version:2}),2);
 await world.queue('shopping',{...milk('Eggs'),id:'eggs',version:0},0);
 other('shopping',milk('Whole milk'),1);
 await world.online();
 await expect(parked).toHaveCount(2);
 await expect(parked.nth(1)).toContainText('builds on an earlier change');
 expect(get().shopping.map(s=>s.text)).toEqual(['Whole milk','Eggs']);
 expect(state.sent.map(c=>c.mutationId)).toEqual([first,expect.any(String)]);
 await expect(page.getByRole('button',{name:'Retry unchanged'})).toHaveCount(0);
 await parked.nth(1).getByText('Compare with the server').click();
 answer(page,true);
 await parked.nth(1).getByRole('button',{name:'Save my version'}).click();
 await expect(parked).toHaveCount(1);
 await expect.poll(()=>get().shopping[0].text).toBe('Oat milk, 2 l');
});

test('an item removed on the server can be added again, and a stale removal is confirmed first',async({page,world})=>{
 const {other,parked,get}=world;
 other('shopping',milk('Milk'));other('transport',{id:'van',name:'Van',kind:'car'});
 await world.offline();
 await world.queue('shopping',milk('Oat milk'),1);
 await world.queue('transport',{id:'van'},1,'delete');
 other('shopping',{id:'milk'},1,'delete');
 other('transport',{id:'van',name:'Blue van',kind:'car',note:'Roof box'},1);
 await world.online();
 await expect(parked).toHaveCount(2);
 await parked.nth(0).getByText('Compare with the server').click();
 await expect(parked.nth(0)).toContainText('This shopping item is not on the server');
 answer(page,true);
 await parked.nth(0).getByRole('button',{name:'Add it again'}).click();
 await expect(parked).toHaveCount(1);
 expect(get().shopping).toMatchObject([{id:expect.stringMatching(/^milk~/),text:'Oat milk',version:1}]);
 await parked.getByText('Compare with the server').click();
 await expect(parked).toContainText('On server · Roof box');
 expect(get().transport).toHaveLength(1);
 const asked=answer(page,true);
 await parked.getByRole('button',{name:'Remove it anyway'}).click();
 await expect(parked).toHaveCount(0);
 expect(asked[0]).toContain('Remove this car or flight for everyone');
 expect(get().transport).toEqual([]);
});

const paid=(amount:number,extra={})=>({id:'back',from:'cedar',to:'elm',amount,date:'2026-05-02',version:1,...extra});
const restorable=[
 {entity:'shopping' as const,value:(n:number)=>({...milk(`Milk ${n}`),id:'back'}),rows:(w:World)=>w.get().shopping,shows:(n:number)=>({text:`Milk ${n}`}),onScreen:(n:number)=>`Milk ${n}`},
 {entity:'payment' as const,value:(n:number)=>paid(n*100),rows:(w:World)=>w.get().payments,shows:(n:number)=>({amount:n*100}),onScreen:(n:number)=>`€${n}.00`},
];
for(const {entity,value,rows,shows,onScreen} of restorable)for(const action of ['save','delete'] as const)
 test(`no second stale ${action==='save'?'edit':'removal'} touches a ${entity==='payment'?'repayment':'shopping item'} that was added again`,async({page,world})=>{
  const {other,parked,state,outbox}=world,stale=(n:number)=>action==='save'?value(n):{id:'back'};
  other(entity,value(1));
  await world.offline();
  await world.queue(entity,value(2),1);
  // Waiting on this device already when the item is added again.
  const waiting=await world.queue(entity,stale(3),1,action);
  other(entity,{id:'back'},1,'delete');
  await world.online();
  await expect(parked).toHaveCount(2);
  await parked.nth(0).getByText('Compare with the server').click();
  await expect(parked.nth(0)).toContainText('Adding it creates a new entry');
  answer(page,true);
  await parked.nth(0).getByRole('button',{name:'Add it again'}).click();
  await expect(parked).toHaveCount(1);
  const [restored]=rows(world);
  expect(restored).toMatchObject({...shows(2),version:1});
  expect(restored.id).not.toBe('back');
  expect(await outbox()).toMatchObject([{id:waiting,state:'conflict'}]);

  // From another device, and made on this one from a screen that still showed the old item: both expect version 1.
  expect(()=>other(entity,stale(4),1,action)).toThrow('This item changed on another device');
  await world.queue(entity,stale(5),1,action);
  await world.online();
  await expect(parked).toHaveCount(2);
  expect(state.sent.at(-1)).toMatchObject({action,expectedVersion:1,value:{id:'back'}});
  expect(rows(world)).toEqual([restored]);

  // On purpose it still works, on the one restored item.
  await parked.nth(1).getByText('Compare with the server').click();
  await expect(parked.nth(1)).toContainText('removed and added again meanwhile');
  await expect(parked.nth(1)).toContainText(`On server · ${onScreen(2)}`);
  answer(page,true);
  await parked.nth(1).getByRole('button',{name:action==='save'?'Save my version':'Remove it anyway'}).click();
  await expect(parked).toHaveCount(1);
  if(action==='save')expect(rows(world)).toMatchObject([{id:restored.id,...shows(5),version:2}]);
  else expect(rows(world)).toEqual([]);
 });

test('a refused new repayment cannot be recorded a second time once its later edit was added',async({page,world})=>{
 const {other,parked,get}=world;
 other('family',{id:'spare',name:'Spare'});
 await world.offline();
 await world.queue('payment',paid(500,{from:'spare',version:0}),0);
 await world.queue('payment',paid(700),1);
 other('family',{id:'spare'},1,'delete');
 await world.online();
 await expect(parked).toHaveCount(2);
 await expect(parked.nth(0)).toContainText('was not accepted');
 // Now the first one could be sent as it is.
 other('family',{id:'spare',name:'Spare'});
 await parked.nth(1).getByText('Compare with the server').click();
 answer(page,true);
 await parked.nth(1).getByRole('button',{name:'Add it again'}).click();
 await expect(parked).toHaveCount(1);
 await expect(parked.getByRole('button',{name:'Retry unchanged'})).toHaveCount(0);
 await parked.getByText('Compare with the server').click();
 await expect(parked.locator('dl')).toContainText('On server · €7.00');
 expect(get().payments).toMatchObject([{amount:700}]);
});

test('queued changes that refer to an item follow it when it is added again',async({page,world})=>{
 const {other,parked,get}=world,card=(text:string)=>parked.filter({hasText:text});
 const outing=(extra={})=>({id:'trip',title:'Outing',date:'2026-05-02',kind:'activity',participants:[{id:'alex',weight:1},{id:'jordan',weight:1}],...extra});
 other('transport',{id:'van',name:'Van',kind:'car'});other('event',outing());
 await world.offline();
 await world.queue('transport',{id:'van',name:'Blue van',kind:'car',familyId:null,note:'',version:1},1);
 await world.queue('leg',{id:'drive',transportId:'van',from:'Home',to:'Lake',departDate:'2026-05-01',departTime:'',arriveDate:'2026-05-01',arriveTime:'',people:[],note:'',flightNo:'',version:0},0);
 await world.queue('event',outing({title:'Long outing',participants:[{id:'alex',weight:1}]}),1);
 await world.queue('shopping',{...milk('Milk',{version:0}),eventId:'trip'},0);
 await world.queue('expense',{...ride({version:0}),entryCurrency:undefined,entryTotal:undefined,entryRate:undefined},0);
 other('transport',{id:'van'},1,'delete');other('event',{id:'trip'},1,'delete');
 await world.online();
 await expect(parked).toHaveCount(5);
 for(const what of ['Your transport change','Your event change']){
  await card(what).getByText('Compare with the server').click();
  answer(page,true);
  await card(what).getByRole('button',{name:'Add it again'}).click();
  await expect(card(what)).toHaveCount(0);
 }
 for(const what of ['Your leg change','Your shopping change']){
  await card(what).getByRole('button',{name:'Retry unchanged'}).click();
  await expect(card(what)).toHaveCount(0);
 }
 const trip=get(),van=trip.transport![0].id,plan=trip.events[0].id;
 expect([van,plan]).toEqual([expect.stringMatching(/^van~/),expect.stringMatching(/^trip~/)]);
 expect(trip.legs).toMatchObject([{transportId:van}]);
 expect(trip.shopping).toMatchObject([{eventId:plan}]);
 // The restored plan has one participant fewer, so the shares are shown before anything is sent.
 expect(trip.expenses).toEqual([]);
 await parked.getByText('Compare and resubmit expense').click();
 await expect(parked).toContainText('Alex share · €0.00 → €92.00');
 answer(page,true);
 await parked.getByRole('button',{name:'Submit reviewed expense'}).click();
 await expect(parked).toHaveCount(0);
 expect(get().expenses).toMatchObject([{total:9200,allocations:[{personId:'alex',amount:9200}]}]);
});

const nav=(page:Page,name:string)=>page.locator('.sidebar .nav').getByRole('button',{name}).click();
const shop=async(page:Page)=>{await nav(page,'Lists');await page.getByRole('group',{name:'Lists'}).getByRole('button',{name:'Shopping'}).click();};
const rename=async(page:Page,text:string)=>{await page.getByRole('dialog').getByLabel('Item',{exact:true}).fill(text);await page.getByRole('dialog').getByRole('button',{name:'Save changes'}).click();};
/** An edit saved offline, and the form opened again on top of it. */
async function openOnOptimistic(page:Page,world:World){
 world.other('shopping',milk('Milk'));
 await world.online();await shop(page);
 await expect(page.locator('.shop-row')).toContainText('Milk');
 await world.offline();
 await page.getByRole('button',{name:'Edit Milk'}).click();
 await rename(page,'Oat milk');
 await page.getByRole('button',{name:'Edit Oat milk'}).click();
}
for(const discarded of [false,true])test(`a form still open on a refused edit cannot overwrite the other person’s change${discarded?', even after the refused edit was discarded':''}`,async({page,world})=>{
 const {other,state,parked,get,outbox}=world;
 await openOnOptimistic(page,world);
 other('shopping',milk('Whole milk'),1);
 await world.online();
 await expect(page.locator('.shop-row')).toContainText('Whole milk');
 const [refused]=await outbox();
 expect(refused.state).toBe('conflict');
 if(discarded)await page.evaluate(async id=>{const path='/apps/web/src/offline.ts',client=await import(path);await client.discardRefused(id);},refused.id);
 if(discarded){
  // Later syncs replace the saved trip, but must not forget what was refused.
  other('shopping',{...milk('Eggs'),id:'eggs'});await world.online();
  await expect(page.locator('.shop-row',{hasText:'Eggs'})).toBeVisible();
 }
 await rename(page,'Oat milk, 2 l');
 await expect(page.getByText('Kept on this device, not sent')).toBeVisible();
 // It expects version 2, which is the other person's edit.
 expect((await outbox()).at(-1)).toMatchObject({state:'conflict',command:{expectedVersion:2,value:{text:'Oat milk, 2 l'}}});
 expect(state.sent).toHaveLength(1);
 expect(get().shopping[0]).toMatchObject({text:'Whole milk',version:2});
 // An edit made from what the server has now is an ordinary one.
 await page.getByRole('button',{name:'Edit Whole milk'}).click();
 await rename(page,'Whole milk, 1 l');
 await expect.poll(()=>get().shopping[0]).toMatchObject({text:'Whole milk, 1 l',version:3});
 await nav(page,'People');
 await expect(parked).toHaveCount(discarded?1:2);
 await parked.last().getByText('Compare with the server').click();
 await expect(parked.last().locator('dl')).toContainText('On server · Whole milk, 1 l');
 await expect(parked.last().locator('dl')).toContainText('Yours · Oat milk, 2 l');
});
test('a form open on an edit that was accepted saves as usual',async({page,world})=>{
 await openOnOptimistic(page,world);
 await world.online();
 await expect.poll(()=>world.outbox()).toEqual([]);
 await rename(page,'Oat milk, 2 l');
 await expect.poll(()=>world.get().shopping[0]).toMatchObject({text:'Oat milk, 2 l',version:3});
 expect(await world.outbox()).toEqual([]);
});
test('a form is saved against the item it opened, not a newer one that arrived behind it',async({page,world})=>{
 const {other,get,outbox}=world,tent=(text:string)=>({id:'tent',text,familyId:'cedar',route:[],transportId:null,quantity:1,note:'',packed:false,visibility:'everyone'});
 other('shopping',milk('Milk'));other('gear',tent('Tent'));other('expense',{...ride({version:0}),entryCurrency:undefined,entryTotal:undefined,entryRate:undefined,lines:[{id:'l',label:'Taxi',amount:9200,splits:[{amount:9200,eventId:null,weights:[{id:'alex',weight:1}],fixed:[],personFixed:[]}]}]});
 await world.online();await shop(page);
 await page.getByRole('button',{name:'Edit Milk'}).click();
 other('shopping',milk('Whole milk'),1);
 await world.online();
 await expect(page.locator('.shop-row')).toContainText('Whole milk');
 await rename(page,'Oat milk');
 await expect.poll(async()=>(await outbox()).map(e=>e.state)).toEqual(['conflict']);

 await page.getByRole('group',{name:'Lists'}).getByRole('button',{name:'Packing'}).click();
 await page.getByRole('button',{name:'Rename Tent'}).click();
 other('gear',tent('Big tent'),1);
 await world.online();
 await expect(page.getByLabel('Rename Big tent')).toBeVisible();
 await page.getByLabel('Rename Big tent').fill('Old tent');
 await page.keyboard.press('Enter');
 await expect.poll(async()=>(await outbox()).length).toBe(2);
 await expect.poll(async()=>(await outbox()).every(e=>e.state==='conflict')).toBe(true);
 await page.getByRole('button',{name:'Rename Big tent'}).click();
 await page.getByRole('button',{name:'More',exact:true}).click();
 other('gear',tent('Round tent'),2);
 await world.online();
 await expect(page.locator('.pack-row')).toContainText('Round tent');
 await rename(page,'Square tent');
 await expect.poll(async()=>(await outbox()).length).toBe(3);
 await expect.poll(async()=>(await outbox()).every(e=>e.state==='conflict')).toBe(true);
 // Renaming the newest one is an ordinary edit.
 await page.getByRole('button',{name:'Rename Round tent'}).click();
 await page.getByLabel('Rename Round tent').fill('Red tent');
 await page.keyboard.press('Enter');
 await expect.poll(()=>get().gear![0]).toMatchObject({text:'Red tent',version:4});

 await nav(page,'Expenses');
 await page.getByText('Taxi').first().click();
 await page.getByRole('dialog').getByRole('button',{name:/^Edit/}).click();
 const [taxi]=get().expenses,{allocations:_a,authorId:_b,...sent}=taxi;
 other('expense',{...sent,title:'Night taxi'},1);
 await world.online();
 await expect(page.locator('.content')).toContainText('Night taxi');
 await page.getByRole('dialog').getByRole('button',{name:'Save changes'}).click();
 await expect.poll(async()=>(await outbox()).length).toBe(4);
 await expect.poll(async()=>(await outbox()).every(e=>e.state==='conflict')).toBe(true);
 expect([get().shopping[0].text,get().gear![0].text,get().expenses[0].title]).toEqual(['Whole milk','Red tent','Night taxi']);
});
/** Draws the changes queued just now, still without a connection. */
const redraw=(page:Page)=>page.evaluate(()=>{window.dispatchEvent(new Event('online'));});
test('trip settings still open on a refused edit wait for review',async({page,world})=>{
 const {other,get,outbox,state}=world;
 await world.offline();
 await world.queue('trip',{name:'Lake month'},get().version);
 other('trip',{name:'Lake fortnight'},get().version);
 await redraw(page);
 await expect(page.locator('.sidebar')).toContainText('Lake month');
 await page.getByRole('button',{name:'Edit trip'}).click();
 await expect(page.getByRole('dialog').getByLabel('Trip name')).toHaveValue('Lake month');
 await world.online();
 await expect(page.locator('.sidebar')).toContainText('Lake fortnight');
 await page.getByRole('dialog').getByRole('button',{name:'Save trip'}).click();
 await expect.poll(async()=>(await outbox()).map(e=>e.state)).toEqual(['conflict','conflict']);
 expect(get().name).toBe('Lake fortnight');
 expect(state.sent).toHaveLength(1);
});
/** The trip settings, opened before the other organizer saves theirs. */
async function openSettings(page:Page,world:World,theirs:Record<string,unknown>,before?:Record<string,unknown>){
 if(before){world.other('trip',before,world.get().version);await world.online();await expect.poll(()=>savedVersion(page,world)).toBe(world.get().version);}
 await page.getByRole('button',{name:'Edit trip'}).click();
 const dialog=page.getByRole('dialog');
 await expect(dialog.getByLabel('Trip name')).toHaveValue(world.get().name);
 const arrive=async()=>{world.other('trip',theirs,world.get().version);await world.online();await expect.poll(()=>savedVersion(page,world)).toBe(world.get().version);await page.waitForTimeout(100);};
 return {dialog,arrive,save:()=>dialog.getByRole('button',{name:'Save trip'}).click(),
  rate:dialog.getByLabel('One USD is worth, in EUR'),look:(name:string)=>dialog.locator('.theme-option',{hasText:name}).click()};
}
const savedVersion=(page:Page,world:World)=>page.evaluate(async id=>{const path='/apps/web/src/offline.ts',client=await import(path);return (await client.cachedTrip(id))?.trip.version;},world.id);
const settled=async(page:Page,world:World)=>{await expect.poll(()=>world.outbox()).toEqual([]);await expect(page.getByText('All synced')).toBeVisible();};

test('saving trip settings keeps what another organizer changed meanwhile',async({page,world})=>{
 const {get,state}=world,{dialog,arrive,save}=await openSettings(page,world,{name:'Lake fortnight',end:'2026-05-14',theme:'alpine',foreignRate:.5},{foreignRate:.9});
 await dialog.getByLabel('First day').fill('2026-04-30');
 await arrive();
 await save();
 await expect.poll(()=>get().start).toBe('2026-04-30');
 await settled(page,world);
 expect(get()).toMatchObject({name:'Lake fortnight',start:'2026-04-30',end:'2026-05-14',theme:'alpine',foreignRate:.5});
 expect(state.sent.map(c=>c.value)).toEqual([{start:'2026-04-30'}]);
});
test('a changed look is saved without the rest of the form',async({page,world})=>{
 const {get,state}=world,{arrive,look,save}=await openSettings(page,world,{name:'Lake fortnight'});
 await look('Alpine');
 await arrive();
 await save();
 await expect.poll(()=>get().theme).toBe('alpine');
 await settled(page,world);
 expect(get().name).toBe('Lake fortnight');
 expect(state.sent.map(c=>c.value)).toEqual([{theme:'alpine'}]);
});
for(const [what,theirs,edit,row] of [
 ['name',{name:'Lake fortnight'},(f:any)=>f.dialog.getByLabel('Trip name').fill('Lake month'),/^Name.*On server · Lake fortnight.*Yours · Lake month/s],
 ['last day',{end:'2026-05-14'},(f:any)=>f.dialog.getByLabel('Last day').fill('2026-05-31'),/^Last day.*On server · .*14.*Yours · .*31/s],
 ['look',{theme:'coast'},(f:any)=>f.look('Alpine'),/^Look.*On server · Coast.*Yours · Alpine/s],
] as const)test(`the same trip setting changed twice is compared, not overwritten: ${what}`,async({page,world})=>{
 const {get,outbox,parked}=world,form=await openSettings(page,world,theirs);
 await edit(form);
 await form.arrive();
 await form.save();
 await expect.poll(async()=>(await outbox()).map(e=>e.state)).toEqual(['conflict']);
 expect(get()).toMatchObject(theirs);
 await parked.getByText('Compare with the server').click();
 await expect(parked.locator('dl > div')).toHaveText([row]);
 answer(page,true);
 await parked.getByRole('button',{name:'Save my version'}).click();
 await expect(parked).toHaveCount(0);
 expect(get()).not.toMatchObject(theirs);
});
test('trip settings saved without a change send nothing',async({page,world})=>{
 const {get,state}=world,{dialog,arrive,save}=await openSettings(page,world,{name:'Lake fortnight'});
 await arrive();
 const version=get().version;
 await save();
 await expect(dialog).toBeHidden();
 await settled(page,world);
 expect(state.sent).toEqual([]);
 expect(get()).toMatchObject({name:'Lake fortnight',version});
});
/** What the forms do offline: one save after the other, each on the screen the last one left. */
async function offlineEdits(page:Page,world:World){
 await world.offline();
 const settings=async(change:(dialog:ReturnType<Page['getByRole']>)=>Promise<void>)=>{
  await page.getByRole('button',{name:'Edit trip'}).click();
  const dialog=page.getByRole('dialog');await change(dialog);await dialog.getByRole('button',{name:'Save trip'}).click();await expect(dialog).toHaveCount(0);
 };
 const rename=(name:string)=>settings(dialog=>dialog.getByLabel('Trip name').fill(name));
 const family=async(name:string)=>{await page.getByRole('button',{name:'Add family',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByLabel('Family name').fill(name);await dialog.getByRole('button',{name:'Add family'}).click();await expect(dialog).toHaveCount(0);};
 return {settings,rename,family};
}
test('WEB-X-06 settings changed offline after other changes of one’s own are all saved',async({page,world})=>{
 const {get,state,parked}=world,{settings,rename,family}=await offlineEdits(page,world);
 await family('Birch');
 await rename('Lake fortnight');
 await settings(dialog=>dialog.getByLabel('First day').fill('2026-04-30'));
 await rename('Lake month');
 // Uploads raise the version of the trip as well.
 await page.evaluate(async({id,image})=>{const path='/apps/web/src/offline.ts',client=await import(path);await client.queuePhoto(id,new File([Uint8Array.from(atob(image),c=>c.charCodeAt(0))],'r.png',{type:'image/png'}));},{id:world.id,image:(await sharp({create:{width:40,height:40,channels:3,background:'white'}}).png().toBuffer()).toString('base64')});
 await world.online();
 await settled(page,world);
 await expect(parked).toHaveCount(0);
 expect(get()).toMatchObject({name:'Lake month',start:'2026-04-30',end:'2026-05-08'});
 expect(get().families.map(f=>f.name)).toEqual(['Cedar','Elm','Birch']);expect(get().receipts).toHaveLength(1);
 expect(state.sent.map(c=>c.value)).toEqual([expect.objectContaining({name:'Birch'}),{name:'Lake fortnight'},{start:'2026-04-30'},{name:'Lake month'}]);
});
test('WEB-X-06 a setting somebody else changed in between is compared and never overwritten',async({page,world})=>{
 const {get,other,parked,outbox}=world,{settings,rename,family}=await offlineEdits(page,world);
 await family('Birch');
 await rename('Lake fortnight');
 await settings(dialog=>dialog.getByLabel('Last day').fill('2026-05-12'));
 other('trip',{name:'Their name'},get().version);
 await world.online();
 await expect(parked).toHaveCount(2);
 await expect(parked.first()).toContainText('clashed with a newer edit');
 expect(get()).toMatchObject({name:'Their name',end:'2026-05-08'});expect(get().families.map(f=>f.name)).toContain('Birch');
 expect((await outbox()).map(e=>e.state)).toEqual(['conflict','conflict']);
});
for(const moment of ['before','after'] as const)test(`WEB-X-06 a change made right ${moment} this device reads the settings is not lost`,async({page,world})=>{
 const {get,other,parked}=world,{rename,family}=await offlineEdits(page,world);
 await family('Birch');
 await rename('Lake fortnight');
 let reads=0;
 await page.route(`**/api/v1/trips/${world.id}`,async route=>{
  if(reads++)return route.fallback();
  if(moment==='before'){other('trip',{name:'Their name'},get().version);return route.fallback();}
  const role='organizer',trip=get();other('trip',{name:'Their name'},trip.version);
  return route.fulfill({json:{trip,role,members:[]}});
 });
 await world.online();
 await expect(parked).toHaveCount(1);
 expect(get().name).toBe('Their name');
});
test('WEB-X-06 a new name whose answer was lost is saved once, and a later name of somebody else stays',async({page,world})=>{
 const {get,other,state,parked}=world,{rename}=await offlineEdits(page,world);
 await rename('Lake fortnight');
 let lose=true;
 await page.route(`**/api/v1/trips/${world.id}/commands`,async route=>{
  if(!lose)return route.fallback();
  lose=false;world.store.mutate(owner,world.id,route.request().postDataJSON());other('trip',{name:'Their name'},get().version);
  await route.abort('connectionreset');
 });
 await world.online();
 // The first attempt was saved without an answer, so the same change goes out once more.
 await expect.poll(()=>lose).toBe(false);await world.online();
 await expect.poll(()=>state.sent.length).toBe(1);
 await settled(page,world);await expect(parked).toHaveCount(0);
 expect(get().name).toBe('Their name');expect(state.sent).toHaveLength(1);
});
test('dates that no longer fit the other person’s are not sent',async({page,world})=>{
 const {state}=world,{dialog,arrive,save}=await openSettings(page,world,{start:'2026-05-06'});
 await dialog.getByLabel('Last day').fill('2026-05-04');
 await arrive();
 await save();
 await expect(dialog.getByRole('alert')).toContainText('The first day is now');
 expect(state.sent).toEqual([]);
});
test('an exchange rate nobody typed is never written',async({page,world})=>{
 const {get,state}=world,{dialog,arrive,rate}=await openSettings(page,world,{foreignRate:.5},{foreignRate:.9});
 await expect(rate).toHaveValue('0.9');
 await arrive();
 await expect(rate).toHaveValue('0.5');
 await rate.press('Enter');
 await dialog.getByRole('button',{name:'Save rate'}).click();
 // Typed over and put back is no change either.
 await rate.fill('0.8');await rate.fill('0.50');
 await dialog.getByRole('button',{name:'Save rate'}).click();
 await page.waitForTimeout(300);
 expect(state.sent).toEqual([]);
 expect(get().foreignRate).toBe(.5);
});
test('an exchange rate two people changed is compared, and each later one is an ordinary edit',async({page,world})=>{
 const {get,outbox,parked}=world,{dialog,arrive,rate}=await openSettings(page,world,{foreignRate:.5},{foreignRate:.9});
 await rate.fill('0.8');
 await arrive();
 // Their edit does not touch what is being typed.
 await expect(rate).toHaveValue('0.8');
 await rate.press('End');await rate.pressSequentially('5');
 await rate.press('Enter');
 await expect.poll(async()=>(await outbox()).map(e=>e.state)).toEqual(['conflict']);
 expect(get().foreignRate).toBe(.5);
 await expect(rate).toHaveValue('0.5');
 for(const next of [.7,.6]){
  await rate.fill(String(next));await rate.press('Enter');
  await expect.poll(()=>get().foreignRate).toBe(next);
  await expect.poll(async()=>(await outbox()).length).toBe(1);
  await expect.poll(()=>savedVersion(page,world)).toBe(get().version);
 }
 await dialog.getByRole('button',{name:'Close'}).click();
 await parked.getByText('Compare with the server').click();
 await expect(parked.locator('dl > div')).toHaveText([/Exchange rate.*On server · 0\.6.*Yours · 0\.85/s]);
});
test('changing the rate keeps the other organizer’s name, and the name keeps their rate',async({page,world})=>{
 const {get}=world,{dialog,arrive,rate,save}=await openSettings(page,world,{name:'Lake fortnight'});
 await rate.fill('0.8');
 await arrive();
 await rate.press('Enter');
 await expect.poll(()=>get().foreignRate).toBe(.8);
 await settled(page,world);
 world.other('trip',{foreignRate:.7},get().version);await world.online();
 await expect(rate).toHaveValue('0.7');
 await dialog.getByLabel('Last day').fill('2026-05-20');
 await save();
 await expect.poll(()=>get().end).toBe('2026-05-20');
 await settled(page,world);
 expect(get()).toMatchObject({name:'Lake fortnight',foreignRate:.7});
});
test('on a shared device the same setting changed twice is refused in the form',async({page,world})=>{
 const {get,state}=world,form=await openSettings(page,world,{name:'Lake fortnight'});
 await form.dialog.getByLabel('Trip name').fill('Lake month');
 await page.evaluate(()=>localStorage.removeItem('splitfairy-personal-device'));
 world.other('trip',{name:'Lake fortnight'},get().version);await world.online();
 await expect(page.locator('.sidebar')).toContainText('Lake fortnight');
 await form.save();
 await expect(page.getByText('This item changed on another device')).toBeVisible();
 await expect(form.dialog.getByLabel('Trip name')).toHaveValue('Lake month');
 expect(get().name).toBe('Lake fortnight');
 expect(state.sent).toHaveLength(1);
});

/** Sam travels alone, so Sam's wallet carries the same name. */
async function editSam(page:Page,world:World){
 world.other('family',{id:'sam',name:'Sam',solo:true});world.other('person',{id:'samp',name:'Sam',familyId:'sam',weight:1});
 await world.online();
 await page.getByRole('button',{name:'Edit Sam'}).click();
 const dialog=page.getByRole('dialog');
 await expect(dialog.getByLabel('Name',{exact:true})).toHaveValue('Sam');
 world.other('family',{id:'sam',name:'Samuel',solo:true},1);await world.online();
 await expect.poll(()=>savedVersion(page,world)).toBe(world.get().version);await page.waitForTimeout(100);
 return {dialog,save:()=>dialog.getByRole('button',{name:'Save changes'}).click(),sam:()=>[world.get().families.find(f=>f.id==='sam'),world.get().people.find(p=>p.id==='samp')]};
}
test('saving someone’s email does not undo a new name of their wallet',async({page,world})=>{
 const {dialog,save,sam}=await editSam(page,world);
 await dialog.getByLabel('Email (optional)').fill('sam@example.invalid');
 await save();
 await expect.poll(()=>sam()[1]).toMatchObject({name:'Sam',email:'sam@example.invalid'});
 await settled(page,world);
 expect(sam()[0]).toMatchObject({name:'Samuel',version:2});
 expect(world.state.sent.map(c=>c.entity)).toEqual(['person']);
 // Nor when the two names differed from the start.
 await page.getByRole('button',{name:'Edit Sam'}).click();
 await dialog.getByLabel('Email (optional)').fill('sam@example.test');
 await save();
 await expect.poll(()=>sam()[1]).toMatchObject({email:'sam@example.test'});
 await settled(page,world);
 expect(sam()[0]).toMatchObject({name:'Samuel',version:2});
});
test('a new name for someone travelling alone is compared with a newer name of their wallet',async({page,world})=>{
 const {dialog,save,sam}=await editSam(page,world);
 await dialog.getByLabel('Name',{exact:true}).fill('Sammy');
 await save();
 await expect.poll(()=>sam()[1]).toMatchObject({name:'Sammy'});
 await expect.poll(async()=>(await world.outbox()).map(e=>[e.command.entity,e.state])).toEqual([['family','conflict']]);
 expect(sam()[0]).toMatchObject({name:'Samuel',version:2});
 await world.parked.getByText('Compare with the server').click();
 await expect(world.parked.locator('dl > div')).toHaveText([/Name.*On server · Samuel.*Yours · Sammy/s]);
});
test('renaming someone travelling alone renames their wallet',async({page,world})=>{
 world.other('family',{id:'sam',name:'Sam',solo:true});world.other('person',{id:'samp',name:'Sam',familyId:'sam',weight:1});
 await world.online();
 await page.getByRole('button',{name:'Edit Sam'}).click();
 await page.getByRole('dialog').getByLabel('Name',{exact:true}).fill('Sammy');
 await page.getByRole('dialog').getByRole('button',{name:'Save changes'}).click();
 await expect.poll(()=>world.get().families.at(-1)).toMatchObject({name:'Sammy',solo:true,version:2});
 await expect.poll(()=>world.get().people.at(-1)).toMatchObject({name:'Sammy',version:2});
});
test('a stay still open on a refused change of its booking cost waits for review',async({page,world})=>{
 const {other,get,outbox,state,id}=world,guests=[{id:'alex',weight:1},{id:'jordan',weight:1}];
 const cost=(total:number,version:number)=>({id:'cost',title:'Stay: Cabin',date:'2026-05-01',category:'stay',total,payers:[{familyId:'cedar',amount:total}],status:'posted',version,receiptIds:[],notes:'',lines:[{id:'l',label:'Cabin',amount:total,splits:[{amount:total,eventId:null,weights:guests,fixed:[]}]}]});
 other('stay',{id:'cabin',name:'Cabin',from:'2026-05-01',to:'2026-05-04',guests,expenseId:'cost',bookingExpense:cost(30000,0)});
 await page.goto(`/trips/${id}/plan/2026-05-01`);
 await expect(page.getByText('All synced')).toBeVisible();
 await world.offline();
 // Only the cost was changed here, under Expenses. The stay itself is as the server has it.
 await world.queue('expense',cost(20000,1),1);
 await redraw(page);
 await page.getByRole('button',{name:'Edit Cabin'}).first().click();
 const dialog=page.getByRole('dialog');
 await expect(dialog.getByLabel('Booking cost (optional)')).toHaveValue('200.00');
 other('expense',cost(40000,1),1);
 await world.online();
 await expect.poll(async()=>(await outbox()).map(e=>e.state)).toEqual(['conflict']);
 await dialog.getByLabel('Booking cost (optional)').fill('210');
 await dialog.getByRole('button',{name:'Save changes'}).click();
 await expect.poll(async()=>(await outbox()).map(e=>e.state)).toEqual(['conflict','conflict']);
 expect(get().expenses).toMatchObject([{total:40000,version:2}]);
 expect(state.sent).toHaveLength(1);
});

test('an open comparison closes when a newer version arrives',async({page,world})=>{
 const {other,parked,get}=world;
 other('shopping',milk('Milk'));
 await world.offline();
 await world.queue('shopping',milk('Oat milk'),1);
 other('shopping',milk('Whole milk'),1);
 await world.online();
 await parked.getByText('Compare with the server').click();
 const save=parked.getByRole('button',{name:'Save my version'});
 await expect(save).toBeVisible();
 // A refresh that brings nothing new leaves it open.
 other('shopping',{...milk('Eggs'),id:'eggs'});
 await world.online();
 await expect.poll(()=>page.evaluate(async id=>{const path='/apps/web/src/offline.ts',client=await import(path);return (await client.cachedTrip(id)).trip.version;},world.id)).toBe(get().version);
 await page.waitForTimeout(300);
 await expect(save).toBeVisible();
 other('shopping',milk('Goat milk'),2);
 await world.online();
 await expect(save).toBeHidden();
 await parked.getByText('Compare with the server').click();
 await expect(parked.locator('dl')).toContainText('On server · Goat milk');
});
test('“On server” shows the server’s copy, not edits still waiting on this device',async({page,world})=>{
 const {other,parked}=world;
 other('shopping',milk('Milk'));
 await world.offline();
 await world.queue('shopping',milk('Oat milk'),1);
 other('shopping',milk('Whole milk'),1);
 await world.online();
 await expect(parked).toHaveCount(1);
 await world.offline();
 await world.queue('shopping',milk('Local milk',{version:2}),2);
 await redraw(page);
 await expect(page.getByText('Offline',{exact:true})).toBeVisible();
 // The list does show the waiting edit.
 await shop(page);await expect(page.locator('.shop-row')).toContainText('Local milk');
 await nav(page,'People');
 await parked.getByText('Compare with the server').click();
 await expect(parked.locator('dl')).toContainText('On server · Whole milk');
 await expect(parked.locator('dl')).not.toContainText('Local milk');
});

test('a refusal that can pass later keeps its unchanged retry',async({page,world})=>{
 const {other,state,parked,get}=world;
 other('family',{id:'spare',name:'Spare'});
 await world.offline();
 const id=await world.queue('person',{id:'robin',name:'Robin',familyId:'spare',weight:1,email:'',version:0},0);
 other('family',{id:'spare'},1,'delete');
 await world.online();
 await expect(parked).toContainText('Your person change was not accepted');
 await expect(parked.getByText('Compare with the server')).toHaveCount(0);
 await expect(parked.locator('pre')).toContainText('Name: Robin');
 other('family',{id:'spare',name:'Spare'});
 await parked.getByRole('button',{name:'Retry unchanged'}).click();
 await expect(parked).toHaveCount(0);
 expect(get().people.map(p=>p.name)).toContain('Robin');
 expect(state.sent.map(c=>c.mutationId)).toEqual([id,id]);
});

test('a change too large for the server is kept with the reason, and does not hold up the next one',async({page,world})=>{
 test.setTimeout(90_000);
 const {state,parked,get,outbox}=world,item=(id:string,text:string)=>({id,text,eventId:null,buyerId:null,done:false,version:0});
 await world.offline();
 const large=await world.queue('shopping',{...item('large','Bread'),padding:'x'.repeat(16_000_000)},0),small=await world.queue('shopping',item('small','Milk'),0);
 await world.online();
 await expect(parked).toContainText('Your shopping change was not accepted',{timeout:30_000});
 await expect(parked).toContainText('This is too large for the server to accept.');
 await expect(parked.locator('pre')).toContainText('Bread');
 await expect.poll(()=>get().shopping.map(s=>s.text)).toEqual(['Milk']);
 expect((await outbox()).map(e=>[e.id,e.state])).toEqual([[large,'rejected']]);
 expect(state.sent.map(c=>c.mutationId)).toEqual([large,small]);
});

test('private items stay private unless their owner says otherwise',async({page,world})=>{
 const {other,store,id,parked,get}=world;
 const tent=(text:string,visibility:string,familyId='cedar')=>({id:'tent',text,familyId,route:[],transportId:null,quantity:1,note:'',packed:false,visibility});
 const lamp={...tent('Lamp','everyone','elm'),id:'lamp'};
 other('gear',tent('Tent','everyone'));other('gear',lamp);
 await world.offline();
 await world.queue('gear',tent('Big tent','everyone'),1);
 await world.queue('gear',{...lamp,text:'Old lamp'},1);
 // This account made its own item private on another device; the other family did the same with theirs.
 store.mutate(owner,id,{mutationId:'own',entity:'gear',action:'save',expectedVersion:1,value:tent('Tent','family')});
 other('gear',{...lamp,text:'Secret present',visibility:'family'},1);
 await world.online();
 await expect(parked).toHaveCount(2);
 await expect(parked.nth(1)).toContainText('not accepted');
 await expect(page.locator('body')).not.toContainText('Secret present');
 await parked.nth(0).getByText('Compare with the server').click();
 await expect(parked.nth(0)).toContainText(/Who can see it.*On server · Only that family.*Yours · Everyone on the trip/s);
 await expect(parked.nth(0).getByRole('alert')).toContainText('private now');
 const asked=answer(page,false);
 await parked.nth(0).getByRole('button',{name:'Save my version'}).click();
 await expect.poll(()=>asked.length).toBe(1);
 expect(asked[0]).toContain('visible to everyone');
 expect(get().gear?.map(g=>[g.text,g.visibility])).toEqual([['Tent','family'],['Secret present','family']]);
});

test('someone who became a viewer keeps the change but cannot send it',async({page,world})=>{
 const {other,store,id,state,parked,outbox}=world;
 other('shopping',milk('Milk'));
 await world.offline();
 await world.queue('shopping',milk('Oat milk'),1);
 other('shopping',milk('Whole milk'),1);
 await world.online();
 await parked.getByText('Compare with the server').click();
 // The role changes while the comparison is open and this device has not heard of it yet.
 store.db.prepare('UPDATE memberships SET role=? WHERE trip_id=? AND email=?').run('viewer',id,owner.email);
 answer(page,true);
 await parked.getByRole('button',{name:'Save my version'}).click();
 await expect(parked).toContainText('You can only view this trip now');
 await expect(parked.getByRole('button')).toHaveText(['Discard my local change']);
 await expect(parked.locator('pre')).toContainText('Item: Oat milk');
 expect(store.getTrip(friend,id).shopping[0].text).toBe('Whole milk');
 expect(await outbox()).toHaveLength(1);
 // Bypassing the screen does not help: the queue checks the role as well.
 const sent=state.sent.length,[entry]=await outbox();
 const refusal=await page.evaluate(async entry=>{const path='/apps/web/src/offline.ts',client=await import(path);
  return client.replaceRefused(entry.id,entry.command).then(()=>'sent',(e:Error)=>e.message);},entry);
 expect(refusal).toBe('This trip is read-only.');
 expect(state.sent).toHaveLength(sent);
});

test('a comparison left open after the device stopped being trusted sends nothing',async({page,world})=>{
 const {other,state,parked}=world;
 other('shopping',milk('Milk'));
 await world.offline();
 await world.queue('shopping',milk('Oat milk'),1);
 other('shopping',milk('Whole milk'),1);
 await world.online();
 await parked.getByText('Compare with the server').click();
 await page.evaluate(()=>localStorage.removeItem('splitfairy-personal-device'));
 let asked=0;page.on('dialog',d=>{asked++;void d.accept();});
 await parked.getByRole('button',{name:'Save my version'}).click();
 await page.evaluate(()=>localStorage.setItem('splitfairy-personal-device','owner'));
 expect(await world.outbox()).toMatchObject([{state:'conflict'}]);
 expect(asked).toBe(0);
 expect(state.sent).toHaveLength(1);
});

const ride=(over:Partial<Expense>={}):any=>({id:'ride',title:'Taxi',date:'2026-05-02',category:'transport',total:9200,payers:[{familyId:'cedar',amount:9200}],
 entryCurrency:'USD',entryTotal:10000,entryRate:.92,notes:'',receiptIds:[],status:'posted',version:1,
 lines:[{id:'l',label:'Taxi',amount:9200,splits:[{amount:9200,eventId:'trip',eventVersion:1,weights:[{id:'alex',weight:1},{id:'jordan',weight:1}],fixed:[],personFixed:[]}]}],...over});
test('a stale expense is resubmitted once with today’s participants and the amount as it was entered',async({page,world})=>{
 const {other,state,parked,get,outbox}=world;
 const outing=(people:string[])=>({id:'trip',title:'Outing',date:'2026-05-02',kind:'activity',participants:people.map(id=>({id,weight:1}))});
 other('trip',{foreignRate:.92},get().version);
 other('event',outing(['alex','jordan']));
 other('expense',ride({version:0}));
 await world.offline();
 const queued=await world.queue('expense',ride({title:'Airport taxi'}),1);
 other('expense',ride({notes:'Night rate'}),1);
 other('event',outing(['alex']),1);
 // The trip rate moved too. It must not touch an amount that was already converted.
 other('trip',{foreignRate:.5},get().version);
 await world.online();
 await expect(parked).toContainText('Your expense change clashed with a newer edit');
 await expect(parked.getByRole('button',{name:'Retry unchanged'})).toHaveCount(0);
 await parked.getByText('Compare and resubmit expense').click();
 await expect(parked).toContainText('On server · Taxi €92.00');
 await expect(parked).toContainText('Alex share · €46.00 → €92.00');
 await expect(parked).toContainText('Jordan share · €46.00 → €0.00');
 await expect(parked.getByText('Changed notes')).toBeVisible();
 await expect(parked.getByText('Changed total')).toHaveCount(0);
 const submit=parked.getByRole('button',{name:'Submit reviewed expense'});
 const asked=answer(page,false);
 await submit.click();
 await expect.poll(()=>asked.length).toBe(1);
 expect(await outbox()).toMatchObject([{id:queued,state:'conflict'}]);
 expect(get().expenses[0]).toMatchObject({title:'Taxi',version:2});
 await parked.getByLabel('Proposed title').fill('Airport cab');
 answer(page,true);
 await submit.click();
 await expect(parked).toHaveCount(0);
 expect(state.sent).toHaveLength(2);
 expect(state.sent[1].mutationId).not.toBe(queued);
 expect(state.sent[1].expectedVersion).toBe(2);
 expect(get().expenses).toHaveLength(1);
 expect(get().expenses[0]).toMatchObject({title:'Airport cab',version:3,total:9200,entryCurrency:'USD',entryTotal:10000,entryRate:.92,
  allocations:[{personId:'alex',familyId:'cedar',amount:9200}]});
 expect(await outbox()).toEqual([]);
});

test('an expense that cannot be resubmitted says why and stays queued',async({page,world})=>{
 const {other,parked,get,outbox}=world;
 other('trip',{foreignRate:.92},get().version);
 other('event',{id:'trip',title:'Outing',date:'2026-05-02',kind:'activity',participants:[{id:'alex',weight:1},{id:'jordan',weight:1}]});
 const split=(eventId:string|null)=>{const value=ride();Object.assign(value.lines[0].splits[0],eventId?{}:{eventId:null,eventVersion:undefined});return value;};
 other('expense',{...split('trip'),version:0});
 other('expense',{...ride({version:0}),id:'late'});
 await world.offline();
 await world.queue('expense',ride({title:'Airport taxi'}),1);
 await world.queue('expense',{...ride({title:'Late taxi'}),id:'late'},1);
 other('expense',split(null),1);
 other('expense',{...ride(),id:'late',status:'void'},1);
 other('event',{id:'trip'},1,'delete');
 await world.online();
 await expect(parked).toHaveCount(2);
 await parked.nth(0).getByText('Compare and resubmit expense').click();
 await expect(parked.nth(0).getByRole('alert')).toContainText('The linked plan was removed');
 await expect(parked.nth(0).getByRole('button',{name:'Submit reviewed expense'})).toBeDisabled();
 await expect(parked.nth(1)).toContainText('Check the server record before re-entering this expense.');
 expect(await outbox()).toMatchObject([{state:'conflict'},{state:'conflict'}]);
 expect(get().expenses.map(e=>[e.title,e.status])).toEqual([['Taxi','posted'],['Taxi','void']]);
});

test('voiding an expense that changed meanwhile applies to the current one',async({page,world})=>{
 const {other,parked,get}=world;
 other('trip',{foreignRate:.92},get().version);
 other('event',{id:'trip',title:'Outing',date:'2026-05-02',kind:'activity',participants:[{id:'alex',weight:1},{id:'jordan',weight:1}]});
 other('expense',ride({version:0}));
 await world.offline();
 await world.queue('expense',ride({status:'void'}),1);
 other('expense',ride({title:'Airport taxi'}),1);
 await world.online();
 await parked.getByText('Compare with the server').click();
 await expect(parked.locator('dl > div')).toHaveText([/Status.*On server · Posted.*Yours · Voided/s]);
 answer(page,true);
 await parked.getByRole('button',{name:'Void it anyway'}).click();
 await expect(parked).toHaveCount(0);
 expect(get().expenses).toMatchObject([{title:'Airport taxi',status:'void',version:3}]);
});

test('a receipt photo whose upload was cut off after the server stored it is sent again without a duplicate',async({page,world})=>{
 const {state,store,id,get}=world;
 const image=(await sharp({create:{width:60,height:120,channels:3,background:'#eee'}}).png().toBuffer()).toString('base64');
 await world.offline();
 await page.evaluate(async({id,image})=>{
  const path='/apps/web/src/offline.ts',client=await import(path);
  const file=(name:string)=>new File([Uint8Array.from(atob(image),c=>c.charCodeAt(0))],name,{type:'image/png'});
  await client.queuePhoto(id,file('top.png'),[file('bottom.png')]);
 },{id,image});
 await world.queue('shopping',milk('Milk',{version:0}),0);
 state.loseUpload=true;
 await world.online();
 await expect.poll(()=>state.uploads.length).toBe(1);
 await expect(page.getByText('Offline',{exact:true})).toBeVisible();
 const stored=get().receipts;
 expect(stored).toMatchObject([{id:state.uploads[0],pages:2,version:1}]);
 // The photo is still on the device, so nothing after it has been sent.
 expect(state.sent).toEqual([]);
 const photos=()=>page.evaluate(async id=>{const path='/apps/web/src/offline.ts',client=await import(path);return client.localDb.photos.where('tripId').equals(id).count();},id);
 expect(await photos()).toBe(1);
 state.offline=false;
 await page.reload();
 await expect(page.getByText('All synced')).toBeVisible();
 await expect.poll(()=>state.uploads.length).toBe(2);
 expect(state.uploads[1]).toBe(state.uploads[0]);
 expect(get().receipts).toEqual(stored);
 expect(store.db.prepare('SELECT SUM(receipts) n FROM daily_usage').get()).toEqual({n:1});
 expect(await photos()).toBe(0);
 expect(state.sent).toHaveLength(1);
 expect(get().shopping).toHaveLength(1);
});

/** A receipt photo that waits on this device, the way the scan dialog leaves it. */
const picture=async()=>(await sharp({create:{width:40,height:40,channels:3,background:'white'}}).png().toBuffer()).toString('base64');
async function queuePhoto(page:Page,world:World){
 await page.evaluate(async({id,image})=>{const path='/apps/web/src/offline.ts',client=await import(path);await client.queuePhoto(id,new File([Uint8Array.from(atob(image),c=>c.charCodeAt(0))],'r.png',{type:'image/png'}));},{id:world.id,image:await picture()});
}
const notSent='Discard this receipt? Its photo is deleted from this device and will not be sent.';
const eggs={id:'eggs',text:'Eggs',eventId:null,buyerId:null,done:false,boughtBy:null,version:0};
for(const failure of ['a gateway error','no answer'] as const)test(`WEB-X-04 a photo that keeps failing with ${failure} holds back neither the edits nor the other photos, and can be discarded`,async({page,world})=>{
 const {get,outbox,state}=world,waiting=page.locator('.conflict');
 await world.offline();
 await queuePhoto(page,world);await queuePhoto(page,world);await world.queue('shopping',eggs,0);
 // One photo never gets through; the other is fine.
 let bad:string|undefined;const tried:string[]=[];
 await page.route(`**/api/v1/trips/${world.id}/receipts`,async route=>{
  const {uploadId}=route.request().postDataJSON();bad??=uploadId;tried.push(uploadId);
  if(uploadId!==bad)return route.fallback();
  return failure==='no answer'?route.abort('connectionreset'):route.fulfill({status:502,contentType:'text/html',body:'Bad gateway'});
 });
 await world.online();
 await expect.poll(()=>get().shopping.map(s=>s.text)).toEqual(['Eggs']);
 await expect.poll(()=>outbox()).toEqual([]);
 // The server answers, so this is not "Offline", and it is not finished either.
 await expect(page.locator('.sync-indicator')).toContainText('2 pending');
 await world.online();
 await expect.poll(()=>get().receipts.length).toBe(1);
 await expect(page.locator('.sync-indicator')).toContainText('1 pending');
 expect(tried.filter(id=>id!==bad)).toHaveLength(1);expect(state.uploads).toHaveLength(1);
 await expect(waiting).toHaveCount(1);await expect(waiting).toContainText('Receipt waiting to be sent');
 const kept=answer(page,false);await waiting.getByRole('button',{name:'Discard photo'}).click();
 await expect.poll(()=>kept.length).toBe(1);expect(kept[0]).toBe('Discard this receipt? Its photo is deleted from this device. It may have been sent before without an answer, so it may already have arrived.');
 await expect(waiting).toHaveCount(1);
 answer(page,true);await waiting.getByRole('button',{name:'Discard photo'}).click();
 await expect(waiting).toHaveCount(0);await expect(page.getByText('All synced')).toBeVisible();
 expect(get().receipts).toHaveLength(1);
});
test('WEB-X-04 a stored photo this browser can no longer read is refused with the reason',async({page,world})=>{
 const {get,state}=world,waiting=page.locator('.conflict');
 await world.offline();await queuePhoto(page,world);await world.queue('shopping',eggs,0);
 await page.evaluate(()=>{FileReader.prototype.readAsDataURL=function(){Object.defineProperty(this,'error',{value:new DOMException('gone','NotReadableError')});setTimeout(()=>this.onerror?.(new ProgressEvent('error') as ProgressEvent<FileReader>));};});
 await world.online();
 await expect.poll(()=>get().shopping.map(s=>s.text)).toEqual(['Eggs']);
 await expect(waiting).toContainText('Receipt upload failed');await expect(waiting).toContainText('This file can no longer be read on this device.');
 const asked=answer(page,true);await waiting.getByRole('button',{name:'Discard photo'}).click();
 await expect(page.getByText('All synced')).toBeVisible();expect(state.uploads).toEqual([]);
 // It has never left this device.
 expect(asked).toEqual([notSent]);
});
test('WEB-X-04 discarding says that a photo sent without an answer may have arrived, also after a restart',async({page,world})=>{
 const {get,state}=world,waiting=page.locator('.conflict');
 await world.offline();await queuePhoto(page,world);await redraw(page);await expect(waiting).toHaveCount(1);
 const before=answer(page,false);await waiting.getByRole('button',{name:'Discard photo'}).click();
 await expect.poll(()=>before).toEqual([notSent]);
 state.loseUpload=true;await world.online();await expect.poll(()=>get().receipts.length).toBe(1);
 await page.reload();await expect(waiting).toContainText('Receipt waiting to be sent');
 await page.evaluate(async()=>{const path='/apps/web/src/language.ts';(await import(path)).setLanguage('de');});
 const asked=answer(page,true);await waiting.getByRole('button',{name:'Foto verwerfen'}).click();
 await expect(waiting).toHaveCount(0);
 expect(asked).toEqual(['Diesen Beleg verwerfen? Das Foto wird von diesem Gerät gelöscht. Es wurde vielleicht schon einmal ohne Antwort gesendet und ist dann möglicherweise bereits angekommen.']);
 // The account follows the language of the device again.
 await world.online();await expect(page.getByText('All synced')).toBeVisible();expect(get().receipts).toHaveLength(1);
});
test('WEB-X-04 a photo that is on its way cannot be discarded',async({page,world})=>{
 const {get}=world,waiting=page.locator('.conflict'),gate=Promise.withResolvers<void>();let arrived=false;
 await world.offline();await queuePhoto(page,world);await redraw(page);await expect(waiting).toHaveCount(1);
 await page.route(`**/api/v1/trips/${world.id}/receipts`,async route=>{arrived=true;await gate.promise;return route.fallback();});
 await world.online();await expect.poll(()=>arrived).toBe(true);
 answer(page,true);await waiting.getByRole('button',{name:'Discard photo'}).click();
 await expect(page.locator('.toast')).toContainText('This photo is being sent right now.');
 gate.resolve();
 await expect(page.getByText('All synced')).toBeVisible();expect(get().receipts).toHaveLength(1);
});
test('a photo the server turns away for now says why, and is not taken for one that may have arrived',async({page,world})=>{
 const {get}=world,waiting=page.locator('.conflict');let full=true;
 await world.offline();await queuePhoto(page,world);
 await page.route(`**/api/v1/trips/${world.id}/receipts`,route=>full?route.fulfill({status:507,json:{code:'STORAGE_FULL',error:'The server is running out of space and cannot take photos, receipts or documents. Tell whoever runs it.'}}):route.fallback());
 await world.online();await redraw(page);
 await expect(waiting).toContainText('Receipt waiting to be sent');await expect(waiting).toContainText('The server is running out of space');
 const asked=answer(page,false);await waiting.getByRole('button',{name:'Discard photo'}).click();
 await expect.poll(()=>asked).toEqual([notSent]);
 full=false;await world.online();await expect.poll(()=>get().receipts.length).toBe(1);await expect(page.getByText('All synced')).toBeVisible();
});
test('a photo queued by an older version may have arrived, because nobody knows',async({page,world})=>{
 const waiting=page.locator('.conflict');
 await world.offline();await queuePhoto(page,world);
 await page.evaluate(async()=>{const path='/apps/web/src/offline.ts',{localDb}=await import(path);await localDb.photos.toCollection().modify((photo:{tried?:boolean})=>{delete photo.tried;});});
 await redraw(page);const asked=answer(page,false);await waiting.getByRole('button',{name:'Discard photo'}).click();
 await expect.poll(()=>asked).toEqual(['Discard this receipt? Its photo is deleted from this device. It may have been sent before without an answer, so it may already have arrived.']);
});
for(const change of ['archived the trip','made this person a viewer'] as const)test(`WEB-X-05 with a photo waiting, everything can be discarded after someone ${change}`,async({page,world})=>{
 const {get,outbox,state,parked}=world,archived=change==='archived the trip';
 await world.offline();await queuePhoto(page,world);const id=await world.queue('shopping',eggs,0);
 if(archived)world.other('trip',{archived:true},get().version);else world.store.setRole(friend,world.id,owner.email,'viewer');
 await world.online();
 await expect(parked).toHaveCount(2);
 expect(await outbox()).toMatchObject([{id,state:'rejected',code:archived?'TRIP_ARCHIVED':'TRIP_READ_ONLY'}]);
 await expect(parked.first()).toContainText('Receipt upload failed');await expect(parked.first()).toContainText(archived?'Trip is archived':'This trip is read-only.');
 // The server is asked about the change once, and only it can say no. The photo stays here.
 expect(state.sent.map(c=>c.mutationId)).toEqual([id]);expect(state.uploads).toEqual([]);
 const asked=answer(page,true);await parked.last().getByRole('button',{name:'Discard my local change'}).click();
 await expect(parked).toHaveCount(1);expect(asked).toHaveLength(1);
 answer(page,true);await parked.getByRole('button',{name:'Discard photo'}).click();
 await expect(page.getByText('All synced')).toBeVisible();
 await page.getByRole('button',{name:'Open your account'}).click();
 const toggle=page.getByRole('checkbox',{name:/Allow offline access/});await toggle.click();await expect(toggle).not.toBeChecked();
 expect(get().shopping).toEqual([]);expect(get().receipts).toEqual([]);
});
test('WEB-X-05 a change that was saved before the trip was archived is not called refused',async({page,world})=>{
 const {get,outbox,state,parked}=world;
 await world.offline();const saved=await world.queue('shopping',eggs,0);
 let lose=true;
 await page.route(`**/api/v1/trips/${world.id}/commands`,async route=>{
  if(!lose)return route.fallback();
  lose=false;world.store.mutate(owner,world.id,route.request().postDataJSON());await route.abort('connectionreset');
 });
 await world.online();await expect.poll(()=>lose).toBe(false);await expect(page.locator('.sync-indicator')).toContainText('Offline');
 await queuePhoto(page,world);const late=await world.queue('shopping',{...eggs,id:'flour',text:'Flour'},0);
 world.other('trip',{archived:true},get().version);const {version}=get();
 await world.online();
 await expect(parked).toHaveCount(2);await expect(parked.first()).toContainText('Receipt upload failed');
 // Only the one the server does not know is refused.
 expect(await outbox()).toMatchObject([{id:late,state:'rejected',code:'TRIP_ARCHIVED'}]);
 expect(state.sent.map(c=>c.mutationId)).toEqual([saved,late]);expect(state.uploads).toEqual([]);
 expect(get().shopping.map(s=>s.text)).toEqual(['Eggs']);expect(get().version).toBe(version);
});
for(const change of ['archived the trip','made this person a viewer'] as const)test(`WEB-X-05 a photo that arrived before someone ${change} is not called refused`,async({page,world})=>{
 const {get,state,parked}=world;
 await world.offline();await queuePhoto(page,world);
 state.loseUpload=true;await world.online();await expect.poll(()=>get().receipts.length).toBe(1);
 if(change==='archived the trip')world.other('trip',{archived:true},get().version);else world.store.setRole(friend,world.id,owner.email,'viewer');
 await expect(page.locator('.sync-indicator')).toContainText('Offline');await world.online();
 await expect(page.getByText('All synced')).toBeVisible();await expect(parked).toHaveCount(0);
 expect(state.uploads).toHaveLength(1);expect(get().receipts).toHaveLength(1);
});
test('refused changes are explained in German and fit a small phone',async({page,world})=>{
 await world.offline();await page.setViewportSize({width:375,height:812});
 await page.evaluate(async()=>{const path='/apps/web/src/language.ts';(await import(path)).setLanguage('de');});
 const casa={id:'casa',name:'Casa',address:'',from:'2026-05-01',to:'2026-05-03',checkIn:'',checkOut:'',note:'',url:'',schedule:[],guests:[{id:'alex',weight:1}],expenseId:null,version:1};
 world.other('stay',{...casa,version:0});world.other('shopping',milk('Milk',{version:0}));
 world.other('stay',{...casa,name:'Casa Azul'},1);world.other('shopping',milk('Milk'),1,'delete');
 await world.queue('stay',{...casa,name:'Casa am Meer',address:'Strandweg 12'},1);await world.queue('shopping',milk('Hafermilch'),1);
 await world.online();await expect(world.parked).toHaveCount(2);
 const stay=world.parked.filter({hasText:'Unterkunft: Jemand anderes hat inzwischen auch etwas geändert'});
 await expect(stay).toHaveCount(1);
 for(const card of await world.parked.all())await card.getByText('Mit dem Server vergleichen').click();
 await expect(stay.locator('dl')).toContainText('Auf dem Server · Casa Azul');await expect(stay.locator('dl')).toContainText('Deine Version · Casa am Meer');
 await expect(stay.getByRole('button',{name:'Meine Version speichern'})).toBeVisible();await expect(world.parked.getByRole('button',{name:'Wieder hinzufügen'})).toBeVisible();
 expect(await world.parked.evaluateAll(cards=>cards.flatMap(card=>[card,...card.querySelectorAll('button,summary,dd,dt,p')]).filter(e=>e.getBoundingClientRect().right>375||e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).display!=='inline').map(e=>e.textContent))).toEqual([]);
 const asked=answer(page,true);await stay.getByRole('button',{name:'Meine Version speichern'}).click();
 await expect.poll(()=>world.get().stays![0].name).toBe('Casa am Meer');expect(asked).toEqual(['Die aktuellen Angaben durch deine Version ersetzen, auch die Änderungen anderer Mitglieder?']);
});

test('changes over a limit are kept with the reason in German and fit a small phone',async({page,world})=>{
 test.setTimeout(90_000);
 const {store,id,parked,get,outbox}=world,item=(id:string,text:string)=>({id,text,eventId:null,buyerId:null,done:false,version:0});
 await world.offline();await page.setViewportSize({width:375,height:812});
 await page.evaluate(async()=>{const path='/apps/web/src/language.ts';(await import(path)).setLanguage('de');});
 await world.queue('shopping',{...item('large','Brot'),padding:'x'.repeat(16_000_000)},0);
 await world.online();
 await expect(parked).toContainText('Einkauf: Deine Änderung wurde nicht angenommen',{timeout:30_000});
 await expect(parked).toContainText('Das ist zu groß. Der Server nimmt es nicht an.');
 answer(page,true);await parked.getByRole('button',{name:'Meine Änderung verwerfen'}).click();await expect(parked).toHaveCount(0);
 // Now the trip itself is full. The server says so with a code, and the change stays for later.
 world.state.offline=true;const milk=await world.queue('shopping',item('milk','Milch'),0);
 const saveTrip=store.saveTrip.bind(store);store.saveTrip=(trip,limit)=>saveTrip(trip,limit===Infinity?limit:10);
 await world.online();
 await expect(parked).toContainText('Diese Reise hat ihre maximale Größe erreicht. Entferne oder kürze zuerst etwas');
 expect(await outbox()).toMatchObject([{id:milk,state:'rejected',code:'TRIP_FULL'}]);
 expect(await parked.evaluateAll(cards=>cards.flatMap(card=>[card,...card.querySelectorAll('button,summary,p')]).filter(e=>e.getBoundingClientRect().right>375||e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).display!=='inline').map(e=>e.textContent))).toEqual([]);
 store.saveTrip=saveTrip;await parked.getByRole('button',{name:'Unverändert noch einmal senden'}).click();
 await expect.poll(()=>get().shopping.map(s=>s.text)).toEqual(['Milch']);await expect(parked).toHaveCount(0);expect(store.getTrip(owner,id).shopping).toHaveLength(1);
});

test('a full device says that a change was not kept, instead of blaming the connection',async({page,world})=>{
 test.setTimeout(120_000);
 const {outbox,state,other,parked}=world,devices=await page.context().newCDPSession(page),origin=new URL(page.url()).origin;
 // One refused change waits already.
 other('shopping',milk('Milk'));await world.offline();const waiting=await world.queue('shopping',milk('Oat milk'),1);other('shopping',milk('Whole milk'),1);
 await world.online();await expect(parked).toHaveCount(1);expect(state.sent).toHaveLength(1);
 await devices.send('Storage.overrideQuotaForOrigin',{origin,quotaSize:1000});
 await page.goto(page.url().replace('/people','/shop'));await page.setViewportSize({width:375,height:812});
 await expect(page.getByRole('heading',{name:'Shopping'}).first()).toBeVisible();
 await page.evaluate(async()=>{const path='/apps/web/src/language.ts';(await import(path)).setLanguage('de');});
 const text=page.locator('.qa-main input');await expect(text).toBeVisible();
 // Chromium remembers for about 30 seconds how much room there was. Wait until a small write of our own is refused.
 await expect.poll(()=>page.evaluate(()=>new Promise<string>(done=>{
  const open=indexedDB.open('probe',1);open.onupgradeneeded=()=>open.result.createObjectStore('rows',{autoIncrement:true});open.onerror=()=>done(open.error?.name??'');
  open.onsuccess=()=>{const db=open.result,tx=db.transaction('rows','readwrite');tx.objectStore('rows').add('x');tx.oncomplete=()=>{db.close();done('written');};tx.onabort=()=>{db.close();done(tx.error?.name??'');};};
 })),{timeout:60_000}).toBe('QuotaExceededError');
 await text.fill('Milch');await text.press('Enter');
 const toast=page.locator('.toast'),full='Auf diesem Gerät ist kein Speicherplatz mehr frei. Deine Änderung wurde nicht gespeichert.';
 await expect(toast).toHaveText(full);await expect(text).toHaveValue('Milch');
 expect(await toast.evaluate(e=>e.getBoundingClientRect().right<=375&&e.scrollWidth<=e.clientWidth+1)).toBe(true);
 expect(await outbox()).toMatchObject([{id:waiting,state:'conflict'}]);expect(state.sent).toHaveLength(1);
 // Other ways onto the device: a receipt photo, the reviewed version of a refused change, and switching on offline access. Both languages say it in our words.
 const others=await page.evaluate(async({id,waiting})=>{
  const base='/apps/web/src/',at=(file:string)=>import(base+file),offline=await at('offline.ts'),{errorText}=await at('i18n/errors.ts'),{setLanguage}=await at('language.ts');
  const [entry]=await offline.pendingFor(id),view=await offline.cachedTrip(id),texts:{german:string;english:string}[]=[];
  for(const work of [()=>offline.queuePhoto(id,new File(['x'.repeat(5000)],'a.jpg')),()=>offline.replaceRefused(waiting,{...entry.command,expectedVersion:2}),()=>offline.saveTrip(view,true)]){
   const error=await work().then(()=>new Error('kept'),(e:unknown)=>e),german=errorText(error,'x');
   setLanguage('en');texts.push({german,english:errorText(error,'x')});setLanguage('de');
  }
  return texts;
 },{id:world.id,waiting});
 expect(others.map(o=>o.german)).toEqual([full,full,full]);
 expect(others.map(o=>o.english)).toEqual(Array(3).fill('This device has no room left. Your change was not kept.'));
 // With room again, the same change goes through.
 await devices.send('Storage.overrideQuotaForOrigin',{origin});
 await text.press('Enter');await expect.poll(()=>world.get().shopping.map(s=>s.text)).toEqual(['Whole milk','Milch']);
});

test('a refused expense is described in German words on a small phone',async({page,world})=>{
 const {other,parked,get}=world;
 other('trip',{foreignRate:.92},get().version);
 other('event',{id:'trip',title:'Bootsfahrt',date:'2026-05-02',kind:'activity',participants:[{id:'alex',weight:1},{id:'jordan',weight:1}]});
 other('expense',ride({version:0}));
 await world.offline();await page.setViewportSize({width:375,height:812});
 await page.evaluate(async()=>{const path='/apps/web/src/language.ts';(await import(path)).setLanguage('de');});
 await world.queue('expense',ride({title:'Taxi zum Hafen',total:4600,entryTotal:5000,payers:[{familyId:'cedar',amount:4600}],lines:[{id:'l',label:'Taxi',amount:4600,splits:[{amount:4600,eventId:null,mode:'exact',weights:[],fixed:[],personFixed:[{personId:'alex',amount:1600},{personId:'jordan',amount:3000}]}]}]}),1);
 other('expense',ride({notes:'Nachttarif'}),1);
 await world.online();await expect(parked).toContainText('Ausgabe: Jemand anderes hat inzwischen auch etwas geändert');
 await parked.getByText('Meine Änderung ansehen').click();
 const words=(await parked.locator('details',{hasText:'Meine Änderung ansehen'}).locator('pre').innerText()).replace(/[\u00a0\u202f]/g,' ');
 for(const line of ['Titel: Taxi zum Hafen','Kategorie: Transport','Summe: 46,00 €','Bezahlt von: Cedar 46,00 €','Positionen: Taxi 46,00 € · genaue Beträge · 2 Personen · Alex 16,00 €, Jordan 30,00 €','Status: Eingetragen','Bezahlter Betrag: 50,00 $','Wechselkurs: 0,92'])expect(words.split('\n')).toContain(line);
 await parked.getByText('Ausgabe vergleichen und neu senden').click();
 for(const field of ['Notizen geändert','Zahler geändert','Positionen geändert','Bezahlter Betrag geändert'])await parked.getByText(field).click();
 await expect(parked).toContainText('Taxi 92,00 € · für Bootsfahrt · Alex 46,00 €, Jordan 46,00 €');
 expect(await parked.innerText()).not.toMatch(/[{}"]|familyId|4600/);
 expect(await parked.evaluateAll(cards=>cards.flatMap(card=>[card,...card.querySelectorAll('button,summary,p,pre')]).filter(e=>e.getBoundingClientRect().right>375||e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).display!=='inline').map(e=>e.textContent))).toEqual([]);
});

test('a refused expense is described in English words on a small phone',async({page,world})=>{
 const {other,parked,get}=world;
 other('trip',{foreignRate:.92},get().version);
 other('event',{id:'trip',title:'Boat trip',date:'2026-05-02',kind:'activity',participants:[{id:'alex',weight:1},{id:'jordan',weight:1}]});
 other('expense',ride({version:0}));
 await world.offline();await page.setViewportSize({width:375,height:812});
 await world.queue('expense',ride({title:'Harbour taxi',total:4600,entryTotal:5000,payers:[{familyId:'cedar',amount:4600}],lines:[{id:'l',label:'Taxi',amount:4600,splits:[{amount:4600,eventId:null,mode:'exact',weights:[],fixed:[],personFixed:[{personId:'alex',amount:1600},{personId:'jordan',amount:3000}]}]}]}),1);
 other('expense',ride({notes:'Night fare'}),1);
 await world.online();await expect(parked).toContainText('Your expense change clashed with a newer edit');
 await parked.getByText('Review my change').click();
 const words=(await parked.locator('details',{hasText:'Review my change'}).locator('pre').innerText()).split('\n');
 for(const line of ['Title: Harbour taxi','Total: €46.00','Paid by: Cedar €46.00','Amount paid: $50.00','Exchange rate: 0.92','Status: Posted'])expect(words).toContain(line);
 await parked.locator('details').evaluateAll(all=>all.forEach(details=>{(details as HTMLDetailsElement).open=true;}));
 await expect(parked).toContainText('Boat trip');
 // A picture for feedback covers all of it, also words that the app itself uses.
 await expect(parked.locator('pre').first()).toBeVisible();await expect(parked.locator('pre:not([data-private])')).toHaveCount(0);
 expect(await parked.innerText()).not.toMatch(/[{}"]|familyId|4600/);
 expect(await parked.evaluateAll(cards=>cards.flatMap(card=>[card,...card.querySelectorAll('button,summary,p,pre')]).filter(e=>e.getBoundingClientRect().right>375||e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).display!=='inline').map(e=>e.textContent))).toEqual([]);
});
