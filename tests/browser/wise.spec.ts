import AxeBuilder from '@axe-core/playwright';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {expect,test,type Page,type Request} from '@playwright/test';
import type {WiseLink} from '../../packages/domain/src/wise.js';
import {statement} from '../support/wise-statement.js';

const user={id:'alex',name:'Alex',email:'alex@example.invalid',admin:false};
const expense=(id:string,title:string,total:number,date:string,over={})=>({id,title,date,category:'food',total,payers:[{familyId:'cedar',amount:total}],
 lines:[{id:'l',label:title,amount:total,splits:[{amount:total,eventId:null,weights:[{id:'p',weight:1}],fixed:[],personFixed:[]}]}],allocations:[{familyId:'cedar',personId:'p',amount:total}],notes:'',receiptIds:[],status:'posted',authorId:'alex',version:1,...over});
const trip=()=>({id:'trip',name:'Coast',start:'2026-10-01',end:'2026-10-08',version:1,archived:false,currency:'EUR',
 families:[{id:'cedar',name:'Cedar',version:1}],people:[{id:'p',name:'Alex',familyId:'cedar',weight:1,email:user.email,version:1}],events:[],shopping:[],payments:[],receipts:[],activity:[],
 expenses:[expense('dinner','Dinner at the harbour',8400,'2026-10-03'),expense('boat','Boat tickets',4600,'2026-10-04',{entryCurrency:'USD',entryTotal:5000,entryRate:.92}),expense('taxi','Taxi',2350,'2026-10-05'),expense('old','Cancelled tour',9900,'2026-10-05',{status:'void'})] as any[]});
const FILE=statement(
 {},
 {'TransferWise ID':'CARD-1002','Date':'04-10-2026','Amount':'-46.38','Merchant':'Blue Bay Boats','Exchange To':'USD','Exchange To Amount':'50.00'},
 {'TransferWise ID':'TRANSFER-2001','Date':'01-10-2026','Amount':'-1450.00','Merchant':'','Description':'PRIVATE-RENT','Transaction Details Type':'TRANSFER'},
 {'TransferWise ID':'TRANSFER-2002','Date':'30-09-2026','Amount':'3100.00','Merchant':'','Description':'PRIVATE-SALARY','Transaction Type':'CREDIT','Transaction Details Type':'DEPOSIT'},
 {'TransferWise ID':'CARD-1003','Date':'05-10-2026','Amount':'-12.90','Merchant':'PRIVATE-PHARMACY'},
 {'TransferWise ID':'CARD-0001','Date':'02-02-2026','Amount':'-23.50','Merchant':'PRIVATE-FEBRUARY'},
 {'TransferWise ID':'BALANCE-1','Transaction Details Type':'CONVERSION'},
);
type State={links:WiseLink[];status:number;hold?:Promise<void>;requests:Request[];trip:ReturnType<typeof trip>;role:string};
async function mount(page:Page,over:Partial<State>={},path='settle'){
 const state:State={links:[],status:200,requests:[],trip:trip(),role:'member',...over};
 page.on('request',request=>{if(!/\.(tsx?|css|woff2|js|svg)(\?|$)|@vite|@fs|@react|@id|node_modules/.test(request.url()))state.requests.push(request);});
 await page.route('**/api/v1/**',async route=>{
  const request=route.request(),url=new URL(request.url()).pathname.replace('/api/v1',''),method=request.method();
  if(url.startsWith('/me/wise-links')){
   expect(request.headers()['x-splitfairy-account']).toBe(user.id);
   if(state.status===0)return route.abort('internetdisconnected');
   if(state.hold&&method!=='GET')await state.hold;
   if(state.status!==200)return route.fulfill({status:state.status,json:{error:'Refused'}});
   if(method==='POST'){const link={id:`link-${state.links.length+1}`,...request.postDataJSON()};state.links.push(link);return route.fulfill({status:201,json:link});}
   if(method==='DELETE'){state.links=state.links.filter(l=>l.id!==url.split('/').at(-1));return route.fulfill({json:{ok:true}});}
   return route.fulfill({json:state.links});
  }
  if(url==='/me')return state.status===401?route.fulfill({json:null}):route.fulfill({json:user});
  if(url==='/trips')return route.fulfill({json:[state.trip]});
  if(url==='/trips/trip')return state.status===401?route.fulfill({status:401,json:{error:'Sign in required'}}):route.fulfill({json:{trip:state.trip,role:state.role,members:[]}});
  if(url.endsWith('/events'))return route.fulfill({contentType:'text/event-stream',body:''});
  await route.fulfill({json:url==='/invites'?[]:{}});
 });
 await page.goto(`/trips/trip/${path}`);
 return state;
}
const sheet=(page:Page)=>page.getByRole('dialog',{name:'Wise transactions'});
const open=async(page:Page)=>{await page.getByRole('region',{name:'Wise transactions'}).getByRole('button',{name:'Match Wise transactions'}).click();await expect(sheet(page)).toBeVisible();return sheet(page);};
const choose=(page:Page,text=FILE,name='statement.csv')=>sheet(page).getByLabel('Wise statement (CSV)').setInputFiles({name,mimeType:'text/csv',buffer:Buffer.from(text)});
const rowOf=(page:Page,name:string)=>sheet(page).getByRole('listitem').filter({hasText:name});
const writes=(state:State)=>state.requests.filter(r=>r.method()!=='GET'&&r.url().includes('/api/')).map(r=>[r.method(),r.postDataJSON()]);
async function shot(page:Page,name:string){if(process.env.SHOT_DIR){mkdirSync(process.env.SHOT_DIR,{recursive:true});await page.screenshot({path:join(process.env.SHOT_DIR,`${name}.png`)});}}

