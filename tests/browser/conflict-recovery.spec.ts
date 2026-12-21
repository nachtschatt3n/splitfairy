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
 expect(get().shopping).toMatchObject([{id:'milk',text:'Oat milk',version:1}]);
 await parked.getByText('Compare with the server').click();
 await expect(parked).toContainText('On server · Roof box');
 expect(get().transport).toHaveLength(1);
 const asked=answer(page,true);
 await parked.getByRole('button',{name:'Remove it anyway'}).click();
 await expect(parked).toHaveCount(0);
 expect(asked[0]).toContain('Remove this car or flight for everyone');
 expect(get().transport).toEqual([]);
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
 const photos=()=>page.evaluate(async id=>{const path='/apps/web/src/offline.ts',client=await import(path);return client.photoCount(id);},id);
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
