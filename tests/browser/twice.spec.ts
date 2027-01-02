import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import AxeBuilder from '@axe-core/playwright';
import {expect,test as base,type Page} from '@playwright/test';
import {createApp} from '../../apps/server/src/app.js';
import {Store} from '../../apps/server/src/store.js';
import {settled} from './support/settled.js';
import type {Command,Expense,Role,Trip} from '../../packages/domain/src/model.js';
import {expense,scanned,sent} from '../support/currency-trip.js';

// Expenses that may be one payment entered twice (decision 016): the app in the browser against the real server code.
const me={id:'me',name:'Alex',email:'alex@example.invalid',admin:false},friend={id:'friend',name:'Jordan',email:'jordan@example.invalid',admin:true};
type Setup={role:Role;trusted:boolean};
type Over=Record<string,unknown>;
const cost=(id:string,title:string,over:Over={},total=8740)=>expense(total,{id,title,...over},[[String(over.payer??'cedar'),total]]);

async function setup(page:Page,dataDir:string,{role,trusted}:Setup){
 const store=new Store(new DatabaseSync(':memory:'));
 for(const user of [me,friend])store.addUser(user);
 store.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update('synthetic').digest('hex'),me.id,Date.now()+600_000);
 const app=await createApp({store,dataDir,adminEmail:friend.email,secret:'synthetic test configuration only',startWorker:false,sendMail:async()=>{}});
 const id=store.createTrip(friend,'Lake week','2026-03-02','2026-03-08',undefined,false,'EUR').id;
 store.db.prepare('INSERT INTO memberships(trip_id,email,role) VALUES(?,?,?)').run(id,me.email,role);
 let count=0;
 const as=(user:typeof me)=>(entity:Command['entity'],value:unknown,more:Partial<Command>={})=>
  store.mutate(user,id,{mutationId:`seed-${++count}`,entity,action:'save',expectedVersion:(value as Expense).version??0,value,...more});
 /** What somebody else did on another device, and what this person did earlier. */
 const other=as(friend),own=(value:unknown)=>store.mutate(me,id,{mutationId:`own-${++count}`,entity:'expense',action:'save',expectedVersion:0,value});
 for(const [family,person,name] of [['cedar','ana','Alex'],['elm','ben','Jordan']]){
  other('family',{id:family,name:family==='cedar'?'Cedar':'Elm'});other('person',{id:person,name,familyId:family,weight:1,email:person==='ana'?me.email:friend.email});
 }
 const get=():Trip=>store.getTrip(friend,id),find=(expenseId:string)=>get().expenses.find(e=>e.id===expenseId)!;
 const write=(change:(trip:Trip)=>void)=>{const trip=get();change(trip);store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),id);};
 const state={offline:false,sent:[] as Command[],loseAnswer:false,refuse:undefined as string|undefined,hold:undefined as Promise<void>|undefined};
 await page.addInitScript(({owner})=>{if(!localStorage.getItem('seeded')){localStorage.setItem('seeded','yes');if(owner)localStorage.setItem('splitfairy-personal-device',owner);}},{owner:trusted?me.id:''});
 await page.route('**/api/v1/**',async route=>{
  if(state.offline)return route.abort('internetdisconnected');
  const request=route.request(),url=new URL(request.url()),body=request.postData();
  if(url.pathname.endsWith('/events'))return route.fulfill({status:204});
  if(url.pathname.endsWith('/image'))return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="100%" height="100%" fill="#eee"/></svg>'});
  const command=url.pathname.endsWith('/commands');
  if(command){state.sent.push(request.postDataJSON());await state.hold;}
  if(command&&state.refuse)return route.fulfill({status:400,json:{error:state.refuse,code:'INVALID_INPUT'}});
  const account=request.headers()['x-splitfairy-account'];
  const reply=await app.inject({method:request.method() as 'GET',url:url.pathname+url.search,
   headers:{cookie:'splitfairy_session=synthetic',...(body?{'content-type':'application/json'}:{}),...(account?{'x-splitfairy-account':account}:{})},...(body?{payload:body}:{})});
  if(command&&state.loseAnswer){state.loseAnswer=false;return route.abort('connectionreset');}
  await route.fulfill({status:reply.statusCode,contentType:'application/json',body:reply.payload});
 });
 const signal=(name:'online'|'offline')=>page.evaluate(event=>{window.dispatchEvent(new Event(event));},name);
 return {app,store,id,state,other,own,get,find,write,
  scan:(...ids:string[])=>write(trip=>{trip.receipts.push(...ids.map(id=>scanned({id,merchant:'Trattoria',total:8740,items:[{label:'Pizza',amount:8740}],authorId:me.id}) as unknown as Trip['receipts'][number]));}),
  open:async(tab='spend')=>{await settled(page);await page.goto(`/trips/${id}/${tab}`);await expect(page.locator('.page-heading')).toBeVisible();},
  offline:async()=>{state.offline=true;await signal('offline');await expect(page.locator('.sync-indicator.offline')).toHaveCount(1);},
  online:async()=>{state.offline=false;await signal('online');await expect(page.locator('.sync-indicator.offline')).toHaveCount(0);},
  /** The app asks again, as it does when the server says that something changed. */
  refresh:()=>signal('online'),
  answers:()=>state.sent.filter(c=>c.action==='resolve')};
}
type World=Awaited<ReturnType<typeof setup>>;
const test=base.extend<Setup&{world:World}>({role:['member',{option:true}],trusted:[true,{option:true}],
 world:async({page,role,trusted},use)=>{
  const dataDir=mkdtempSync(join(tmpdir(),'sf-twice-')),world=await setup(page,dataDir,{role,trusted});
  await use(world);
  await page.unrouteAll({behavior:'ignoreErrors'});
  await world.app.close();world.store.db.close();rmSync(dataDir,{recursive:true});
 }});
