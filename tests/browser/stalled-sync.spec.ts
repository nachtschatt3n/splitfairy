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
import type {Command} from '../../packages/domain/src/model.js';

// The app against the real server code, on connections that fail in ways an aborted request does not show:
// requests that never get an answer, a session that ended, and trips that are not open.
const owner={id:'owner',name:'Olive Owner',email:'owner@example.invalid',admin:true};
const friend={id:'friend',name:'Fritz Friend',email:'friend@example.invalid',admin:false};
const cookie=(id:string)=>createHash('sha256').update(id).digest('hex');
const names=['Lake week','City days','Ski trip'] as const;

async function setup(page:Page,dataDir:string){
 const store=new Store(new DatabaseSync(':memory:'));
 for(const user of [owner,friend]){store.addUser(user);store.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(cookie(user.id),user.id,Date.now()+6_000_000);}
 const app=await createApp({store,dataDir,adminEmail:owner.email,secret:'synthetic test configuration only',startWorker:false,sendMail:async()=>{}});
 const ids=Object.fromEntries(names.map((name,i)=>{
  const id=store.createTrip(owner,name,`2026-0${i+5}-01`,`2026-0${i+5}-08`,undefined,false,'EUR').id;
  store.db.prepare('INSERT INTO memberships(trip_id,email,role) VALUES(?,?,?)').run(id,friend.email,'organizer');
  return [name,id];
 })) as Record<typeof names[number],string>;
 const state={hang:(_path:string)=>false,offline:false,session:'owner' as string|null,signInAs:owner as typeof owner&{language?:'de'},sent:[] as {trip:string;command:Command}[],busy:0,most:0};
 let release=()=>{},gate=new Promise<void>(done=>{release=done;});
 await page.addInitScript(user=>{if(!sessionStorage.getItem('seeded')){sessionStorage.setItem('seeded','yes');localStorage.setItem('splitfairy-personal-device',user);}},owner.id);
 await page.route('**/api/v1/**',async route=>{
  const request=route.request(),url=new URL(request.url()),body=request.postData(),path=url.pathname.replace('/api/v1','');
  if(state.offline)return route.abort('internetdisconnected');
  // The request leaves, and nothing ever comes back. The app has to give up by itself.
  if(state.hang(path)){await gate;if(state.hang(path))return route.abort('timedout').catch(()=>{});}
  if(path.endsWith('/events'))return route.fulfill({status:204}).catch(()=>{});
  if(path==='/auth/verify'){state.session=state.signInAs.id;return route.fulfill({json:state.signInAs});}
  const command=path.endsWith('/commands');
  if(command){state.sent.push({trip:path.split('/')[2],command:request.postDataJSON()});state.most=Math.max(state.most,++state.busy);}
  const account=request.headers()['x-splitfairy-account'];
  const reply=await app.inject({method:request.method() as 'GET',url:url.pathname+url.search,
   headers:{...(state.session?{cookie:`splitfairy_session=${state.session}`}:{}),...(body?{'content-type':'application/json'}:{}),...(account?{'x-splitfairy-account':account}:{})},...(body?{payload:body}:{})});
  if(command){await new Promise(done=>setTimeout(done,50));state.busy--;}
  await route.fulfill({status:reply.statusCode,contentType:'application/json',body:reply.payload}).catch(()=>{});
 });
 const signal=(name:'online'|'offline')=>page.evaluate(event=>{window.dispatchEvent(new Event(event));},name);
 const stall=(which:(path:string)=>boolean=()=>true)=>{gate=new Promise(done=>{release=done;});state.hang=which;};
 const answerAgain=()=>{state.hang=()=>false;release();};
 const unsent=()=>page.evaluate(user=>new Promise<string[]>((done,failed)=>{
  const open=indexedDB.open(`splitfairy-user-${user}`);open.onerror=()=>failed(open.error);
  open.onsuccess=()=>{const db=open.result,rows=db.transaction('outbox').objectStore('outbox').getAll();rows.onsuccess=()=>{db.close();done(rows.result.map(row=>row.state));};};
 }),owner.id);
 const families=(name:typeof names[number])=>store.getTrip(owner,ids[name]).families.map(f=>f.name);
 return {app,store,ids,state,stall,answerAgain,unsent,families,
  offline:async()=>{state.offline=true;await signal('offline');},online:async()=>{state.offline=false;await signal('online');}};
}
type World=Awaited<ReturnType<typeof setup>>;
const test=base.extend<{world:World}>({world:async({page},use)=>{
 const dataDir=mkdtempSync(join(tmpdir(),'sf-stall-')),world=await setup(page,dataDir);
 await use(world);
 world.answerAgain();
 await page.unrouteAll({behavior:'ignoreErrors'});
 await world.app.close();world.store.db.close();rmSync(dataDir,{recursive:true});
}});
test.describe.configure({mode:'parallel'});