for(const [size,viewport] of [['phone',{width:375,height:667}],['desktop',{width:1366,height:900}]] as const)test.describe(size,()=>{
 test.use({viewport});
 const fits=async(page:Page)=>{
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(await sheet(page).evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(0);
  const small=await sheet(page).locator('button:visible').evaluateAll(all=>all.filter(b=>b.getBoundingClientRect().height<44||b.getBoundingClientRect().right>innerWidth).map(b=>b.textContent));
  expect(small).toEqual([]);
  for(const colorScheme of ['dark','light'] as const){
   await page.emulateMedia({colorScheme});
   expect((await new AxeBuilder({page}).include('[role=dialog]').analyze()).violations.map(v=>[colorScheme,v.id,v.nodes.map(n=>n.target)])).toEqual([]);
  }
 };
 test('suggests, links one row at a time and leaves everything else alone',async({page})=>{
  const state=await mount(page);
  await page.getByRole('region',{name:'Wise transactions'}).scrollIntoViewIfNeeded();await shot(page,`${size}-1-card`);
  const dialog=await open(page);
  await expect(dialog.getByText('Nothing linked in this trip yet.')).toBeVisible();await fits(page);await shot(page,`${size}-2-empty`);
  await choose(page);
  await expect(dialog.getByRole('button',{name:'Link',exact:false}).filter({hasText:/^Link$/})).toHaveCount(2);
  await expect(dialog).toContainText('5 transactions in view. 1 between your own balances');
  // The rest is out of the way, and nothing was linked or sent.
  await expect(dialog).not.toContainText('PRIVATE-');
  await expect(rowOf(page,'Blue Bay Boats')).toContainText('Boat tickets');await expect(rowOf(page,'Blue Bay Boats')).toContainText('-$50.00 at the shop');
  expect(writes(state)).toEqual([]);
  await rowOf(page,'Harbour Grill').scrollIntoViewIfNeeded();await fits(page);await shot(page,`${size}-3-suggested`);
  await dialog.getByRole('button',{name:'Link Harbour Grill to Dinner at the harbour'}).click();
  await expect(rowOf(page,'Harbour Grill')).toContainText('Linked to Dinner at the harbour');
  await expect(rowOf(page,'Harbour Grill')).toBeFocused();
  await expect(dialog.getByRole('status')).toHaveText('Harbour Grill is linked to Dinner at the harbour.');
  await expect(rowOf(page,'Blue Bay Boats').getByRole('button',{name:'Link Blue Bay Boats to Boat tickets'})).toBeVisible();
  expect(writes(state)).toEqual([['POST',{tripId:'trip',expenseId:'dinner',reference:'CARD-1001',date:'2026-10-03',amount:-8400,currency:'EUR'}]]);
  await shot(page,`${size}-4-linked`);
  // A row without a suggestion: pick an expense, then link. Choosing alone sends nothing.
  await dialog.getByRole('button',{name:'Show 3 other transactions'}).click();
  await dialog.getByRole('button',{name:'Choose an expense for PRIVATE-PHARMACY'}).click();
  await rowOf(page,'PRIVATE-PHARMACY').getByLabel('Expense').selectOption('taxi');
  await expect(rowOf(page,'PRIVATE-PHARMACY').getByLabel('Expense').locator('option',{hasText:'Cancelled tour'})).toHaveCount(0);
  expect(writes(state)).toHaveLength(1);
  await fits(page);await shot(page,`${size}-5-pick`);
  await dialog.getByRole('button',{name:'Link PRIVATE-PHARMACY to Taxi'}).click();
  await expect(rowOf(page,'PRIVATE-PHARMACY')).toContainText('Linked to Taxi');await expect(rowOf(page,'PRIVATE-PHARMACY')).toBeFocused();
  // Many to many: the same transaction paid for another expense too.
  await dialog.getByRole('button',{name:'Link another expense too: PRIVATE-PHARMACY'}).click();
  await rowOf(page,'PRIVATE-PHARMACY').getByLabel('Expense').selectOption('boat');
  await dialog.getByRole('button',{name:'Link PRIVATE-PHARMACY to Boat tickets'}).click();
  await expect(dialog.getByRole('button',{name:/^Unlink/})).toHaveCount(3);
  page.once('dialog',d=>void d.accept());
  await dialog.getByRole('button',{name:'Unlink CARD-1001 from Dinner at the harbour'}).click();
  await expect(rowOf(page,'Harbour Grill')).toContainText('Possible match');
  await expect(dialog.getByRole('heading',{name:'Linked',exact:true})).toBeFocused();
  expect(state.links.map(l=>[l.reference,l.expenseId])).toEqual([['CARD-1003','taxi'],['CARD-1003','boat']]);
  await dialog.evaluate(el=>el.scrollTo(0,0));await shot(page,`${size}-6-list`);
 });
 test('works offline as far as it can and recovers',async({page})=>{
  const state=await mount(page,{status:0});
  const dialog=await open(page);
  await expect(dialog.getByRole('alert')).toContainText('need a connection');await fits(page);await shot(page,`${size}-7-offline`);
  await expect(dialog.getByLabel('Wise statement (CSV)')).toHaveCount(0);
  state.status=200;await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect(dialog.getByText('Nothing linked in this trip yet.')).toBeVisible();
  await choose(page);
  state.status=0;
  const button=dialog.getByRole('button',{name:'Link Harbour Grill to Dinner at the harbour'});
  await button.click();
  await expect(rowOf(page,'Harbour Grill').getByRole('alert')).toContainText('Check your connection');
  await expect(button).toBeEnabled();expect(state.links).toEqual([]);await shot(page,`${size}-8-failed`);
  state.status=200;await button.click();
  await expect(rowOf(page,'Harbour Grill')).toContainText('Linked to');await expect(dialog.getByRole('alert')).toHaveCount(0);
  await dialog.getByRole('button',{name:'Close'}).click();
  await expect(page.getByRole('heading',{name:'Family balances'})).toBeVisible();
 });
});

test('only linked rows leave the browser and nothing of the file stays on the device',async({page})=>{
 const state=await mount(page);
 await page.evaluate(()=>localStorage.setItem('splitfairy-personal-device','alex'));await page.reload();
 const dialog=await open(page);await choose(page);
 await dialog.getByRole('button',{name:'Show 3 other transactions'}).click();
 await dialog.getByRole('button',{name:'Hide PRIVATE-RENT'}).click();
 await expect(rowOf(page,'PRIVATE-RENT')).toHaveCount(0);await expect(dialog.getByRole('heading',{name:'To match'})).toBeFocused();
 await dialog.getByLabel('Search').fill('salary');await expect(rowOf(page,'PRIVATE-SALARY')).toBeVisible();await expect(rowOf(page,'Harbour Grill')).toHaveCount(0);
 await dialog.getByLabel('Search').fill('');
 await dialog.getByLabel('Show all dates').check();await expect(rowOf(page,'PRIVATE-FEBRUARY')).toBeVisible();
 await dialog.getByRole('button',{name:'Link Harbour Grill to Dinner at the harbour'}).click();
 await expect(rowOf(page,'Harbour Grill')).toContainText('Linked to');
 expect(writes(state)).toEqual([['POST',{tripId:'trip',expenseId:'dinner',reference:'CARD-1001',date:'2026-10-03',amount:-8400,currency:'EUR'}]]);
 const sent=state.requests.map(r=>`${r.url()} ${JSON.stringify(r.headers())} ${r.postData()??''}`).join('\n');
 expect(sent).not.toMatch(/PRIVATE|SECRET|Harbour Grill|salary|1002|2001|2002|1003|statement\.csv/);
 const kept=await page.evaluate(async()=>{
  const out=[JSON.stringify({...localStorage}),JSON.stringify({...sessionStorage}),location.href,JSON.stringify(history.state)];
  for(const {name} of await indexedDB.databases()){
   const db=await new Promise<IDBDatabase>((ok,no)=>{const r=indexedDB.open(name!);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
   for(const store of db.objectStoreNames)out.push(store,JSON.stringify(await new Promise((ok,no)=>{const r=db.transaction(store).objectStore(store).getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);})));
   db.close();
  }
  return out.join('\n');
 });
 // The probe reaches the cached trip, so silence about the file means something.
 expect(kept).toContain('Dinner at the harbour');expect(kept).not.toMatch(/PRIVATE|SECRET|Harbour Grill|CARD-1/);
 // Hidden rows are back with the next pick; the link is remembered by the server alone.
 await dialog.getByRole('button',{name:'Close'}).click();await expect(dialog).toHaveCount(0);
 await open(page);await expect(dialog).not.toContainText('To match');await choose(page);
 await dialog.getByRole('button',{name:'Show 4 other transactions'}).click();
 await expect(rowOf(page,'PRIVATE-RENT')).toBeVisible();await expect(rowOf(page,'Harbour Grill')).toContainText('Linked to Dinner');
});

test('says what a row already is',async({page})=>{
 const link=(id:string,over:Partial<WiseLink>):WiseLink=>({id,tripId:'trip',expenseId:'old',reference:'CARD-1',date:'2026-10-05',amount:-9900,currency:'EUR',...over});
 const state=await mount(page,{links:[link('a',{}),link('b',{expenseId:'missing',reference:'CARD-2'}),link('c',{tripId:'other',reference:'CARD-3'}),link('d',{expenseId:'taxi',reference:'CARD-4',amount:-1000})]});
 state.trip.expenses.push(expense('new','Replacement tour',9900,'2026-10-06'));await page.reload();
 const dialog=await open(page);
 await expect(rowOf(page,'Cancelled tour')).toContainText('voided');await expect(rowOf(page,'an expense that is no longer in this trip')).toContainText('CARD-2');
 await expect(dialog.getByRole('button',{name:/^Unlink/})).toHaveCount(3);
 const cells=(reference:string,merchant:string,amount='-99.00')=>({'TransferWise ID':reference,'Date':'05-10-2026','Amount':amount,'Merchant':merchant});
 await choose(page,statement(cells('CARD-1','Void row'),cells('CARD-3','Elsewhere row'),cells('CARD-4','Sibling row','-13.50'),cells('CARD-5','Twice row','-1.00'),cells('CARD-5','Twice row','-1.00')));
 await dialog.getByRole('button',{name:/^Show \d+ other/}).click();
 // The voided expense frees the row for its replacement.
 await expect(rowOf(page,'Void row')).toContainText('Linked to Cancelled tour (voided)');await expect(rowOf(page,'Void row')).toContainText('Replacement tour');
 await expect(rowOf(page,'Elsewhere row')).toContainText('Already linked in another of your trips.');await expect(rowOf(page,'Elsewhere row').getByRole('button',{name:/^Link /})).toBeVisible();
 await expect(rowOf(page,'Sibling row')).toContainText('Another booking with this Wise ID is linked.');
 await expect(rowOf(page,'Twice row')).toContainText('in the file 2 times');
});

test('refuses other files without repeating their content',async({page})=>{
 await mount(page);const dialog=await open(page);
 for(const [text,message] of [['%PDF-1.7 PRIVATE','PDF'],[FILE.replace('Amount','Betrag'),'Statements (not the Transactions list)'],[statement({},{'Amount':'-84,00','Merchant':'PRIVATE'}),'line 3'],[statement({'TransferWise ID':'FEE-1','Merchant':'PRIVATE'}),'fees'],['','no transactions']] as const){
  await choose(page,text);await expect(dialog.getByRole('alert')).toContainText(message);
  await expect(dialog).not.toContainText('PRIVATE');await expect(dialog.getByRole('heading',{name:'To match'})).toHaveCount(0);
 }
 await choose(page);await expect(dialog.getByRole('heading',{name:'To match'})).toBeVisible();await expect(dialog.getByRole('alert')).toHaveCount(0);
 // Markup in a cell stays text, and a long file is shown in parts.
 await choose(page,statement(...Array.from({length:250},(_,i)=>({'TransferWise ID':`N-${i}`,'Amount':`-${i+1}.11`,'Merchant':'<img src=x onerror=alert(1)>'}))));
 await dialog.getByRole('button',{name:'Show 250 other transactions'}).click();
 await expect(rowOf(page,'<img src=x')).toHaveCount(100);await expect(dialog.locator('img')).toHaveCount(0);
 await dialog.getByRole('button',{name:'Show more'}).click();await expect(rowOf(page,'<img src=x')).toHaveCount(200);
});

test('one change at a time, by keyboard, and signing out closes the screen',async({page})=>{
 let release=()=>{};const state=await mount(page,{hold:new Promise<void>(done=>{release=done;})});
 const dialog=await open(page);await choose(page);
 const button=dialog.getByRole('button',{name:'Link Harbour Grill to Dinner at the harbour'});
 await button.focus();await page.keyboard.press('Enter');await page.keyboard.press('Enter');
 await expect(dialog.getByRole('button',{name:'Link Blue Bay Boats to Boat tickets'})).toBeDisabled();
 release();await expect(rowOf(page,'Harbour Grill')).toContainText('Linked to');expect(writes(state)).toHaveLength(1);
 state.status=400;await dialog.getByRole('button',{name:'Link Blue Bay Boats to Boat tickets'}).click();
 await expect(rowOf(page,'Blue Bay Boats').getByRole('alert')).toContainText('cannot be linked');
 state.status=401;await dialog.getByRole('button',{name:'Link Blue Bay Boats to Boat tickets'}).click();
 await expect(dialog).toHaveCount(0);await expect(page.getByLabel('Email address')).toBeVisible();
 await expect(page.locator('body')).not.toContainText('Harbour Grill');
});

test('the expense shows a link only to the person whose link it is',async({page})=>{
 const link:WiseLink={id:'a',tripId:'trip',expenseId:'dinner',reference:'CARD-1001',date:'2026-10-03',amount:-8400,currency:'EUR'};
 const state=await mount(page,{links:[link,{...link,id:'b',tripId:'other'}]},'spend');
 const dialog=page.getByRole('dialog');
 await page.getByRole('button',{name:'Open Dinner at the harbour'}).click();
 await expect(dialog.getByText('Linked to your Wise transaction')).toBeVisible();await expect(dialog.locator('.wise-mark')).toHaveText(/-€84\.00 · Sat 03\.10\.26Only you can see this\.$/);
 await page.setViewportSize({width:375,height:667});await shot(page,'phone-9-expense');
 await dialog.getByRole('button',{name:'Close'}).click();
 // The other member's own list is empty, and so is an expense that has no link.
 await page.getByRole('button',{name:'Open Taxi'}).click();await expect(dialog.getByText('Who pays what')).toBeVisible();await expect(dialog.locator('.wise-mark')).toHaveCount(0);
 await dialog.getByRole('button',{name:'Close'}).click();
 for(const answer of [()=>{state.links=[];},()=>{state.status=0;},()=>{state.status=500;}]){
  answer();await page.getByRole('button',{name:'Open Dinner at the harbour'}).click();
  await expect(dialog.getByText('Who pays what')).toBeVisible();await expect(dialog).not.toContainText('Wise');
  await dialog.getByRole('button',{name:'Close'}).click();
 }
});

test('a viewer of an archived trip can link too',async({page})=>{
 await mount(page,{role:'viewer',trip:{...trip(),archived:true}});
 const dialog=await open(page);await choose(page);
 await dialog.getByRole('button',{name:'Link Harbour Grill to Dinner at the harbour'}).click();
 await expect(rowOf(page,'Harbour Grill')).toContainText('Linked to');
});

test('signing out in one tab closes the screen in the others, also offline',async({page,context})=>{
 for(const offline of [false,true]){
  const first=await mount(page),other=await context.newPage(),second=await mount(other);
  await page.evaluate(()=>localStorage.setItem('splitfairy-personal-device','alex'));
  for(const tab of [page,other]){await tab.reload();await expect(tab.getByRole('heading',{name:'Family balances'})).toBeVisible();}
  await open(other);await choose(other);await expect(rowOf(other,'Harbour Grill')).toBeVisible();
  // Offline, the installed app still loads its own files; only the server is out of reach.
  if(offline){await other.route('**/api/v1/**',route=>route.abort('internetdisconnected'));await other.evaluate(()=>Object.defineProperty(navigator,'onLine',{value:false}));}
  second.status=401;
  await page.getByRole('button',{name:'People & settings'}).click();await page.getByRole('button',{name:'Sign out'}).first().click();
  await expect(page.getByLabel('Email address')).toBeVisible();first.status=401;
  // Well before the 15 seconds after which a tab asks the server by itself.
  await expect(other.getByLabel('Email address')).toBeVisible({timeout:8_000});
  await expect(other.locator('body')).not.toContainText(/Harbour Grill|Dinner at the harbour|Coast/);
  await other.close();await page.unrouteAll();
 }
});

test('the other tab is cleared at once even if it cannot reload or this one cannot clear its copy',async({page,context})=>{
 await mount(page);const other=await context.newPage();await mount(other);
 await open(other);await choose(other);await expect(rowOf(other,'Harbour Grill')).toBeVisible();
 // Says what is on screen right after the app heard of it. The page itself cannot be asked while it is reloading.
 const seen:string[]=[];other.on('console',m=>{if(m.text().startsWith('screen:'))seen.push(m.text());});
 await other.evaluate(()=>window.addEventListener('storage',e=>{if(e.key==='splitfairy-session-change')console.log(`screen:${document.body.innerText}`);}));
 // A connection that never answers: the old page would stay up until the reload gives up.
 let reloads=0;await other.route(url=>url.pathname.startsWith('/trips/'),()=>{reloads++;});
 await page.evaluate(()=>{IDBObjectStore.prototype.clear=()=>{throw new DOMException('Broken','UnknownError');};});
 await page.getByRole('button',{name:'People & settings'}).click();await page.getByRole('button',{name:'Sign out'}).first().click();
 await expect.poll(()=>reloads,{timeout:8_000}).toBe(1);
 await expect.poll(()=>seen).toEqual(['screen:']);
});

for(const [name,start] of [
 ['the Wise screen is open',async(tab:Page)=>{await open(tab);}],
 ['the menu for a new entry is open',async(tab:Page)=>{await tab.getByRole('button',{name:'Add new'}).first().click();await expect(tab.getByRole('dialog')).toBeVisible();}],
 ['a link is on its way',async(tab:Page)=>{const dialog=await open(tab);await choose(tab);await dialog.getByRole('button',{name:'Link Harbour Grill to Dinner at the harbour'}).click();}],
] as const)test(`a slow reload after signing out elsewhere survives a refusal while ${name}`,async({page,context})=>{
 await mount(page);const other=await context.newPage(),linking=name==='a link is on its way';
 // The app asks the server every 15 seconds. Too long to wait here, and off when the link's own answer is tested.
 await other.addInitScript(ms=>{const real=window.setInterval;window.setInterval=((run:()=>void,every:number)=>real(run,every===15_000?ms:every)) as typeof setInterval;},linking?60_000:200);
 let answer=()=>{};const state=await mount(other,linking?{hold:new Promise<void>(done=>{answer=done;})}:{});
 await start(other);
 if(linking)await expect.poll(()=>writes(state).length).toBe(1);
 let load=()=>{},reloads=0;const held=new Promise<void>(done=>{load=done;});
 await other.route(url=>url.pathname.startsWith('/trips/'),async route=>{reloads++;await held;await route.continue().catch(()=>{});});
 let refused=0;other.on('response',r=>{if(r.status()===401)refused++;});
 await page.getByRole('button',{name:'People & settings'}).click();await page.getByRole('button',{name:'Sign out'}).first().click();
 await expect.poll(()=>reloads,{timeout:8_000}).toBe(1);
 state.status=401;answer();
 await expect.poll(()=>refused).toBeGreaterThan(0);await page.waitForTimeout(500);load();
 await expect(other.getByLabel('Email address')).toBeVisible();
 expect(state.requests.filter(r=>r.url().endsWith('/api/v1/crash'))).toEqual([]);
});

test('a file that is read late does not replace the one chosen after it',async({page})=>{
 await mount(page);const dialog=await open(page);
 await page.evaluate(()=>{
  const read=File.prototype.arrayBuffer,held:(()=>void)[]=[];
  File.prototype.arrayBuffer=async function(){if(this.name.startsWith('slow'))await new Promise<void>(done=>{held.push(done);});return read.call(this);};
  (window as any).release=()=>{for(const done of held.splice(0))done();};
 });
 for(const slow of [statement({'Merchant':'Slow row'}),'%PDF-1.7']){
  await choose(page,slow,'slow.csv');
  await choose(page,statement({'Merchant':'Chosen row'}),'chosen.csv');
  await expect(rowOf(page,'Chosen row')).toBeVisible();
  await page.evaluate(async()=>{(window as any).release();await new Promise(done=>setTimeout(done,200));});
  await expect(rowOf(page,'Chosen row')).toBeVisible();await expect(rowOf(page,'Slow row')).toHaveCount(0);await expect(dialog.getByRole('alert')).toHaveCount(0);
 }
});

test('nothing of one account reaches the next, not even in a late answer',async({page})=>{
 const link=(id:string,amount:number):WiseLink=>({id,tripId:'trip',expenseId:'dinner',reference:`CARD-${id}`,date:'2026-10-03',amount,currency:'EUR'});
 const answers:Record<string,WiseLink[]>={alice:[link('ALICE',-1111)],bob:[]};let release=()=>{},asked=0;
 await page.route('**/api/v1/**',route=>route.fulfill({json:null}));
 await page.goto('/');await expect(page.getByLabel('Email address')).toBeVisible();
 await page.route('**/api/v1/me/wise-links',async route=>{
  const who=route.request().headers()['x-splitfairy-account'];
  if(who==='carol'){asked++;await new Promise<void>(done=>{const before=release;release=()=>{before();done();};});return route.fulfill({json:[link('CAROL',-2222)]});}
  return route.fulfill({json:answers[who]});
 });
 await page.evaluate(async trip=>{
  const path='/tests/browser/support/wise-host.tsx';const {host}=await import(path);
  document.getElementById('root')!.remove();(window as any).show=host(trip);
 },trip());
 const show=(account:string)=>page.evaluate(id=>(window as any).show(id),account);
 const mark=page.locator('.wise-mark');
 // An open screen with a file, and a link on the expense.
 await show('alice');await expect(mark).toContainText('11.11');
 await open(page);await choose(page);await expect(rowOf(page,'Blue Bay Boats')).toBeVisible();
 await show('bob');await expect(sheet(page)).toHaveCount(0);await expect(mark).toHaveCount(0);
 await expect(page.locator('main')).not.toContainText('Blue Bay Boats');
 // An answer that is still on its way when the next person opens the same expense.
 await show('carol');await page.getByRole('button',{name:'Match Wise transactions'}).click();await expect.poll(()=>asked).toBe(2);
 await show('bob');release();await open(page);
 await expect(sheet(page).getByText('Nothing linked in this trip yet.')).toBeVisible();
 await page.waitForTimeout(200);await expect(page.locator('body')).not.toContainText(/22\.22|CAROL/);
});

test('a refusal or an answer that comes late does nothing on the next person’s screen',async({page})=>{
 test.setTimeout(60_000);
 let answer=()=>{},asked=0,status=401;
 await page.route('**/api/v1/**',route=>route.fulfill({json:null}));
 await page.goto('/');await expect(page.getByLabel('Email address')).toBeVisible();
 await page.route('**/api/v1/me/wise-links',async route=>{
  if(route.request().method()==='GET')return route.fulfill({json:[]});
  asked++;await new Promise<void>(done=>{answer=done;});
  await route.fulfill(status===401?{status,json:{error:'Sign in required',code:'SIGN_IN_REQUIRED'}}:{status,json:{id:'late',...route.request().postDataJSON()}});
 });
 await page.evaluate(async trip=>{
  const path='/tests/browser/support/wise-host.tsx';const {host,signedOut}=await import(path);
  document.getElementById('root')!.remove();Object.assign(window,{show:host(trip),signedOut});
 },trip());
 const show=(account:string)=>page.evaluate(id=>(window as any).show(id),account);
 const link=async()=>{await open(page);await choose(page);await sheet(page).getByRole('button',{name:'Link Harbour Grill to Dinner at the harbour'}).click();};
 for(status of [401,201]){
  await show('alice');await link();await expect.poll(()=>asked).toBe(status===401?1:2);
  await show('bob');await open(page);await choose(page);await expect(rowOf(page,'Harbour Grill')).toBeVisible();
  const late=page.waitForResponse(r=>r.request().method()==='POST');answer();await late;await page.waitForTimeout(200);
  // Bob's screen and his file stay open, nobody checks his session, and Alice's link is not among his.
  await expect(rowOf(page,'Harbour Grill')).toContainText('Possible match');await expect(sheet(page).getByText('Nothing linked in this trip yet.')).toBeVisible();
  expect(await page.evaluate(()=>(window as any).signedOut)).toEqual([]);
 }
 // The control: the same refusal for the person whose screen it is.
 status=401;await sheet(page).getByRole('button',{name:'Link Harbour Grill to Dinner at the harbour'}).click();await expect.poll(()=>asked).toBe(3);answer();
 await expect(sheet(page)).toHaveCount(0);expect(await page.evaluate(()=>(window as any).signedOut)).toEqual(['bob']);
});

test('an open file follows a change of language',async({page})=>{
 test.setTimeout(60_000);
 await mount(page);await open(page);await choose(page);
 const first=rowOf(page,'Harbour Grill');await expect(first).toContainText('Possible match');
 await page.evaluate(async()=>{const path='/apps/web/src/language.ts';(await import(path)).setLanguage('de');});
 const german=page.getByRole('dialog',{name:'Wise-Transaktionen'}),row=german.getByRole('listitem').filter({hasText:'Harbour Grill'});
 await expect(row).toContainText('Könnte passen');await expect(row).toContainText(',');
 // A refusal shown before the change is said again in the new language, not left in the old one.
 await german.getByLabel('Kontoauszug von Wise (CSV)').setInputFiles({name:'a.csv',mimeType:'text/csv',buffer:Buffer.from('a,b')});
 await expect(german.getByRole('alert')).toContainText('In der ersten Zeile');
 await page.evaluate(async()=>{const path='/apps/web/src/language.ts';(await import(path)).setLanguage('en');});
 await expect(sheet(page).getByRole('alert')).toContainText('in its first line');
});

// Every state of the screen in both languages, with amounts in currencies beyond euros and dollars.
const WORDS={
 en:{title:'Wise transactions',open:'Match Wise transactions',none:'Nothing linked in this trip yet.',file:'Wise statement (CSV)',status:['Ferry Line is linked to Ferry.','Unlinked from Ferry.'],
  link:(row:string,to:string)=>`Link ${row} to ${to}`,unlink:(row:string,to:string)=>`Unlink ${row} from ${to}`,confirm:'Unlink this transaction from Ferry? The expense itself does not change.',
  others:'Show 2 other transactions',pick:'Choose an expense for Lake Hotel',expense:'Expense',view:'4 transactions in view. 1 between your own balances or with Wise itself is left out.',
  ferry:['-£102.50','Tue 06.10.26','Possible matchFerry · €119.93 (£102.50) · Tue 06.10.26'],hotel:['-HUF 45,000.00','-JPY 18,000.00 at the shop'],now:'Expense: €119.93 (£102.50)',search:'Search',typed:'1234.56',big:'-€1,234.56',
  gone:'an expense that is no longer in this trip',voided:'voided',offline:'need a connection',failed:'Check your connection',retry:'Try again',refused:'It may have been voided',mark:'Linked to your Wise transaction-£102.50 · Tue 06.10.26Only you can see this.',openFerry:'Open Ferry',
  columns:['Statements (not the Transactions list)','Missing in its first line: “Amount”, “Merchant”.','Its first line has 1 column this app does not know.'],none23:'None of the 23 columns it should have is in its first line, such as “TransferWise ID”, “Date”.',
  twice:'More than once in its first line: “Note”.',line:'An amount is not in the expected form. Export the statement in English. (line 3)',hide:'Hide Ferry Line',hidden:'Show 1 hidden again'},
 de:{title:'Wise-Transaktionen',open:'Wise-Transaktionen zuordnen',none:'In dieser Reise ist noch nichts verknüpft.',file:'Kontoauszug von Wise (CSV)',status:['Ferry Line ist mit Ferry verknüpft.','Die Verknüpfung mit Ferry ist gelöst.'],
  link:(row:string,to:string)=>`${row} mit ${to} verknüpfen`,unlink:(row:string,to:string)=>`Verknüpfung lösen: ${row} und ${to}`,confirm:'Verknüpfung mit Ferry lösen? Die Ausgabe selbst ändert sich nicht.',
  others:'2 andere Transaktionen anzeigen',pick:'Ausgabe auswählen für Lake Hotel',expense:'Ausgabe',view:'4 Transaktionen zu sehen. 1 zwischen deinen eigenen Guthaben oder mit Wise selbst ist weggelassen.',
  ferry:['-102,50 £','Di 06.10.26','Könnte passenFerry · 119,93 € (102,50 £) · Di 06.10.26'],hotel:['-45.000,00 HUF','-18.000,00 JPY im Geschäft'],now:'Ausgabe: 119,93 € (102,50 £)',search:'Suchen',typed:'1234,56',big:'-1.234,56 €',
  gone:'Eine Ausgabe, die nicht mehr in dieser Reise ist',voided:'storniert',offline:'brauchst du eine Verbindung',failed:'Prüfe deine Verbindung',retry:'Noch einmal versuchen',refused:'Vielleicht wurde sie storniert',mark:'Mit deiner Wise-Transaktion verknüpft-102,50 £ · Di 06.10.26Nur du siehst das.',openFerry:'Ferry öffnen',
  columns:['Kontoauszüge (Statements), nicht die Liste der Transaktionen','In der ersten Zeile fehlt: „Amount“ und „Merchant“.','In der ersten Zeile steht 1 Spalte, die diese App nicht kennt.'],none23:'In der ersten Zeile steht keine der 23 Spalten, die es sein sollten, zum Beispiel „TransferWise ID“ und „Date“.',
  twice:'In der ersten Zeile steht mehr als einmal: „Note“.',line:'Ein Betrag hat nicht die erwartete Form. Exportiere den Kontoauszug auf Englisch. (Zeile 3)',hide:'Ferry Line ausblenden',hidden:'1 ausgeblendete wieder anzeigen'},
};
const PAID=statement(
 {'TransferWise ID':'CARD-2001','Date':'06-10-2026','Amount':'-102.50','Currency':'GBP','Merchant':'Ferry Line'},
 {'TransferWise ID':'CARD-2002','Date':'04-10-2026','Amount':'-98.10','Merchant':'Mountain Railway','Exchange To':'CHF','Exchange To Amount':'92.40'},
 {'TransferWise ID':'CARD-2003','Date':'05-10-2026','Amount':'-45000.00','Currency':'HUF','Merchant':'Lake Hotel','Exchange To':'JPY','Exchange To Amount':'18000.00'},
 {'TransferWise ID':'CARD-2004','Date':'02-10-2026','Amount':'-1234.56','Merchant':'Long Name Of A Shop At The Station'},
 {'TransferWise ID':'BALANCE-1','Transaction Details Type':'CONVERSION'},
);
const paidTrip=()=>{const base=trip();return {...base,rates:{GBP:1.17,CHF:1.0725},expenses:[...base.expenses,
 expense('ferry','Ferry',11993,'2026-10-06',{paid:{currency:'GBP',total:10250,rate:1.17}}),expense('rail','Railway',9910,'2026-10-04',{paid:{currency:'CHF',total:9240,rate:1.0725}})]};};
for(const [language,locale] of [['en','en-GB'],['de','de-DE']] as const)for(const [size,viewport] of [['phone',{width:375,height:667}],['desktop',{width:1366,height:900}]] as const)test.describe(`${language}, ${size}`,()=>{
 test.use({viewport,locale});test.setTimeout(90_000);
 const w=WORDS[language],text=(value:string|null)=>(value??'').replace(/[\u00a0\u202f]/g,' ');
 const dialog=(page:Page)=>page.getByRole('dialog',{name:w.title});
 const row=(page:Page,name:string)=>dialog(page).getByRole('listitem').filter({hasText:name});
 const pickFile=(page:Page,file:string)=>dialog(page).getByLabel(w.file).setInputFiles({name:'statement.csv',mimeType:'text/csv',buffer:Buffer.from(file)});
 const start=async(page:Page)=>{await page.getByRole('button',{name:w.open}).click();await expect(dialog(page)).toBeVisible();};
 /** Nothing is cut off or too small to tap, and every control has a name. */
 const fits=async(page:Page,name:string)=>{
  await shot(page,`${language}-${size}-${name}`);
  expect(await page.evaluate(()=>[...document.querySelectorAll<HTMLElement>('[role=dialog] *,.wise-card *')].filter(el=>{const box=el.getBoundingClientRect();return box.width>0&&(box.right>innerWidth+1||box.left<-1||el.matches('button')&&(el.scrollWidth>el.clientWidth+1||box.height<44));}).map(el=>el.textContent?.slice(0,60))),name).toEqual([]);
  expect((await new AxeBuilder({page}).include('.wise-card').include('[role=dialog]').analyze()).violations.map(v=>[v.id,v.nodes.map(n=>n.target)]),name).toEqual([]);
 };
 test('matches what was paid in other currencies',async({page})=>{
  const state=await mount(page,{trip:paidTrip()});
  await page.getByRole('region',{name:w.title}).scrollIntoViewIfNeeded();await shot(page,`${language}-${size}-1-card`);
  await start(page);await expect(dialog(page).getByText(w.none)).toBeVisible();await fits(page,'2-empty');
  await pickFile(page,PAID);
  await expect(dialog(page)).toContainText(w.view);
  for(const part of w.ferry)expect(text(await row(page,'Ferry Line').textContent())).toContain(part);
  await expect(dialog(page).getByRole('button',{name:w.link('Mountain Railway','Railway')})).toBeVisible();
  expect(writes(state)).toEqual([]);
  await row(page,'Ferry Line').scrollIntoViewIfNeeded();await fits(page,'3-suggested');
  await dialog(page).getByRole('button',{name:w.link('Ferry Line','Ferry')}).click();
  await expect(dialog(page).getByRole('status')).toHaveText(w.status[0]);
  expect(writes(state)).toEqual([['POST',{tripId:'trip',expenseId:'ferry',reference:'CARD-2001',date:'2026-10-06',amount:-10250,currency:'GBP'}]]);
  await fits(page,'4-linked');
  await dialog(page).getByRole('button',{name:w.others}).click();
  for(const part of w.hotel)expect(text(await row(page,'Lake Hotel').textContent())).toContain(part);
  await dialog(page).getByRole('button',{name:w.pick}).click();
  expect((await row(page,'Lake Hotel').getByLabel(w.expense).locator('option').allTextContents()).map(text)).toContain(w.ferry[2].replace(/^.*?Ferry/,'Ferry'));
  await row(page,'Lake Hotel').scrollIntoViewIfNeeded();await fits(page,'5-pick');
  await dialog(page).getByLabel(w.search).fill(w.typed);
  expect(text(await row(page,'Long Name').textContent())).toContain(w.big);await expect(row(page,'Lake Hotel')).toHaveCount(0);await fits(page,'6-search');
  await dialog(page).getByLabel(w.search).fill('');
  await dialog(page).getByRole('button',{name:w.hide}).click();await dialog(page).getByRole('button',{name:w.hidden}).click();
  const own=dialog(page).getByRole('listitem').filter({hasText:'CARD-2001'});
  expect(text(await own.textContent())).toContain(w.now);
  await dialog(page).evaluate(el=>el.scrollTo(0,0));await fits(page,'7-list');
  let asked='';page.once('dialog',d=>{asked=d.message();void d.accept();});
  await dialog(page).getByRole('button',{name:w.unlink('CARD-2001','Ferry')}).click();
  await expect(dialog(page).getByRole('status')).toHaveText(w.status[1]);expect(asked).toBe(w.confirm);
 });
 test('says what a refused file lacks',async({page})=>{
  await mount(page);await start(page);
  const alert=dialog(page).getByRole('alert'),header=FILE.slice(0,FILE.indexOf('\n'));
  await pickFile(page,FILE.replace(header,header.replace(',Amount,',',PRIVATE-COLUMN,').replace(',Merchant,',',')));
  for(const part of w.columns)await expect(alert).toContainText(part);
  await expect(dialog(page)).not.toContainText('PRIVATE');await alert.scrollIntoViewIfNeeded();await fits(page,'8-columns');
  await pickFile(page,'PRIVATE;file\n1;2');await expect(alert).toContainText(w.none23);await expect(dialog(page)).not.toContainText('PRIVATE');
  await pickFile(page,FILE.replace(header,header+',Note'));await expect(alert).toContainText(w.twice);
  await pickFile(page,statement({},{'Amount':'-84,00'}));await expect(alert).toHaveText(w.line);await alert.scrollIntoViewIfNeeded();await fits(page,'9-line');
 });
 test('shows lost expenses, a missing connection and refusals',async({page})=>{
  const link=(id:string,over:Partial<WiseLink>):WiseLink=>({id,tripId:'trip',expenseId:'old',reference:`CARD-${id}`,date:'2026-10-05',amount:-9900,currency:'EUR',...over});
  const state=await mount(page,{status:0,trip:paidTrip(),links:[link('1',{}),link('2',{expenseId:'missing',amount:-123_456_789,currency:'KWD'}),link('3',{expenseId:'ferry',date:'2026-10-06',amount:-10250,currency:'GBP'})]});
  await start(page);await expect(dialog(page).getByRole('alert')).toContainText(w.offline);await fits(page,'10-offline');
  state.status=200;await dialog(page).getByRole('button',{name:w.retry}).click();
  await expect(dialog(page).getByRole('listitem').filter({hasText:'Cancelled tour'})).toContainText(w.voided);await expect(dialog(page)).toContainText(w.gone);await fits(page,'11-lost');
  await pickFile(page,PAID);
  const again=dialog(page).getByRole('button',{name:w.link('Mountain Railway','Railway')});
  state.status=0;await again.click();await expect(row(page,'Mountain Railway').getByRole('alert')).toContainText(w.failed);
  state.status=400;await again.click();await expect(row(page,'Mountain Railway').getByRole('alert')).toContainText(w.refused);
  await row(page,'Mountain Railway').scrollIntoViewIfNeeded();await fits(page,'12-refused');
  state.status=200;await page.keyboard.press('Escape');await expect(dialog(page)).toHaveCount(0);
  await page.goto('/trips/trip/spend');await page.getByRole('button',{name:w.openFerry}).click();
  const mark=page.locator('.wise-mark');await expect(mark).toBeVisible();expect(text(await mark.textContent())).toBe(w.mark);await mark.scrollIntoViewIfNeeded();await shot(page,`${language}-${size}-13-expense`);
 });
});