const plain=(text:string)=>text.replace(/[\u00a0\u202f]/g,' ');
const card=(page:Page)=>page.getByRole('region',{name:'Entered twice?'});
const sheet=(page:Page)=>page.getByRole('dialog',{name:'One payment or two?'});
const question=(page:Page)=>page.getByRole('region',{name:'One payment or two?'});
const statuses=(world:World)=>world.get().expenses.map(e=>[e.id,e.status]);
async function add(page:Page,over:Partial<Record<'amount'|'title'|'date'|'payer',string>>={}){
 await page.getByRole('region',{name:'Trip spending'}).getByRole('button',{name:'Add expense'}).click();
 const form=page.locator('#quick-expense');
 await form.getByLabel('Amount in EUR').fill(over.amount??'87.40');await form.getByLabel('What was it?').fill(over.title??'Pizzeria');
 await form.getByLabel('Date',{exact:true}).fill(over.date??'2026-03-03');await form.getByLabel('Paid by').selectOption({label:over.payer??'Cedar'});
 await form.getByRole('button',{name:'Save expense'}).click();
 return form;
}

test.describe('before saving',()=>{
 test('says what is there already, and "two payments" is never asked again',async({page,world})=>{
  world.other('expense',cost('dinner','Dinner'));
  await world.open();
  const form=await add(page);
  await expect(question(page).getByRole('heading')).toBeFocused();
  // All of it is in view, not just its heading.
  await expect(question(page).getByRole('button').last()).toBeInViewport({ratio:1});
  await expect(question(page).getByRole('listitem')).toHaveText(/Dinner.*Cedar paid.*No receipt.*€87\.40/s);
  await expect(form.getByRole('button',{name:'Save expense'})).toHaveCount(0);
  expect(world.state.sent).toEqual([]);
  // What does not matter for the question keeps it open; what does closes it, and saving asks again.
  await form.getByLabel('What was it?').fill('Pizza');await expect(question(page)).toBeVisible();
  for(const [label,other,back] of [['Amount in EUR','87.41','87.40'],['Date','2026-03-04','2026-03-03']]){
   await form.getByLabel(label).fill(other);await expect(question(page)).toHaveCount(0);await form.getByLabel(label).fill(back);
  }
  await form.getByLabel('Paid by').selectOption({label:'Elm'});await expect(question(page)).toHaveCount(0);
  await form.getByRole('button',{name:'Save expense'}).click();
  await question(page).getByRole('button',{name:'Two payments: save'}).click();
  await expect(form).toHaveCount(0);
  await expect.poll(()=>world.get().expenses.length).toBe(2);
  expect(world.state.sent).toMatchObject([{action:'save',value:{title:'Pizza'},notDuplicateOf:[{id:'dinner',date:'2026-03-03',total:8740}]}]);
  await settled(page);await page.reload();await expect(page.getByRole('button',{name:'Open Pizza'})).toBeVisible();
  await expect(card(page)).toHaveCount(0);
 });
 test('the answers check the form as saving does',async({page,world})=>{
  world.other('expense',cost('dinner','Dinner'));
  await world.open();const form=await add(page),title=form.getByLabel('What was it?');
  await title.fill('');await question(page).getByRole('button',{name:'Two payments: save'}).click();
  await expect(title).toBeFocused();await expect(form).toBeVisible();
  // The browser's own check is content with spaces.
  await title.fill('  ');await question(page).getByRole('button',{name:'One payment: save and compare'}).click();
  await expect(form.getByRole('alert')).toHaveText('Enter what it was.');
  expect(world.state.sent).toEqual([]);
  await title.fill('Pizza');await question(page).getByRole('button',{name:'Two payments: save'}).click();await expect(form).toHaveCount(0);
  await expect.poll(()=>world.get().expenses.map(e=>e.title)).toEqual(['Dinner','Pizza']);
 });
 test('comparing goes on undisturbed while the new expense is being synchronized',async({page,world})=>{
  world.other('expense',cost('dinner','Dinner',{notes:'Card'}));
  await world.open();await add(page);
  let release=()=>{};world.state.hold=new Promise(done=>{release=done;});
  await question(page).getByRole('button',{name:'One payment: save and compare'}).click();
  await sheet(page).getByRole('button',{name:'One payment: keep only the left one'}).click();
  await expect(sheet(page).getByRole('heading',{name:'Please check'})).toBeVisible();
  await expect.poll(()=>world.state.sent.length).toBe(1);
  release();await expect.poll(()=>world.get().expenses.length).toBe(2);await expect(page.locator('.sync-indicator')).toContainText('All synced');
  await expect(sheet(page).getByRole('heading',{name:'Please check'})).toBeVisible();await expect(sheet(page).getByRole('alert')).toHaveCount(0);
  await sheet(page).getByRole('button',{name:'Void “Pizzeria”'}).click();
  await expect.poll(()=>statuses(world).map(([,status])=>status)).toEqual(['posted','void']);
 });
 test('"Show the other one" saves nothing and opens it',async({page,world})=>{
  world.other('expense',cost('dinner','Dinner'));
  await world.open();await add(page);
  await question(page).getByRole('button',{name:'Show the other one'}).click();
  await expect(page.getByRole('dialog',{name:'Dinner'})).toBeVisible();await expect(page.locator('#quick-expense')).toHaveCount(0);
  await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/spend$/);
  expect(world.state.sent).toEqual([]);
 });
 test('an edit only asks about what it brings about',async({page,world})=>{
  world.other('expense',cost('dinner','Dinner'));world.own(cost('mine','Pizzeria'));world.other('expense',cost('boat','Boat',{},5000));
  await world.open();
  const edit=async(title:string,change:(dialog:ReturnType<Page['getByRole']>)=>Promise<void>)=>{
   await page.getByRole('button',{name:`Open ${title}`}).click();const dialog=page.getByRole('dialog');
   await dialog.getByRole('button',{name:'Edit',exact:true}).click();await change(dialog);await dialog.getByRole('button',{name:'Save changes'}).click();return dialog;
  };
  // Waiting under Spend already: correcting a title is not held up by it.
  await expect(card(page).getByRole('button')).toHaveCount(1);
  await edit('Pizzeria',dialog=>dialog.getByLabel('What was it?').fill('Pizza'));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(()=>world.find('mine').title).toBe('Pizza');
  await edit('Pizza',dialog=>dialog.getByLabel('Amount in EUR').fill('50'));
  await expect(question(page).getByRole('listitem')).toHaveCount(1);await expect(question(page).getByRole('listitem')).toContainText('Boat');
  await question(page).getByRole('button',{name:'Two payments: save'}).click();
  await expect.poll(()=>world.find('mine').total).toBe(5000);await expect(card(page)).toHaveCount(0);
 });
 test('restoring asks too, and can go on to the comparison',async({page,world})=>{
  world.own(cost('mine','Pizzeria'));world.store.mutate(me,world.id,{mutationId:'void',entity:'expense',action:'save',expectedVersion:1,value:{...sent(world.find('mine')),status:'void'}});
  world.other('expense',cost('dinner','Dinner'));
  await world.open();await expect(card(page)).toHaveCount(0);
  await page.getByRole('button',{name:/^Show voided/}).click();await page.getByRole('button',{name:'Open Pizzeria'}).click();
  await page.getByRole('button',{name:'Restore expense'}).click();
  await expect(question(page).getByRole('listitem')).toContainText('Dinner');
  await question(page).getByRole('button',{name:'One payment: restore and compare'}).click();
  await expect(sheet(page).getByRole('row',{name:/What it was/})).toHaveText(/different.*Pizzeria.*Dinner/s);
  await expect.poll(()=>world.find('mine').status).toBe('posted');
 });
});