const sync=(page:Page)=>page.locator('.sync-indicator');
const here=(page:Page,name:string)=>page.getByText(`Here's what's happening in ${name}.`);
const card=(page:Page,name:string)=>page.locator('.trip-card',{hasText:name});
const toList=(page:Page)=>page.getByRole('button',{name:/Switch trip, current/}).first().click();
async function open(page:Page,world:World,name:typeof names[number]='Lake week',tab=''){
 await page.goto(`/trips/${world.ids[name]}${tab}`);await expect(sync(page)).toContainText('All synced');
}
async function addFamily(page:Page,name:string){
 await page.getByRole('button',{name:'People & settings'}).click();
 await page.getByRole('button',{name:'Add family',exact:true}).click();
 const dialog=page.getByRole('dialog');await dialog.getByLabel('Family name').fill(name);await dialog.getByRole('button',{name:'Add family'}).click();
 await expect(dialog).toHaveCount(0);await expect(page.locator('.family-title',{hasText:name})).toBeVisible();
}
async function signIn(page:Page,email:string){
 await page.getByLabel('Email address').fill(email);await page.getByRole('button',{name:'I already have a code'}).click();
 await page.getByLabel('Your six-digit code').fill('123456');await page.getByRole('button',{name:'Sign in',exact:true}).click();
}
const signInAgain='Sign in again to continue.';
const shared=(page:Page)=>page.addInitScript(()=>localStorage.removeItem('splitfairy-personal-device'));
/** A change that waits in Lake week when the session is found to be over. */
async function expireWithWork(page:Page,world:World){
 await open(page,world);
 await world.offline();await addFamily(page,'Birch');
 world.state.session=null;await world.online();
 await expect(page.getByText(`${signInAgain} Changes that were not sent yet are kept on this device.`,{exact:true})).toBeVisible();
 expect(await world.unsent()).toEqual(['pending']);
}