for(const trusted of [true,false])test.describe(trusted?'personal device':'shared device',()=>{
 test.use({trusted});
 test('a receipt scanned for a dinner that was typed before is merged with it',async({page,world})=>{
  world.own(cost('typed','Dinner',{notes:'With the neighbours'}));world.scan('r1');
  await world.open();
  await page.getByRole('button',{name:'Review',exact:true}).click();
  const review=page.getByRole('dialog');
  await review.getByLabel('Paid by').selectOption({label:'Cedar'});
  // The dinner was typed as shared equally by both people.
  await review.getByRole('button',{name:'Other split options'}).click();await review.getByRole('button',{name:'Equally',exact:true}).click();
  await review.getByRole('button',{name:'Confirm expense'}).click();
  await expect(question(page)).toContainText('The receipt stays in the inbox.');
  await question(page).getByRole('button',{name:'One payment: save and compare'}).click();
  await expect(sheet(page)).toBeVisible();await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(sheet(page).getByRole('row',{name:/Receipt/})).toHaveText(/different.*No receipt.*With receipt/s);
  await sheet(page).getByRole('button',{name:'One payment: merge'}).click();
  // The same amount, payer and split: the one with the receipt is suggested.
  await expect(sheet(page).getByRole('radio',{name:/Trattoria/})).toBeChecked();
  await expect(sheet(page).getByLabel('Notes of both')).toHaveValue('With the neighbours');
  await sheet(page).getByLabel('Notes of both').fill('With the neighbours, inside');
  await sheet(page).getByRole('button',{name:'Continue'}).click();
  await expect(sheet(page).locator('.twice-result')).toHaveText(/Stays.*Trattoria.*Is voided.*Dinner/s);
  // Alex paid 87.40 twice on paper and shares half of it.
  await expect(sheet(page).locator('.twice-balances')).toHaveText(/Cedar.*Now: gets €87\.40.*Then: gets €43\.70.*Elm.*Now: owes €87\.40.*Then: owes €43\.70/s);
  await sheet(page).getByRole('button',{name:'Merge the two'}).click();
  await expect(sheet(page)).toHaveCount(0);await expect(card(page)).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Expenses',exact:true})).toBeFocused();
  await expect.poll(()=>statuses(world).map(([,status])=>status)).toEqual(['void','posted']);
  const kept=world.get().expenses[1];
  expect(kept).toMatchObject({title:'Trattoria',notes:'With the neighbours, inside',receiptIds:['r1'],total:8740,version:2});
  expect(world.answers()).toHaveLength(1);
  // No step back in history is left over from the sheets.
  await expect(page).toHaveURL(/\/spend$/);
 });
});

test('three equal expenses are asked about one by one, and the keyboard is enough',async({page,world})=>{
 world.own(cost('a','Dinner'));world.own(cost('b','Pizzeria'));world.own(cost('c','Pizza'));
 await world.open('today');
 await page.getByRole('button',{name:/Some expenses look alike/}).press('Enter');
 await expect(card(page).getByRole('button')).toHaveCount(3);
 await card(page).getByRole('button',{name:/Dinner · Pizza /}).press('Enter');
 await sheet(page).getByRole('button',{name:'Two payments: keep both'}).press('Enter');
 await expect(sheet(page)).toHaveCount(0);await expect(card(page).getByRole('button')).toHaveCount(2);
 await card(page).getByRole('button',{name:/Dinner · Pizzeria/}).press('Enter');
 await sheet(page).getByRole('button',{name:'One payment: keep only the right one'}).press('Enter');
 await expect(sheet(page).getByRole('heading',{name:'Please check'})).toBeFocused();
 await sheet(page).getByRole('button',{name:'Back',exact:true}).press('Enter');
 await expect(sheet(page).getByRole('heading',{name:'What is right?'})).toBeFocused();
 await page.keyboard.press('Tab');await page.keyboard.press('Tab');
 await expect(sheet(page).getByRole('button',{name:'One payment: keep only the left one'})).toBeFocused();
 await page.keyboard.press('Enter');
 await sheet(page).getByRole('button',{name:'Void “Pizzeria”'}).press('Enter');
 await expect(card(page)).toHaveCount(0);
 await expect.poll(()=>statuses(world)).toEqual([['a','posted'],['b','void'],['c','posted']]);
});