test.describe('WEB-X-01 requests that never get an answer',()=>{
 test.setTimeout(120_000);
 test('an open trip says so, keeps the work, and catches up by itself',async({page,world})=>{
  await open(page,world);
  world.stall();
  await expect(sync(page)).toContainText('Offline',{timeout:40_000});
  await addFamily(page,'Birch');
  await expect(page.locator('.toast')).toContainText('Saved on this device. It will sync when you reconnect.');
  await expect(sync(page)).toContainText('Offline');
  // No event tells the browser that the connection is back.
  world.answerAgain();
  await expect(sync(page)).toContainText('All synced',{timeout:40_000});
  expect(world.families('Lake week')).toEqual(['Birch']);expect(await world.unsent()).toEqual([]);
 });
 test('a saved trip opens at once from the list, and is never called synced before there is an answer',async({page,world})=>{
  await open(page,world);await toList(page);await expect(card(page,'Lake week')).toBeVisible();
  world.stall();
  await card(page,'Lake week').click();
  await expect(here(page,'Lake week')).toBeVisible({timeout:3_000});
  await expect(sync(page)).toContainText('Checking…');
  await page.getByRole('button',{name:'Balances',exact:true}).click();await expect(page.getByRole('heading',{name:'Incomplete information'})).toBeVisible();
  await expect(sync(page)).toContainText('Offline',{timeout:40_000});
  world.answerAgain();await expect(sync(page)).toContainText('All synced',{timeout:40_000});
 });
 for(const [what,which] of [['anything',()=>true],['the list of trips',(path:string)=>path==='/trips'||path.startsWith('/trips/')]] as const)test(`the app starts with the saved trip when ${what} gets no answer`,async({page,world})=>{
  await open(page,world);
  world.stall(which);await page.goto('/');
  await expect(here(page,'Lake week')).toBeVisible({timeout:10_000});
  await expect(sync(page)).toContainText(/Checking…|Offline/);
  await expect(sync(page)).toContainText('Offline',{timeout:40_000});
  await expect(page.getByLabel('Email address')).toHaveCount(0);await expect(here(page,'Lake week')).toBeVisible();
  world.answerAgain();
  await expect(sync(page)).toContainText('All synced',{timeout:40_000});
  // It is known again whose device this is, and the list is there.
  await expect(page.getByRole('button',{name:'Olive Owner: your account'})).toBeVisible();
  await toList(page);await expect(page.locator('.trip-card')).toHaveCount(3);
 });
 test('an answer that comes late does not take away what was started in the saved trip',async({page,world})=>{
  await open(page,world);
  world.stall();await page.goto('/');await expect(here(page,'Lake week')).toBeVisible({timeout:10_000});
  await page.getByRole('button',{name:'People & settings'}).click();await page.getByRole('button',{name:'Add family',exact:true}).click();
  const field=page.getByRole('dialog').getByLabel('Family name');await field.fill('Birch');
  world.answerAgain();
  await expect(sync(page)).toContainText('All synced',{timeout:40_000});await expect(field).toHaveValue('Birch');
  await page.getByRole('dialog').getByRole('button',{name:'Add family'}).click();
  await expect.poll(()=>world.families('Lake week')).toEqual(['Birch']);
 });
 test('a late answer about another account hides the saved trip',async({page,world})=>{
  world.store.db.prepare('DELETE FROM memberships WHERE email=?').run(friend.email);
  await open(page,world);
  world.stall();await page.goto('/');await expect(here(page,'Lake week')).toBeVisible({timeout:10_000});
  world.state.session=friend.id;world.answerAgain();
  await expect(page.getByRole('button',{name:/Fritz Friend/}).first()).toBeVisible();
  await expect(page.getByText('Lake week')).toHaveCount(0);await expect(page).toHaveURL(/\/trips$/);
  expect(await page.evaluate(()=>localStorage.getItem('splitfairy-personal-device'))).toBeNull();
 });
 for(const failure of ['no answer','no connection'] as const)test(`with ${failure}, a start after the list of trips shows the trips saved here, and says so`,async({page,world})=>{
  await open(page,world);await toList(page);await expect(page.locator('.trip-card')).toHaveCount(3);
  if(failure==='no answer')world.stall();else world.state.offline=true;
  await page.goto('/');
  await expect(card(page,'Lake week')).toBeVisible({timeout:10_000});
  // Only this one is on the device, and it is not called all there is.
  await expect(page.locator('.trip-card')).toHaveCount(1);
  const notice=page.getByText('Splitfairy cannot be reached right now. These are the trips saved on this device.');await expect(notice).toBeVisible();
  await expect(page.getByLabel('Email address')).toHaveCount(0);await expect(page.getByText('Signed in as')).toHaveCount(0);await expect(page).toHaveURL(/\/trips$/);
  await card(page,'Lake week').click();await expect(here(page,'Lake week')).toBeVisible({timeout:3_000});
  await addFamily(page,'Birch');
  await toList(page);await expect(card(page,'Lake week')).toContainText('1 change not sent yet');await expect(notice).toBeVisible();
  if(failure==='no answer')world.answerAgain();else world.state.offline=false;
  await expect(page.locator('.trip-card')).toHaveCount(3,{timeout:40_000});await expect(notice).toHaveCount(0);
  await expect(page.getByRole('button',{name:/Olive Owner.*your account/}).first()).toBeVisible();
  await expect.poll(()=>world.families('Lake week')).toEqual(['Birch']);await expect(page.locator('.unsent')).toHaveCount(0);
  expect(world.state.sent).toHaveLength(1);
 });
 test('the saved list also comes back when only the list of trips gets no answer',async({page,world})=>{
  await open(page,world);await toList(page);await expect(page.locator('.trip-card')).toHaveCount(3);
  world.stall(path=>path==='/trips');await page.goto('/trips');
  await expect(card(page,'Lake week')).toBeVisible({timeout:10_000});await expect(page.locator('.trip-card')).toHaveCount(1);
  await expect(page.getByText('These are the trips saved on this device.')).toBeVisible();
  // The request has failed for good by now, and nothing in the browser says that the next one would not.
  await page.waitForTimeout(16_000);await expect(card(page,'Lake week')).toBeVisible();
  world.answerAgain();await expect(page.locator('.trip-card')).toHaveCount(3,{timeout:40_000});
 });
 for(const [who,session] of [['another account',friend.id],['nobody',null]] as const)test(`the saved list goes when a late answer says that ${who} is signed in`,async({page,world})=>{
  world.store.db.prepare('DELETE FROM memberships WHERE email=?').run(friend.email);
  await open(page,world);await toList(page);await expect(card(page,'Lake week')).toBeVisible();
  world.stall();await page.goto('/');await expect(card(page,'Lake week')).toBeVisible({timeout:10_000});
  world.state.session=session;world.answerAgain();
  if(session)await expect(page.getByRole('button',{name:/Fritz Friend/}).first()).toBeVisible();else await expect(page.getByText(signInAgain,{exact:true})).toBeVisible();
  await expect(page.getByText('Lake week')).toHaveCount(0);
  expect(await page.evaluate(()=>localStorage.getItem('splitfairy-personal-device'))).toBeNull();
 });
 test('a shared device shows no list of trips without an answer',async({page,world})=>{
  await open(page,world);await toList(page);await expect(card(page,'Lake week')).toBeVisible();
  await page.evaluate(()=>localStorage.removeItem('splitfairy-personal-device'));
  world.state.offline=true;await page.goto('/');
  await expect(page.getByLabel('Email address')).toBeVisible();await expect(page.getByText('Lake week')).toHaveCount(0);
 });
 test('on a shared device the open trip and an open form stay, and it says that there is no connection',async({page,world})=>{
  await page.addInitScript(()=>localStorage.removeItem('splitfairy-personal-device'));
  await open(page,world,'Lake week','/people');
  await page.getByRole('button',{name:'Add family',exact:true}).click();
  const field=page.getByRole('dialog').getByLabel('Family name');await field.fill('Birch');
  world.stall();
  await expect(sync(page)).toContainText('Offline',{timeout:40_000});await expect(field).toHaveValue('Birch');
  world.answerAgain();await expect(sync(page)).toContainText('All synced',{timeout:40_000});await expect(field).toHaveValue('Birch');
 });
});