test.describe('without a connection',()=>{
 test('an answer is shown at once, survives a reload and is sent once',async({page,world})=>{
  world.other('expense',cost('dinner','Dinner'));await world.open();await world.offline();
  // The other one is only on this device so far.
  await add(page);await question(page).getByRole('button',{name:'One payment: save and compare'}).click();
  await expect(sheet(page).getByRole('row',{name:/Entered by/})).toHaveText(/Someone else.*You/s);
  await sheet(page).getByRole('button',{name:'One payment: keep only the left one'}).click();
  await sheet(page).getByRole('button',{name:'Void “Pizzeria”'}).click();
  await expect(card(page)).toHaveCount(0);await expect(page.getByRole('button',{name:'Show voided expenses (1)'})).toBeVisible();
  await settled(page);await page.reload();await expect(page.getByRole('button',{name:'Show voided expenses (1)'})).toBeVisible();await expect(card(page)).toHaveCount(0);
  expect(world.state.sent).toEqual([]);
  await world.online();
  await expect.poll(()=>statuses(world).map(([,status])=>status)).toEqual(['posted','void']);
  expect(world.state.sent.map(c=>[c.action,c.pair?.answer])).toEqual([['save',undefined],['resolve','one']]);
  await world.refresh();expect(world.state.sent).toHaveLength(2);
 });
 test('a pair on a device that was started offline can be answered by whoever entered one of them',async({page,world})=>{
  world.other('expense',cost('dinner','Dinner'));world.own(cost('mine','Pizzeria'));
  await world.open();await expect(card(page)).toBeVisible();await world.offline();await settled(page);await page.reload();
  await card(page).getByRole('button').click();
  await expect(sheet(page).getByRole('row',{name:/Entered by/})).toHaveText(/Someone else.*You/s);
  await sheet(page).getByRole('button',{name:'Two payments: keep both'}).click();await expect(card(page)).toHaveCount(0);
  await world.online();await expect.poll(()=>world.get().notDuplicates?.length).toBe(1);
  expect(world.get().expenses.map(e=>e.version)).toEqual([1,1]);
 });
 test('an answer that comes too late is refused as a whole, explained, and the question returns',async({page,world})=>{
  world.other('expense',cost('dinner','Dinner'));world.own(cost('mine','Pizzeria',{notes:'Card'}));
  await world.open();await world.offline();
  await card(page).getByRole('button').click();await sheet(page).getByRole('button',{name:'One payment: keep only the left one'}).click();
  await sheet(page).getByRole('button',{name:'Void “Pizzeria”'}).click();await expect(card(page)).toHaveCount(0);
  world.other('expense',{...sent(world.find('dinner')),title:'Dinner at the lake'});
  await world.online();
  await expect(page.getByText('Some offline changes could not be applied.')).toBeVisible();
  await expect(card(page).getByRole('button',{name:/Dinner at the lake · Pizzeria/})).toBeVisible();
  expect(statuses(world)).toEqual([['dinner','posted'],['mine','posted']]);
  await world.open('people');
  const refused=page.locator('.conflict');
  await expect(refused).toHaveText(/answer about two similar expenses was not saved.*One of the two expenses changed.*one payment, keep only one.*To keep.*Dinner at the lake.*To void.*Pizzeria/s);
  await expect(refused.getByRole('button',{name:'Retry unchanged'})).toHaveCount(0);
  page.once('dialog',d=>d.accept());await refused.getByRole('button',{name:'Discard my answer'}).click();
  await expect(refused).toHaveCount(0);await expect(page.getByText('All synced')).toBeVisible();
  await world.open();await expect(card(page).getByRole('button')).toHaveCount(1);
 });
 test('an edit made on top of a merge that is refused can be sent again, without the receipt it never got',async({page,world})=>{
  world.scan('r1');world.own(cost('typed','Dinner'));world.own(cost('paper','Trattoria',{receiptIds:['r1']}));
  await world.open();await world.offline();
  await card(page).getByRole('button').click();await sheet(page).getByRole('button',{name:'One payment: merge'}).click();
  await sheet(page).getByRole('radio',{name:/Dinner/}).check();await sheet(page).getByRole('button',{name:'Continue'}).click();
  await sheet(page).getByRole('button',{name:'Merge the two'}).click();await expect(sheet(page)).toHaveCount(0);
  await page.getByRole('button',{name:'Open Dinner'}).click();const dialog=page.getByRole('dialog');
  await dialog.getByRole('button',{name:'Edit',exact:true}).click();await dialog.getByLabel('What was it?').fill('Supper');await dialog.getByRole('button',{name:'Save changes'}).click();
  await expect(dialog).toHaveCount(0);
  world.other('expense',{...sent(world.find('paper')),title:'Trattoria al Lago'});await world.online();
  await expect(page.getByText('Some offline changes could not be applied.')).toBeVisible();
  await world.open('people');const refused=page.locator('.conflict');await expect(refused).toHaveCount(2);page.on('dialog',d=>void d.accept());
  await refused.filter({hasText:'two similar expenses'}).getByRole('button',{name:'Discard my answer'}).click();await expect(refused).toHaveCount(1);
  await refused.getByText('Compare and resubmit expense',{exact:true}).click();await refused.getByRole('button',{name:'Submit reviewed expense'}).click();
  await expect.poll(()=>world.find('typed').title).toBe('Supper');await expect(refused).toHaveCount(0);
  expect(world.find('typed').receiptIds).toEqual([]);expect(world.find('paper')).toMatchObject({status:'posted',receiptIds:['r1']});
 });
 test('an answer refused for another reason can be sent again unchanged',async({page,world})=>{
  world.other('expense',cost('dinner','Dinner'));world.own(cost('mine','Pizzeria'));
  const archive=(archived:boolean)=>world.write(trip=>{trip.archived=archived;});
  await world.open();await world.offline();
  await card(page).getByRole('button').click();await sheet(page).getByRole('button',{name:'Two payments: keep both'}).click();
  archive(true);await world.online();await expect(card(page)).toHaveCount(0);
  await world.open('people');const refused=page.locator('.conflict');
  await expect(refused).toContainText('This trip is archived');await expect(refused.getByRole('button',{name:'Retry unchanged'})).toHaveCount(0);
  archive(false);await settled(page);await page.reload();
  await refused.getByRole('button',{name:'Retry unchanged'}).click();await expect(refused).toHaveCount(0);
  await expect.poll(()=>world.get().notDuplicates?.length).toBe(1);
  expect(new Set(world.answers().map(c=>c.mutationId)).size).toBe(1);
 });
});

test.describe('on a shared device',()=>{
 test.use({trusted:false});
 test('an answer needs a connection, fails with everything filled in, and is the same change when tried again',async({page,world})=>{
  world.own(cost('a','Dinner',{notes:'Card'}));world.own(cost('b','Pizzeria',{notes:'Cash tip'}));
  await world.open();await card(page).getByRole('button').click();
  await sheet(page).getByRole('button',{name:'One payment: merge'}).click();
  await expect(sheet(page).getByLabel('Notes of both')).toHaveValue('Card\nCash tip');
  await sheet(page).getByLabel('Notes of both').fill('Both notes');await sheet(page).getByRole('button',{name:'Continue'}).click();
  const merge=sheet(page).getByRole('button',{name:'Merge the two'});
  world.state.offline=true;await merge.click();
  await expect(sheet(page).getByRole('alert')).toBeVisible();await expect(merge).toBeEnabled();
   // Now the server gets it, but its reply is lost.
  world.state.offline=false;world.state.loseAnswer=true;await merge.click();
  await expect.poll(()=>world.answers().length).toBe(1);await expect(sheet(page).getByRole('alert')).toBeVisible();
  await merge.click();
  await expect(sheet(page)).toHaveCount(0);
  expect(world.get().expenses).toMatchObject([{status:'posted',notes:'Both notes',version:2},{status:'void',version:2}]);
  expect(new Set(world.answers().map(c=>c.mutationId)).size).toBe(1);
 });
 for(const answer of [undefined,'Two payments: save','One payment: save and compare'])test(`an expense whose reply was lost is not asked about itself (${answer??'not asked before'})`,async({page,world})=>{
  if(answer)world.other('expense',cost('dinner','Dinner'));
  await world.open();
  // The server gets it, the device does not know, and the next refresh brings it.
  world.state.loseAnswer=true;const form=await add(page);
  if(answer)await question(page).getByRole('button',{name:answer}).click();
  await expect(form.getByRole('alert')).toBeVisible();await world.refresh();
  await expect(page.getByRole('button',{name:'Open Pizzeria',includeHidden:true})).toHaveCount(1);
  if(answer?.startsWith('One')){
   await expect(question(page).getByRole('listitem')).toHaveCount(1);await expect(question(page)).toContainText('Dinner');
   await question(page).getByRole('button',{name:answer}).click();await expect(sheet(page).getByRole('row',{name:/What it was/})).toHaveText(/Dinner.*Pizzeria/s);
  }else{await expect(question(page)).toHaveCount(0);await form.getByRole('button',{name:'Save expense'}).click();}
  await expect(form).toHaveCount(0);
  expect(world.state.sent).toHaveLength(2);expect(world.state.sent[1]).toEqual(world.state.sent[0]);
  expect(world.get().expenses).toHaveLength(answer?2:1);
 });
 test('an expense whose reply was lost is saved as it was, also when a similar one has come in since',async({page,world})=>{
  await world.open();world.state.loseAnswer=true;const form=await add(page);await expect(form.getByRole('alert')).toBeVisible();
  world.other('expense',cost('dinner','Dinner'));await world.refresh();await expect(page.getByRole('button',{name:'Open Dinner',includeHidden:true})).toHaveCount(1);
  await form.getByRole('button',{name:'Save expense'}).click();await expect(form).toHaveCount(0);
  expect(world.state.sent[1]).toEqual(world.state.sent[0]);await expect(card(page).getByRole('button')).toHaveCount(1);
 });
 test('an answer the server does not know is refused in words',async({page,world})=>{
  world.own(cost('a','Dinner'));world.own(cost('b','Pizzeria'));await world.open();await card(page).getByRole('button').click();
  // What v0.23.0 says after a rollback.
  world.state.refuse=JSON.stringify([{code:'invalid_value',values:['save','delete'],path:['action'],message:'Invalid option: expected one of "save"|"delete"'}],null,2);
  await sheet(page).getByRole('button',{name:'Two payments: keep both'}).click();
  await expect(sheet(page).getByRole('alert')).toHaveText('The server cannot take this answer right now. Please try again later.');
 });
 test('an answer to something that has just changed is refused, and both are shown again',async({page,world})=>{
  world.own(cost('a','Dinner'));world.own(cost('b','Pizzeria'));
  await world.open();await card(page).getByRole('button').click();
  await sheet(page).getByRole('button',{name:'One payment: keep only the left one'}).click();
  world.other('expense',{...sent(world.find('b')),title:'Pizza with a view'});
  await sheet(page).getByRole('button',{name:'Void “Pizzeria”'}).click();
  await expect(sheet(page).getByText('One of the two has just changed.')).toBeVisible();
  await expect(sheet(page).getByRole('row',{name:/What it was/})).toContainText('Pizza with a view');
  expect(statuses(world)).toEqual([['a','posted'],['b','posted']]);
 });
 test('leaving the trip while it is being saved opens no comparison there',async({page,world})=>{
  world.other('expense',cost('dinner','Dinner'));await world.open();await add(page);
  let release=()=>{};world.state.hold=new Promise(done=>{release=done;});
  await question(page).getByRole('button',{name:'One payment: save and compare'}).click();
  await expect.poll(()=>world.state.sent.length).toBe(1);
  await page.evaluate(()=>{history.pushState(null,'','/trips');window.dispatchEvent(new PopStateEvent('popstate'));});
  await expect(page.getByRole('region',{name:'Your trips'})).toBeVisible();
  release();await expect.poll(()=>world.get().expenses.length).toBe(2);await page.waitForTimeout(300);
  await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.getByRole('region',{name:'Your trips'})).toBeVisible();
 });
});

test('an open comparison follows what others do',async({page,world})=>{
 world.own(cost('a','Dinner'));world.own(cost('b','Pizzeria'));
 await world.open();await card(page).getByRole('button').click();
 await sheet(page).getByRole('button',{name:'One payment: keep only the left one'}).click();
 world.other('expense',{...sent(world.find('b')),notes:'Tip included'});await world.refresh();
 await expect(sheet(page).getByText('One of the two has just changed.')).toBeVisible();
 await expect(sheet(page).getByRole('row',{name:/Notes/})).toContainText('Tip included');
 // Somebody else has decided meanwhile.
 world.other('expense',{...sent(world.find('b')),status:'void'});await world.refresh();
 await expect(sheet(page)).toHaveCount(0);await expect(page.getByRole('status').filter({hasText:'nothing left to choose'})).toBeVisible();
 await page.getByRole('button',{name:'Hide this note'}).click();await expect(page.getByText('nothing left to choose')).toHaveCount(0);
 expect(world.state.sent).toEqual([]);
});