test('WEB-X-02 a scanned receipt counts as unsent from the moment it is on this device',async({page,world})=>{
 await open(page,world);
 world.stall(path=>path.endsWith('/receipts'));
 await page.getByRole('button',{name:'Add new'}).click();await page.getByRole('dialog').getByRole('button',{name:/scan/i}).click();
 const buffer=await sharp({create:{width:40,height:40,channels:3,background:'white'}}).png().toBuffer();
 await page.getByRole('dialog').locator('input[type=file]').last().setInputFiles([{name:'r.png',mimeType:'image/png',buffer}]);
 await page.getByRole('dialog').locator('.scan-form > button').click();
 await expect(page.locator('.toast')).toContainText('1 receipt saved on this device.');
 await expect(sync(page)).toContainText('1 pending');
 await page.getByRole('button',{name:'Balances',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Incomplete information'})).toBeVisible();await expect(page.getByRole('heading',{name:'Everyone is settled.'})).toHaveCount(0);
 await page.getByRole('button',{name:'People & settings'}).click();
 await expect(page.getByRole('heading',{name:'1 change waiting'})).toBeVisible();await expect(page.getByText('Everything is up to date')).toHaveCount(0);
 expect(world.store.getTrip(owner,world.ids['Lake week']).receipts).toEqual([]);
 world.answerAgain();
 await expect(sync(page)).toContainText('All synced');await expect(page.getByText('Everything is up to date')).toBeVisible();
 expect(world.store.getTrip(owner,world.ids['Lake week']).receipts).toHaveLength(1);
});
test('WEB-X-02 on a shared device an entry that was cut off by the end of the session is not called kept',async({page,world})=>{
 await shared(page);await open(page,world,'Lake week','/people');
 await page.getByRole('button',{name:'Add family',exact:true}).click();
 const dialog=page.getByRole('dialog');await dialog.getByLabel('Family name').fill('Birch');
 world.state.session=null;await dialog.getByRole('button',{name:'Add family'}).click();
 await expect(page.getByText(`${signInAgain} Your last entry was not kept on this device. After signing in, check whether it is there.`,{exact:true})).toBeVisible();
 expect(await world.unsent()).toEqual([]);expect(world.families('Lake week')).toEqual([]);
 // Signed in again, and the next time there is nothing left to say about it.
 await signIn(page,owner.email);await expect(sync(page)).toContainText('All synced');
 world.state.session=null;await world.online();
 await expect(page.getByText(signInAgain,{exact:true})).toBeVisible();
});
for(const device of ['personal','shared'] as const)for(const [language,text] of [['en',signInAgain],['de','Melde dich wieder an, um weiterzumachen.']] as const)test(`WEB-X-02 with nothing unsent on a ${device} device, the end of a session promises nothing (${language})`,async({page,world})=>{
 if(device==='shared')await shared(page);
 await open(page,world);
 await page.evaluate(async language=>{const path='/apps/web/src/language.ts';(await import(path)).setLanguage(language);},language);
 world.state.session=null;await world.online();
 await expect(page.getByText(text,{exact:true})).toBeVisible();
});
test('WEB-X-02 a session that has ended before a slow start still names the work that is kept',async({page,world})=>{
 await open(page,world);await world.offline();await addFamily(page,'Birch');world.state.offline=false;
 world.stall();await page.goto('/');await expect(here(page,'Lake week')).toBeVisible({timeout:10_000});
 world.state.session=null;world.answerAgain();
 await expect(page.getByText(`${signInAgain} Changes that were not sent yet are kept on this device.`,{exact:true})).toBeVisible();
 expect(await world.unsent()).toEqual(['pending']);
});
test('WEB-X-02 after signing in again, unsent work is named and sent on request',async({page,world})=>{
 const {state}=world;
 await expireWithWork(page,world);state.sent.length=0;
 await signIn(page,owner.email);
 const notice=page.locator('.notice',{hasText:'has not been sent'});
 await expect(notice).toContainText('1 earlier change on this device has not been sent, because offline access is off.');
 await expect(sync(page)).toContainText('1 pending');
 await page.getByRole('button',{name:'People & settings'}).click();
 await expect(page.getByRole('heading',{name:'1 change waiting'})).toBeVisible();await expect(page.getByText('Everything is up to date')).toHaveCount(0);
 await page.getByRole('button',{name:'Balances',exact:true}).click();await expect(page.getByRole('heading',{name:'Incomplete information'})).toBeVisible();
 // Also in the list and in the other trips.
 await toList(page);await expect(notice).toBeVisible();await expect(card(page,'Lake week')).toContainText('1 change not sent yet');
 await card(page,'City days').click();await expect(sync(page)).toContainText('1 pending in other trips');
 for(const colorScheme of ['light','dark'] as const){
  await page.emulateMedia({colorScheme});expect((await new AxeBuilder({page}).include('.notice').withRules(['color-contrast']).analyze()).violations).toEqual([]);
 }
 expect(state.sent).toEqual([]);expect(await world.unsent()).toEqual(['pending']);
 await notice.getByRole('button',{name:'Turn on and send'}).click();
 await expect(sync(page)).toContainText('All synced');await expect(notice).toHaveCount(0);
 expect(world.families('Lake week')).toEqual(['Birch']);expect(state.sent).toHaveLength(1);expect(await world.unsent()).toEqual([]);
});
test('WEB-X-02 the notice is German too, fits a small phone and also works on the account page',async({page,world})=>{
 await expireWithWork(page,world);
 world.state.signInAs={...owner,language:'de'};
 await page.setViewportSize({width:320,height:640});
 await page.locator('input[type=email]').fill(owner.email);await page.locator('.auth-content .text-button').first().click();
 await page.locator('.code-input').fill('123456');await page.locator('.auth-content button[type=submit]').click();
 const notice=page.locator('.notice',{hasText:'noch nicht gesendet'});
 await expect(notice).toContainText('1 frühere Änderung auf diesem Gerät wurde noch nicht gesendet, weil der Offline-Zugriff aus ist.');
 const fits=()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
 if(process.env.SHOT_DIR)await page.screenshot({path:`${process.env.SHOT_DIR}/unsent-trip-de-320.png`});
 expect(await fits()).toBe(0);
 await page.locator('.trip-chip').click();await expect(card(page,'Lake week')).toContainText('1 Änderung noch nicht gesendet');
 if(process.env.SHOT_DIR)await page.screenshot({path:`${process.env.SHOT_DIR}/unsent-list-de-320.png`,fullPage:true});
 expect(await fits()).toBe(0);
 await page.locator('.account-chip').click();
 const toggle=page.getByRole('checkbox',{name:/Offline-Zugriff/});await expect(toggle).not.toBeChecked();
 await notice.getByRole('button',{name:'Einschalten und senden'}).click();
 await expect(notice).toHaveCount(0);await expect(toggle).toBeChecked();
 await expect.poll(()=>world.families('Lake week')).toEqual(['Birch']);
});
test('WEB-X-02 another account hears nothing of the work that waits',async({page,world})=>{
 await expireWithWork(page,world);world.state.signInAs=friend;
 await signIn(page,friend.email);
 await expect(sync(page)).toContainText('All synced');await expect(page.locator('.notice')).toHaveCount(0);
 await toList(page);await expect(card(page,'Lake week')).toBeVisible();await expect(page.locator('.unsent')).toHaveCount(0);
 expect(await world.unsent()).toEqual(['pending']);expect(world.families('Lake week')).toEqual([]);
});

for(const from of ['another trip','the list'] as const)test(`WEB-X-03 changes in several trips are sent one after the other from ${from}`,async({page,world})=>{
 for(const name of names)await open(page,world,name);
 await toList(page);await card(page,'Lake week').click();await expect(sync(page)).toContainText('All synced');
 await world.offline();
 await addFamily(page,'Birch');await addFamily(page,'Cedar');
 await toList(page);await card(page,'City days').click();await addFamily(page,'Elm');
 await toList(page);
 await expect(card(page,'Lake week')).toContainText('2 changes not sent yet');await expect(card(page,'City days')).toContainText('1 change not sent yet');await expect(card(page,'Ski trip').locator('.unsent')).toHaveCount(0);
 if(from==='another trip'){await card(page,'Ski trip').click();await expect(here(page,'Ski trip')).toBeVisible();}
 await world.online();
 await expect.poll(()=>world.unsent()).toEqual([]);
 expect(world.families('Lake week')).toEqual(['Birch','Cedar']);expect(world.families('City days')).toEqual(['Elm']);
 expect(world.state.sent).toHaveLength(3);expect(new Set(world.state.sent.map(s=>s.command.mutationId)).size).toBe(3);expect(world.state.most).toBe(1);
 if(from==='another trip'){await expect(sync(page)).toContainText('All synced');await toList(page);}
 await expect(page.locator('.unsent')).toHaveCount(0);
});
test('WEB-X-03 a change refused in a trip that is not open is marked, and holds up no other trip',async({page,world})=>{
 for(const name of names)await open(page,world,name);
 await world.offline();await addFamily(page,'Elm');
 await toList(page);await card(page,'Lake week').click();await addFamily(page,'Birch');
 await toList(page);await card(page,'City days').click();await expect(here(page,'City days')).toBeVisible();
 world.store.setRole(friend,world.ids['Lake week'],owner.email,'viewer');
 await world.online();
 await expect(sync(page)).toContainText('1 to review in other trips');
 expect(world.families('Ski trip')).toEqual(['Elm']);expect(world.families('Lake week')).toEqual([]);
 await page.getByRole('button',{name:'People & settings'}).click();await expect(page.getByRole('heading',{name:'1 change to review in your other trips'})).toBeVisible();
 await toList(page);await expect(card(page,'Lake week')).toContainText('1 change to review in People');
 await page.setViewportSize({width:320,height:640});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBe(0);
});

test('WEB-X-08 work for a trip somebody lost after their session ended is deleted, and that is said',async({page,world})=>{
 await expireWithWork(page,world);
 world.store.db.prepare('DELETE FROM memberships WHERE email=? AND trip_id=?').run(owner.email,world.ids['Lake week']);
 await signIn(page,owner.email);
 await expect(page.getByText('You no longer have access to one of your trips. 1 change to it that had not been sent was deleted from this device.')).toBeVisible();
 expect(await world.unsent()).toEqual([]);await expect(card(page,'Lake week')).toHaveCount(0);await expect(page.locator('.notice')).toHaveCount(0);
 await page.getByRole('banner').getByRole('button',{name:/your account/}).click();
 const toggle=page.getByRole('checkbox',{name:/Allow offline access/});
 await toggle.click();await expect(toggle).toBeChecked();await toggle.click();await expect(toggle).not.toBeChecked();
});
test('WEB-X-08 an error while access is checked deletes nothing, and the next start checks again',async({page,world})=>{
 await expireWithWork(page,world);
 world.store.db.prepare('DELETE FROM memberships WHERE email=? AND trip_id=?').run(owner.email,world.ids['Lake week']);
 let checked=0;const failing=`**/api/v1/trips/${world.ids['Lake week']}`;
 await page.route(failing,route=>{checked++;return route.fulfill({status:503,contentType:'text/html',body:'Unavailable'});});
 await signIn(page,owner.email);
 await expect.poll(()=>checked).toBeGreaterThan(0);await expect(card(page,'City days')).toBeVisible();
 expect(await world.unsent()).toEqual(['pending']);
 await page.unroute(failing);await page.reload();
 await expect.poll(()=>world.unsent()).toEqual([]);
});