test.describe('who is asked',()=>{
 const seed=(world:World)=>{world.other('expense',cost('theirs','Dinner',{notes:'Card'}));world.own(cost('mine','Pizzeria'));world.other('expense',cost('x','Boat',{},5000));world.other('expense',cost('y','Boat trip',{},5000));};
 test('a member answers only what they may, and is told why the rest is missing',async({page,world})=>{
  seed(world);await world.open();
  // The two boats are somebody else's.
  await expect(card(page).getByRole('button')).toHaveCount(1);await card(page).getByRole('button').click();
  await expect(sheet(page).locator('.twice-choice')).toHaveText([/Two payments: keep both/,/keep only the left one/]);
  await expect(sheet(page)).toContainText('Some answers are missing here');
 });
 test('a receipt that goes back is explained by what this person can do about it',async({page,world})=>{
  world.scan('r1');world.other('expense',cost('theirs','Dinner'));world.own(cost('mine','Trattoria',{receiptIds:['r1']}));
  await world.open();await card(page).getByRole('button').click();await sheet(page).getByRole('button',{name:'One payment: keep only the left one'}).click();
  const note=sheet(page).locator('.notice');
  await expect(note).toContainText('Once it is discarded, this expense can no longer be restored.');await expect(note).toContainText('An organizer can merge the two instead');await expect(note).not.toContainText('If you merge');
 });
 test.describe('an organizer',()=>{
  test.use({role:'organizer'});
  test('is reminded that merging keeps the receipt, unless there would be too many',async({page,world})=>{
   world.scan('r1');world.other('expense',cost('theirs','Dinner'));world.own(cost('mine','Trattoria',{receiptIds:['r1']}));
   const note=sheet(page).locator('.notice'),look=async()=>{await card(page).getByRole('button').click();await sheet(page).getByRole('button',{name:'One payment: keep only the left one'}).click();};
   await world.open();await look();await expect(note).toContainText('If you merge instead, the receipt is kept.');await page.keyboard.press('Escape');
   world.write(trip=>{for(const [i,id] of ['theirs','mine'].entries())trip.expenses.find(e=>e.id===id)!.receiptIds=Array.from({length:6},(_,n)=>`r${i}-${n}`);});
   await world.refresh();await look();await expect(note).toContainText('Discard it there');await expect(note).not.toContainText('merge');
  });
  test('answers everything, also when nothing would be gained by merging or there are too many receipts',async({page,world})=>{
   seed(world);await world.open();await expect(card(page).getByRole('button')).toHaveCount(2);
   await card(page).getByRole('button',{name:/Boat/}).click();await expect(sheet(page).locator('.twice-choice')).toHaveCount(3);await page.keyboard.press('Escape');
   world.write(trip=>{for(const [i,id] of ['theirs','mine'].entries())trip.expenses.find(e=>e.id===id)!.receiptIds=Array.from({length:6},(_,n)=>`r${i}-${n}`);});
   await world.refresh();await card(page).getByRole('button',{name:/Dinner/}).click();
   await expect(sheet(page).getByRole('button',{name:'One payment: merge'})).toBeDisabled();await expect(sheet(page)).toContainText('more than 10 receipts');
  });
 });
 test.describe('a viewer',()=>{
  test.use({role:'viewer'});
  test('is not asked, and neither is anybody on an archived trip',async({page,world})=>{
   for(const id of ['a','b'])world.other('expense',cost(id,`Dinner ${id}`));
   await world.open();await expect(page.getByRole('button',{name:'Open Dinner a'})).toBeVisible();await expect(card(page)).toHaveCount(0);
   await world.open('today');await expect(page.getByText(/look alike/)).toHaveCount(0);
   world.store.db.prepare("UPDATE memberships SET role='organizer'").run();await settled(page);await page.reload();await expect(page.getByText(/look alike/)).toBeVisible();
   world.write(trip=>{trip.archived=true;});await settled(page);await page.reload();await expect(page.getByText(/This trip is archived/)).toBeVisible();await expect(page.getByText(/look alike/)).toHaveCount(0);
  });
 });
});

test('money that would move is chosen on purpose, and long notes are stopped before they are sent',async({page,world})=>{
 world.own(cost('a','Dinner',{notes:'x'.repeat(1200)}));world.own(cost('b','Pizzeria',{payer:'elm',notes:'y'.repeat(1200)}));
 await world.open();await card(page).getByRole('button').click();
 await expect(sheet(page).getByRole('row',{name:/Paid by/})).toHaveText(/different.*Cedar.*Elm/s);
 await sheet(page).getByRole('button',{name:'One payment: merge'}).click();
 const next=sheet(page).getByRole('button',{name:'Continue'});
 await expect(sheet(page).getByRole('radio',{checked:true})).toHaveCount(0);await expect(next).toBeDisabled();
 await sheet(page).getByRole('radio',{name:/Pizzeria/}).check();
 await expect(sheet(page).getByRole('alert')).toContainText('401 characters too many');await expect(next).toBeDisabled();
 await sheet(page).getByLabel('Notes of both').fill('Short');await next.click();
 await sheet(page).getByRole('button',{name:'Merge the two'}).click();
 await expect.poll(()=>world.get().expenses.map(e=>[e.status,e.payers[0].familyId,e.notes.length])).toEqual([['void','cedar',1200],['posted','elm',5]]);
});

test('a stay whose cost took over a receipt keeps it, and the rest of the stay can be edited',async({page,world})=>{
 world.scan('r1');world.other('expense',cost('typed','Cabin',{category:'stay'}));
 world.other('stay',{id:'cabin',name:'Cabin',from:'2026-03-02',to:'2026-03-04',guests:[],schedule:[],expenseId:'typed'});
 world.own(cost('paper','Cabin bill',{receiptIds:['r1'],category:'stay'}));
 const [typed,paper]=[world.find('typed'),world.find('paper')];
 world.other('expense',sent(typed),{action:'resolve',expectedVersion:1,pair:{answer:'merge',id:'paper',version:paper.version}});
 await world.open('plan/2026-03-02');
 await page.getByRole('button',{name:'Edit Cabin'}).first().click();
 const form=page.getByRole('dialog');await expect(form).toContainText('Booking cost: €87.40');await expect(form.getByLabel(/^Booking cost/)).toHaveCount(0);
 await form.getByLabel('Address').fill('Lake road 1');await form.getByRole('button',{name:'Save changes'}).click();
 await expect(form).toHaveCount(0);await expect.poll(()=>world.get().stays![0].address).toBe('Lake road 1');
 expect(world.state.sent.at(-1)!.value).not.toHaveProperty('bookingExpense');
 expect(world.get().stays![0].expenseId).toBe('typed');expect(world.find('typed')).toMatchObject({receiptIds:['r1'],version:2});
});

for(const answer of ['one','merge'] as const)for(const mode of ['equal','shares'] as const)test(`editing a stay leaves the cost it got from "${answer}" alone when others share it too (${mode})`,async({page,world})=>{
 world.other('expense',cost('own','Cabin',{category:'stay',notes:'Two nights'}));world.other('stay',{id:'cabin',name:'Cabin',from:'2026-03-02',to:'2026-03-04',guests:[{id:'ana',weight:1}],schedule:[],expenseId:'own'});
 const hotel=cost('hotel','Hotel',{category:'stay'});Object.assign(hotel.lines[0].splits[0],{mode});world.own(hotel);
 world.other('expense',sent(world.find('hotel')),{action:'resolve',expectedVersion:1,pair:{answer,id:'own',version:1}});
 const before=world.find('hotel');expect(world.get().stays![0].expenseId).toBe('hotel');
 await world.open('plan/2026-03-02');
 await page.getByRole('button',{name:'Edit Cabin'}).first().click();const form=page.getByRole('dialog');
 await form.getByLabel('Address').fill('Lake road 1');await form.getByLabel('Name',{exact:true}).fill('Cabin by the lake');await form.getByRole('button',{name:'Save changes'}).click();
 await expect(form).toHaveCount(0);await expect.poll(()=>world.get().stays![0]).toMatchObject({address:'Lake road 1',name:'Cabin by the lake',expenseId:'hotel'});
 expect(world.find('hotel')).toEqual(before);
});
test.describe('a stay whose guests share its cost',()=>{
 test.use({role:'organizer'});
 test('sends the cost only when it changes, and only what changed',async({page,world})=>{
  world.other('expense',cost('hotel','Hotel',{category:'stay'}));
  world.other('stay',{id:'cabin',name:'Cabin',from:'2026-03-02',to:'2026-03-04',guests:[{id:'ana',weight:1},{id:'ben',weight:1}],schedule:[],expenseId:'hotel'});
  const before=world.find('hotel');await world.open('plan/2026-03-02');
  const edit=async(label:string,value:string,name='Cabin')=>{
   await page.getByRole('button',{name:`Edit ${name}`,exact:true}).first().click();const form=page.getByRole('dialog');
   await form.getByLabel(label).fill(value);await form.getByRole('button',{name:'Save changes'}).click();await expect(form).toHaveCount(0);
  };
  await edit('Address','Lake road 1');await expect.poll(()=>world.get().stays![0].address).toBe('Lake road 1');expect(world.find('hotel')).toEqual(before);
  await edit('Booking cost','90');await expect.poll(()=>world.find('hotel')).toMatchObject({total:9000,title:'Hotel',date:'2026-03-03',version:2});
  await edit('First night','2026-03-03');await expect.poll(()=>world.get().stays![0].from).toBe('2026-03-03');
  expect(world.find('hotel')).toMatchObject({total:9000,title:'Hotel',date:'2026-03-03',version:3});
 });
});

// Every state in both languages at both sizes: nothing cut off, no axe finding in light or dark.
const words={
 en:{add:'Add expense',amount:'Amount in EUR',title:'What was it?',date:'Date',save:'Save expense',two:'One payment or two?',card:'Entered twice?',merge:'One payment: merge',next:'Continue',left:'One payment: keep only the left one',right:'One payment: keep only the right one',keep:'Two payments: keep both',back:'Back',changed:'has just changed',money:'€174.80'},
 de:{add:'Ausgabe hinzufügen',amount:'Betrag in EUR',title:'Wofür war das?',date:'Datum',save:'Ausgabe speichern',two:'Eine Zahlung oder zwei?',card:'Zweimal eingetragen?',merge:'Eine Zahlung: zusammenführen',next:'Weiter',left:'Eine Zahlung: nur die linke behalten',right:'Eine Zahlung: nur die rechte behalten',keep:'Zwei Zahlungen: beide behalten',back:'Zurück',changed:'hat sich gerade geändert',money:'174,80 €'},
};
for(const language of ['en','de'] as const)for(const [size,viewport] of [['phone',{width:375,height:667}],['desktop',{width:1366,height:900}]] as const)test.describe(`${language} ${size}`,()=>{
 test.use({viewport,role:'organizer',locale:language==='de'?'de-DE':'en-GB'});
 test('every state fits and is readable',async({page,world})=>{
  test.setTimeout(90_000);
  const w=words[language],long='Abendessen im Restaurant am Seeufer mit der ganzen Gruppe';let step=0;
  const look=async(name:string,scope:string)=>{
   expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth),name).toBeLessThanOrEqual(0);
   const area=page.locator(scope).first();
   expect(await area.evaluate(el=>el.scrollWidth-el.clientWidth),name).toBeLessThanOrEqual(0);
   expect(await area.locator('button:visible,label:has(input[type=radio])').evaluateAll(all=>all.filter(b=>b.getBoundingClientRect().height<44||b.getBoundingClientRect().right>innerWidth).map(b=>b.textContent)),name).toEqual([]);
   for(const colorScheme of ['dark','light'] as const){
    await page.emulateMedia({colorScheme});
    expect((await new AxeBuilder({page}).include(scope).analyze()).violations.map(v=>[name,colorScheme,v.id,v.nodes.map(n=>n.target)])).toEqual([]);
   }
   if(!process.env.SHOT_DIR)return;
   mkdirSync(process.env.SHOT_DIR,{recursive:true});const path=join(process.env.SHOT_DIR,`${language}-${size}-${String(++step).padStart(2,'0')}-${name}.png`);
   // The whole sheet at once, however long it is.
   if(await page.locator('.modal').count()){await page.setViewportSize({...viewport,height:1700});await page.locator('.modal').screenshot({path});await page.setViewportSize(viewport);}
   else await page.screenshot({path});
  };
  world.scan('r1');
  world.other('trip',{id:world.id,rates:{GBP:1.25}},{expectedVersion:world.get().version});
  world.other('event',{id:'pizza',title:'Pizza am Hafen',date:'2026-03-03',time:'',kind:'dinner',owner:'',notes:'',participants:[{id:'ana',weight:1},{id:'ben',weight:1}]});
  world.other('expense',cost('a',long,{notes:'Mit Trinkgeld, Kartenzahlung',paid:{currency:'GBP',total:6992,rate:1.25}}));
  world.other('stay',{id:'cabin',name:'Cabin',from:'2026-03-02',to:'2026-03-04',guests:[],schedule:[],expenseId:'a'});
  await world.open();
  await page.getByRole('button',{name:w.add}).first().click();
  const form=page.locator('#quick-expense');await form.getByLabel(w.amount).fill('87.40');await form.getByLabel(w.title).fill('Pizzeria');await form.getByLabel(w.date,{exact:true}).fill('2026-03-03');
  await form.getByRole('button',{name:w.save}).click();
  await expect(page.locator('.twice-question')).toBeVisible();await look('question','.twice-question');
  await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);

  world.own(cost('b','Pizzeria Seeblick',{payer:'elm',notes:'Bar bezahlt',receiptIds:['r1']}));
  for(const [i,title] of ['Taxi','Boot','Eis'].entries())for(const id of ['x','y'])world.other('expense',cost(`${id}${i}`,`${title} ${id}`,{date:'2026-03-05'},1000+i));
  await world.open('today');await expect(page.locator('.twice-today')).toBeVisible();await look('today','.twice-today');
  await page.locator('.twice-today').click();await expect(page.getByRole('region',{name:w.card}).locator('.list-row')).toHaveCount(3);
  await page.locator('.twice-card').scrollIntoViewIfNeeded();await look('card','.twice-card');
  await page.locator('.twice-card').getByRole('button',{name:/Pizzeria|1/}).last().click();
  const open=()=>page.locator('.twice-card').getByRole('button',{name:/Pizzeria Seeblick/}).click();
  await open();const dialog=page.getByRole('dialog',{name:w.two});
  await expect(dialog).toBeVisible();await look('compare','.modal');
  await dialog.getByRole('button',{name:w.merge}).click();await look('merge-open','.modal');
  await dialog.getByRole('radio').first().check();await look('merge-chosen','.modal');
  await dialog.getByRole('button',{name:w.next}).click();await look('confirm-merge','.modal');
  await dialog.getByRole('button',{name:w.back,exact:true}).click();await dialog.getByRole('button',{name:w.back,exact:true}).click();
  await dialog.getByRole('button',{name:w.left}).click();await look('confirm-receipt','.modal');
  await dialog.getByRole('button',{name:w.back,exact:true}).click();
  await dialog.getByRole('button',{name:w.right}).click();await look('confirm-stay','.modal');
  world.other('expense',{...sent(world.find('a')),notes:'Ohne Trinkgeld'});await world.refresh();
  await expect(dialog.getByText(w.changed)).toBeVisible();await look('changed','.modal');
  world.other('expense',{...sent(world.find('a')),status:'void'});await world.refresh();
  await expect(dialog).toHaveCount(0);await look('settled','.notice');
  // A refused answer under Sync & history.
  world.other('expense',{...sent(world.find('a')),status:'posted'});await world.refresh();await expect(page.locator('.twice-card').getByRole('button',{name:/Pizzeria Seeblick/})).toBeVisible();
  await world.offline();await open();await dialog.getByRole('button',{name:w.merge}).click();await dialog.getByRole('radio').last().check();await dialog.getByRole('button',{name:w.next}).click();
  await dialog.locator('.sheet-actions .btn-primary').click();await expect(dialog).toHaveCount(0);
  world.other('expense',{...sent(world.find('a')),title:'Essen'});await world.online();await expect(page.locator('.notice').first()).toBeVisible();
  await world.open('people');await expect(page.locator('.conflict')).toBeVisible();await page.locator('.conflict').scrollIntoViewIfNeeded();await look('refused','.conflict');
 });
 test('a receipt, a voided expense and a failed answer',async({page,world})=>{
  test.setTimeout(60_000);
  const w=words[language],shot=async(name:string)=>{
   expect(await page.locator('.modal').evaluate(el=>el.scrollWidth-el.clientWidth),name).toBeLessThanOrEqual(0);
   expect((await new AxeBuilder({page}).include('.twice-question,.twice-sheet').analyze()).violations.map(v=>[name,v.id,v.nodes.map(n=>n.target)])).toEqual([]);
   if(process.env.SHOT_DIR){mkdirSync(process.env.SHOT_DIR,{recursive:true});await page.screenshot({path:join(process.env.SHOT_DIR,`${language}-${size}-${name}.png`)});}
  };
  world.scan('r1');world.other('expense',cost('a','Abendessen'));world.other('expense',cost('b','Trattoria'));
  world.other('expense',{...sent(world.find('b')),status:'void'});
  await world.open();
  await page.locator('.receipt-row .btn').first().click();const review=page.locator('.receipt-modal');
  await review.locator('select').first().selectOption({label:'Cedar'});await review.locator('.receipt-target button').first().click();await review.locator('.receipt-actions .btn-primary').click();
  await expect(page.locator('.twice-question')).toBeVisible();await shot('20-receipt');
  await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('.expense-list > .text-button').click();await page.locator('.voided').click();await page.locator('.sheet-actions .btn-primary').click();
  await expect(page.locator('.twice-question')).toBeVisible();await shot('21-restore');
  await page.locator('.twice-choice').nth(1).click();await expect(page.getByRole('dialog',{name:w.two})).toBeVisible();
  await page.getByRole('button',{name:w.left}).click();
  await page.evaluate(async()=>{const path='/apps/web/src/offline.ts',{localDb}=await import(path);localDb.outbox.add=()=>Promise.reject(new DOMException('full','QuotaExceededError'));});
  await page.locator('.twice-sheet .btn-primary').click();await expect(page.locator('.twice-sheet [role=alert]')).toBeVisible();
  await page.locator('.modal').evaluate(el=>el.scrollTo(0,0));await shot('22-failed');
  await expect(page.locator('.twice-sheet .btn-primary')).toBeEnabled();
 });
});
