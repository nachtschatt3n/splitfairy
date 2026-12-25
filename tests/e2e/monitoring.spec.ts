import AxeBuilder from '@axe-core/playwright';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {expect,test,type Locator,type Page,type TestInfo} from '@playwright/test';
import {FUNCTIONS,PAGES,type Crash,type DayReport,type StatisticsList,type WindowCount} from '../../packages/domain/src/monitoring.js';
import {ADMIN} from './env.js';
import {ownServer} from './own-server.js';
import {iso,openSection,operatorCode,shot,signInAsAdmin,unique,withAdminLock} from './helpers.js';

// Answers are changed by page.route, which does not see what a service worker asks for.
test.use({serviceWorkers:'block'});
/** Nothing outside the screen, every control big enough for a finger, and nothing for axe to say. */
async function sound(page:Page,within:string){
 const layout=await page.evaluate(selector=>{
  const wide=document.documentElement.clientWidth,parts=[...document.querySelector(selector)!.querySelectorAll<HTMLElement>('*')].filter(e=>e.getClientRects().length);
  return {scroll:document.documentElement.scrollWidth-wide,out:parts.filter(e=>e.getBoundingClientRect().right>wide+1).map(e=>e.className||e.tagName),
   wide:parts.filter(e=>e.matches('table')&&e.getBoundingClientRect().width>e.parentElement!.clientWidth-parseFloat(getComputedStyle(e.parentElement!).paddingLeft)*2+1).map(e=>e.parentElement!.textContent),
   cut:parts.filter(e=>e.matches('button')&&e.scrollWidth>e.clientWidth+1).map(e=>e.textContent),small:parts.filter(e=>e.matches('button,summary')&&e.getBoundingClientRect().height<43.5).map(e=>e.textContent)};
 },within);
 expect(layout).toEqual({scroll:0,out:[],wide:[],cut:[],small:[]});
 for(const colorScheme of ['dark','light'] as const){
  await page.emulateMedia({colorScheme,reducedMotion:'reduce'});
  expect((await new AxeBuilder({page}).include(within).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations.map(v=>[colorScheme,v.id,v.nodes.map(n=>n.target)])).toEqual([]);
 }
}
/** A person with an account of their own, because an answer belongs to it, and one trip. */
async function person(page:Page,info:TestInfo,email=`usage-${crypto.randomUUID()}@splitfairy.test`){
 await signInAsAdmin(page);const trip=await(await page.request.post('/api/v1/trips',{data:{name:unique(info,'Usage'),start:iso(0),end:iso(3)}})).json();
 expect(await page.request.post(`/api/v1/trips/${trip.id}/invites`,{data:{email,role:'member'}})).toBeOK();
 await page.request.post('/api/v1/auth/logout');
 const again=async(to:Page)=>{
  await expect(await to.request.post('/api/v1/auth/verify',{data:{email,code:operatorCode(email),name:'Robin'}})).toBeOK();
  const {invites}={invites:await(await to.request.get('/api/v1/invites')).json() as {id:string}[]};for(const {id} of invites)await to.request.post(`/api/v1/invites/${id}/accept`);
 };
 await again(page);return {trip:trip.id as string,again};
}
const DAY='/api/v1/statistics',KEY='splitfairy-statistics';
function days(page:Page){const sent:{body:DayReport;headers:Record<string,string>;status:number}[]=[];page.on('response',r=>{const q=r.request();if(new URL(q.url()).pathname===DAY)sent.push({body:q.postDataJSON(),headers:q.headers(),status:r.status()});});return sent;}
const card=(page:Page)=>page.getByRole('region',{name:'Would you help make Splitfairy better?'}),setting=(page:Page)=>page.getByRole('region',{name:'Improve the app',exact:true});
const front=(page:Page)=>page.evaluate(()=>{document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'));});
type Kept={owner:string;day:string;now:Pick<DayReport,'pages'|'functions'|'starts'>;done:object[]};
const kept=(page:Page)=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)??'null'),KEY) as Promise<Kept|null>;
/** What was counted until now becomes that of a day that is over. */
const nextDay=(page:Page)=>page.evaluate(key=>localStorage.setItem(key,JSON.stringify({...JSON.parse(localStorage.getItem(key)!),day:'2026-01-05'})),KEY);
const add=async(page:Page,item:string)=>{await page.getByRole('textbox',{name:'Add to the list'}).fill(item);await page.keyboard.press('Enter');await expect(page.getByRole('checkbox',{name:item})).toBeVisible();};

test('P06 P07 nothing is counted before a yes, and then one device sends each day once',async({page,browser},info)=>{
 test.setTimeout(150_000);const sent=days(page),{trip,again}=await person(page,info);
 await page.goto('/trips');await expect(card(page)).toBeVisible();await page.goto(`/trips/${trip}`);await expect(card(page)).toBeVisible();
 // The last thing on the page, and not a dialog.
 expect(await card(page).evaluate(e=>e===document.querySelector('main')!.lastElementChild)).toBe(true);await expect(page.getByRole('dialog')).toHaveCount(0);
 await front(page);await page.waitForTimeout(300);expect(sent).toEqual([]);expect(await kept(page)).toBeNull();
 await card(page).scrollIntoViewIfNeeded();await sound(page,'.statistics-card');await shot(page,info,'question-today');
 // By keyboard.
 await card(page).getByRole('button',{name:'Yes, gladly'}).focus();await page.keyboard.press('Enter');
 await expect(page.getByText('Your answer is saved.')).toBeFocused();await expect(card(page)).toHaveCount(0);await shot(page,info,'question-kept');
 // Pages and forms when they open, not when the one below shows again, and functions when they are finished.
 await openSection(page,'Shop');await add(page,'Synthetic bread');const item=page.getByRole('checkbox',{name:/Synthetic bread/});await item.click();await expect(item).toBeChecked();
 await openSection(page,'Settle');await expect(page.getByRole('button',{name:'Download CSV'})).toHaveCount(0);const before=await kept(page);
 // Wise leaves no trace, not even that something was opened.
 await page.getByRole('button',{name:'Match Wise transactions'}).click();await page.getByRole('dialog').getByRole('button',{name:'Close'}).click();await expect(page.getByRole('dialog')).toHaveCount(0);expect(await kept(page)).toEqual(before);
 // Not finished: only the form counts.
 await page.goto(`/trips/${trip}`);await expect(page.getByRole('heading',{level:1})).toBeVisible();await page.getByRole('main').getByRole('button',{name:'Add something'}).click();await page.getByRole('dialog').getByRole('button',{name:'Close'}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect.poll(async()=>Object.values((await kept(page))!.now.starts)).toEqual([1]);
 const {now}=(await kept(page))!;expect(now).toMatchObject({pages:{shopping:1,balances:1,today:1,add:1},functions:{shoppingItemAdded:1,shoppingItemTicked:1}});expect(sent).toEqual([]);
 await nextDay(page);await front(page);await expect.poll(()=>sent.length).toBe(1);const {width,height}=page.viewportSize()!;
 expect(sent[0].status).toBe(204);
 expect(sent[0].body).toEqual({...now,width:Math.round(width/10)*10,height:Math.round(height/10)*10,ratio:expect.any(Number),device:info.project.name.startsWith('desktop')?'computer':'phone',browser:expect.any(String),system:expect.any(String),language:'en',installed:false});
 await front(page);await page.reload();await expect(page.getByRole('main')).toBeVisible();await front(page);await page.goto('/trips');await expect(page.getByRole('region',{name:'Your trips'})).toBeVisible();await page.waitForTimeout(300);
 expect(sent).toHaveLength(1);await expect(card(page)).toHaveCount(0);
 // Another device of the same account is not asked, and counts by itself.
 const context=await browser.newContext({...info.project.use,serviceWorkers:'block'});
 try{
  const other=await context.newPage(),there=days(other);await again(other);await other.goto('/trips');await expect.poll(async()=>(await kept(other))?.now.pages).toEqual({trips:1});await expect(card(other)).toHaveCount(0);
  await nextDay(other);await front(other);await expect.poll(()=>there.map(x=>x.status)).toEqual([204]);
  // Taken back there, this one is refused, deletes what it has and stops.
  await other.goto('/account');await setting(other).getByRole('button',{name:'No, thanks'}).click();await expect(setting(other)).toContainText('It is not counted how you use the app.');expect(await kept(other)).toBeNull();
  const asked=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/me');await nextDay(page);await front(page);await asked;expect(sent.map(x=>x.status)).toEqual([204,403]);
  await expect.poll(()=>kept(page)).toBeNull();await openTrip(page,trip);expect(await kept(page)).toBeNull();await front(page);await page.waitForTimeout(300);expect(sent).toHaveLength(2);
 }finally{await context.close();}
});
const openTrip=async(page:Page,trip:string)=>{await page.goto(`/trips/${trip}`);await expect(page.getByRole('heading',{level:1})).toBeVisible();};

test('P06 after a no nobody is asked again, here or on another device, and nothing is counted',async({page,browser},info)=>{
 test.setTimeout(90_000);const sent=days(page),{trip,again}=await person(page,info);
 await page.goto('/trips');await card(page).scrollIntoViewIfNeeded();await shot(page,info,'question-trips');
 // An answer that does not get through is not taken for one.
 await page.route('**/api/v1/me/statistics',route=>route.abort());await card(page).getByRole('button',{name:'No, thanks'}).click();await expect(card(page).getByRole('alert')).toBeVisible();await page.unroute('**/api/v1/me/statistics');
 await card(page).getByRole('button',{name:'No, thanks'}).click();await expect(page.getByText('Your answer is saved.')).toBeFocused();
 for(const path of [`/trips/${trip}`,'/trips']){await page.goto(path);await expect(page.getByRole('heading',{level:1})).toBeVisible();await front(page);await expect(card(page)).toHaveCount(0);}
 const context=await browser.newContext({...info.project.use,serviceWorkers:'block'});
 try{const other=await context.newPage();const there=days(other);await again(other);await openTrip(other,trip);await other.waitForTimeout(300);await expect(card(other)).toHaveCount(0);expect(await kept(other)).toBeNull();expect(there).toEqual([]);}finally{await context.close();}
 expect(sent).toEqual([]);expect(await kept(page)).toBeNull();
 // Changed on the account page.
 await page.goto('/account');const part=setting(page);await expect(part.getByRole('button',{name:'No, thanks'})).toHaveAttribute('aria-pressed','true');await sound(page,'.statistics-setting');await part.scrollIntoViewIfNeeded();await shot(page,info,'setting');
 await part.getByRole('button',{name:'Yes, gladly'}).click();await expect(part).toContainText('It is counted how you use the app.');await openTrip(page,trip);await expect.poll(async()=>(await kept(page))?.now.pages).toEqual({today:1});
 // Signing out deletes it.
 await page.goto('/account');await page.getByRole('main').getByRole('button',{name:'Sign out'}).click();await expect(page.getByLabel('Email address')).toBeVisible();expect(await kept(page)).toBeNull();expect(sent).toEqual([]);
});

test('P06 without a connection the question waits, the app counts on, and each day is sent later',async({page},info)=>{
 const sent=days(page),{trip}=await person(page,info);await page.goto('/trips');await expect(card(page)).toBeVisible();
 await page.context().setOffline(true);await expect(card(page)).toHaveCount(0);await page.context().setOffline(false);await expect(card(page)).toBeVisible();
 await card(page).getByRole('button',{name:'Yes, gladly'}).click();await expect(page.getByText('Your answer is saved.')).toBeVisible();
 await page.goto('/account');await page.getByRole('checkbox',{name:/Allow offline access/}).click();await openTrip(page,trip);await openSection(page,'Shop');
 await page.context().setOffline(true);await add(page,'Synthetic milk');await expect.poll(async()=>(await kept(page))!.now.functions).toEqual({shoppingItemAdded:1});
 await nextDay(page);await openSection(page,'Plan');await front(page);await page.waitForTimeout(300);expect(sent).toEqual([]);expect(await kept(page)).toMatchObject({now:{pages:{plan:1},functions:{}},done:[{functions:{shoppingItemAdded:1}}]});
 // The change that waited is sent, too, and does not count again.
 await page.context().setOffline(false);await expect.poll(()=>sent.map(x=>[x.status,x.body.functions])).toEqual([[204,{shoppingItemAdded:1}]]);
 await expect.poll(async()=>(await(await page.request.get(`/api/v1/trips/${trip}`)).json()).trip.shopping.length).toBe(1);expect(await kept(page)).toMatchObject({now:{pages:{plan:1},functions:{}},done:[]});
});

test('P07 a function that failed does not count, and nothing waits for the counting',async({page},info)=>{
 const {trip}=await person(page,info);await page.goto('/trips');await card(page).getByRole('button',{name:'Yes, gladly'}).click();await expect(page.getByText('Your answer is saved.')).toBeVisible();
 await openTrip(page,trip);await openSection(page,'Shop');
 await page.route('**/commands',route=>route.fulfill({status:500,json:{error:'Synthetic'}}));const field=page.getByRole('textbox',{name:'Add to the list'});await field.fill('Synthetic salt');const refused=page.waitForResponse('**/commands');await page.keyboard.press('Enter');await refused;await page.waitForTimeout(300);
 expect((await kept(page))!.now.functions).toEqual({});await page.unroute('**/commands');
 // The route never answers, and the storage is full: the app goes on.
 await page.route(`**${DAY}`,()=>undefined);await nextDay(page);await front(page);await page.evaluate(()=>{Storage.prototype.setItem=()=>{throw new DOMException('full','QuotaExceededError');};});
 await openSection(page,'Plan');await expect(page.getByRole('heading',{level:1})).toBeVisible();await openSection(page,'Shop');await add(page,'Synthetic pepper');await expect(page.getByText('Something went wrong.')).toHaveCount(0);
});

const AT='2026-10-03T18:30:00.000Z';
const row=(n:number,more:Partial<Crash>={}):Crash=>({id:`c${n}`,kind:'error',class:'TypeError',place:`apps/web/src/expenses.tsx:${100+n}`,count:n,firstAt:'2026-10-01T08:00:00.000Z',lastAt:AT,firstBuild:'Ab_1-c',lastBuild:'Xy_2-d',at:['index-Xy_2-d.js:14:20331','index-Xy_2-d.js:9:1204'],screen:'expenses',browser:'safari',system:'ios',...more});
const seen=(width:number,height:number,ratio:WindowCount['ratio'],device:WindowCount['device'],days:number):WindowCount=>({width,height,ratio,device,days});
const CRASHES=[row(1,{count:14}),row(2,{kind:'screen',class:'Other',place:'index-AbCdEfGh.js:14:203312',firstBuild:'Ab_1-c',lastBuild:'Ab_1-c',screen:'today'}),row(3,{kind:'promise',class:'QuotaExceededError',place:null,at:[],firstBuild:null,lastBuild:null,screen:'photo',browser:'other',system:'other'})];
const USED:StatisticsList={counts:{
 page:PAGES.slice(0,13).map((name,i)=>({name,count:Math.round(1280/(i+1)**2)})),function:FUNCTIONS.map((name,i)=>({name,count:60-i})),start:[{name:'under2s',count:38},{name:'under1s',count:21},{name:'longer',count:2}],
 browser:[{name:'safari',count:41},{name:'chrome',count:12},{name:'other',count:1}],system:[{name:'ios',count:44},{name:'windows',count:10}],language:[{name:'de',count:50},{name:'en',count:4}],installed:[{name:'app',count:37},{name:'tab',count:17}]},
 windows:[seen(390,660,3,'phone',41),seen(1370,900,1.25,'computer',12),seen(820,1180,2,'tablet',3),seen(3840,2160,1,'computer',1)],windowsTotal:4};
const NOTHING:StatisticsList={counts:{page:[],function:[],start:[],browser:[],system:[],language:[],installed:[]},windows:[],windowsTotal:0};
/** The overview with these answers; `null` never comes and a number is a refusal. */
async function overview(page:Page,crashes:object|number|null,used:object|number|null){
 for(const [path,answer] of [['crashes',crashes],['statistics',used]] as const){await page.unroute(`**/api/v1/admin/${path}`);await page.route(`**/api/v1/admin/${path}`,route=>answer===null?undefined:typeof answer==='number'?route.fulfill({status:answer,json:{error:'Synthetic'}}):route.fulfill({json:answer}));}
 await page.goto('/account/reports');
}
for(const viewport of [{width:320,height:568},{width:375,height:667},{width:1366,height:900}])for(const locale of ['en-GB','de-DE'])test.describe(`${locale}, ${viewport.width}px`,()=>{
 test.use({locale,viewport});const de=locale==='de-DE',say=(en:string,german:string)=>de?german:en,label=`${locale.slice(0,2)}-${viewport.width}`;
 test('P03 P06 the administrator reads both parts, and the question fits',async({page},info)=>{
  test.setTimeout(120_000);await withAdminLock(async()=>expect(await page.request.post('/api/v1/auth/verify',{data:{email:ADMIN,code:operatorCode(ADMIN),name:'Ana'}})).toBeOK());
  await overview(page,{crashes:[...CRASHES,...Array.from({length:9},(_,i)=>row(i+10))],total:240},USED);
  const crashes=page.getByRole('region',{name:say('Crashes','Abstürze')}),used=page.getByRole('region',{name:say('How the app is used','So wird die App genutzt')}),part=(en:string,german:string)=>used.getByRole('region',{name:say(en,german),exact:true});
  const first=crashes.getByRole('listitem',{name:'TypeError'}).first();
  for(const text of ['apps/web/src/expenses.tsx:101',say('Expenses · 14 times','Ausgaben · 14-mal'),say('Builds Ab_1-c to Xy_2-d','Builds Ab_1-c bis Xy_2-d')])await expect(first).toContainText(text);
  await expect(crashes).toContainText(say('Anyone can send an invented crash.','Jeder kann einen erfundenen Absturz senden.'));await expect(crashes).toContainText(say('Only 12 of 240 are listed.','Nur 12 von 240 stehen in der Liste.'));
  await expect(crashes.locator('.crash-list>li')).toHaveCount(10);await crashes.getByRole('button',{name:say('Show all 12: Crashes','Alle 12 zeigen: Abstürze')}).click();await expect(crashes.locator('.crash-list>li')).toHaveCount(12);
  await first.getByText(say('Details','Einzelheiten')).click();await expect(first).toContainText('index-Xy_2-d.js:9:1204');
  const cells=(table:Locator)=>table.getByRole('row').evaluateAll(rows=>rows.slice(1).map(r=>[...r.querySelectorAll('th,td')].map(c=>c.textContent)));
  const pages=part('Pages','Seiten'),functions=part('Functions','Funktionen');expect((await cells(pages)).slice(0,2)).toEqual([[say('List of trips','Liste der Reisen'),'1280'],[say('Account','Konto'),'320']]);
  await expect(functions.getByRole('row')).toHaveCount(11);const all=functions.getByRole('button',{name:say('Show all 27: Functions','Alle 27 zeigen: Funktionen')});await all.focus();await page.keyboard.press('Enter');await expect(functions.getByRole('row')).toHaveCount(28);
  expect(await cells(part('Start of the app','Start der App'))).toEqual([[say('Under 1 second','Unter 1 Sekunde'),'21'],[say('1 to 2 seconds','1 bis 2 Sekunden'),'38'],[say('10 seconds or more','10 Sekunden oder mehr'),'2']]);
  expect(await cells(part('Devices','Geräte'))).toEqual([['Browser'],['Safari','41'],['Chrome','12'],[say('Another one','Unbekannt'),'1'],['System'],[say('iPhone or iPad','iPhone oder iPad'),'44'],['Windows','10'],
   [say('Language of the app','Sprache der App')],[say('German','Deutsch'),'50'],[say('English','Englisch'),'4'],[say('Opened as','Geöffnet als')],[say('An app on the home screen','App auf dem Startbildschirm'),'37'],[say('A page in the browser','Seite im Browser'),'17']]);
  const windows=part('Window sizes','Fenstergrößen');await expect(windows.getByRole('row').nth(1)).toContainText(say('Phone · density 3','Handy · Dichte 3'));
  expect((await cells(windows)).map(row=>row.slice(1))).toEqual([['41',say('Yes','Ja')],['12',say('Yes','Ja')],['3',say('Yes','Ja')],['1',say('No','Nein')]]);
  await expect(used).toContainText(say('With few people, a size or a time can still show who it was.','Bei wenigen Personen kann eine Größe oder eine Zeit trotzdem zeigen, wer es war.'));
  await sound(page,'main');await crashes.evaluate(e=>e.scrollIntoView());await shot(page,info,`crashes-${label}`);
  for(const [name,where] of [['pages',used],['starts',part('Start of the app','Start der App')],['devices',part('Devices','Geräte')],['windows',windows]] as const){await where.evaluate(e=>e.scrollIntoView());await shot(page,info,`used-${name}-${label}`);}
  await page.emulateMedia({colorScheme:'dark'});await used.evaluate(e=>e.scrollIntoView());await shot(page,info,`used-dark-${label}`);await page.emulateMedia({colorScheme:'light'});
  // Deleted by keyboard; the first answer fails.
  let tries=0;await page.route('**/api/v1/admin/crashes/c1',route=>++tries===1?route.fulfill({status:500,json:{error:'x'}}):route.fulfill({status:404,json:{error:'gone',code:'CRASH_NOT_FOUND'}}));page.on('dialog',d=>void d.accept());
  const remove=first.getByRole('button',{name:say('Delete TypeError','TypeError löschen')});await remove.focus();await page.keyboard.press('Enter');await expect(first.getByRole('alert')).toBeVisible();
  await page.keyboard.press('Enter');await expect(crashes.getByRole('status')).toHaveText(say('The crash is deleted.','Der Absturz ist gelöscht.'));await expect(crashes.locator('.crash-list>li')).toHaveCount(11);await expect(crashes.getByRole('heading',{level:2})).toBeFocused();
  // Each part has its own empty, failed and loading state.
  await overview(page,{crashes:[],total:0},500);await expect(crashes).toContainText(say('No crashes','Keine Abstürze'));await expect(used.getByRole('alert')).toHaveText(say('How the app is used could not be loaded.','Die Nutzung konnte nicht geladen werden.'));await sound(page,'main');
  await crashes.evaluate(e=>e.scrollIntoView());await shot(page,info,`states-${label}`);
  await page.unroute('**/api/v1/admin/statistics');await page.route('**/api/v1/admin/statistics',route=>route.fulfill({json:NOTHING}));await used.getByRole('button',{name:say('Try again','Noch einmal versuchen')}).click();await expect(used).toContainText(say('Nothing counted yet','Noch nichts gezählt'));await used.evaluate(e=>e.scrollIntoView());await shot(page,info,`used-empty-${label}`);
  await overview(page,500,null);await expect(crashes.getByRole('alert')).toBeVisible();await expect(used.getByRole('status')).toHaveText(say('Loading how the app is used…','Nutzung wird geladen…'));
  // The question and the setting, whatever this account has answered.
  await page.route('**/api/v1/me',async route=>{const {statistics:_,...me}=await(await route.fetch()).json();await route.fulfill({json:me});});
  const trip=await(await page.request.post('/api/v1/trips',{data:{name:unique(info,'Texts'),start:iso(0),end:iso(3)}})).json();
  for(const [path,name] of [[`/trips/${trip.id}`,'today'],['/trips','trips']]){await page.goto(path);await expect(page.locator('.statistics-card')).toBeVisible();await page.waitForLoadState('networkidle').catch(()=>{});await page.locator('.statistics-card').evaluate(e=>e.scrollIntoView({block:'end'}));await page.evaluate(()=>window.scrollBy(0,120));await sound(page,'.statistics-card');await shot(page,info,`question-${name}-${label}`);}
  await page.goto('/account');await expect(page.locator('.statistics-setting')).toBeVisible();await sound(page,'.statistics-setting');await page.locator('.statistics-setting').evaluate(e=>e.scrollIntoView({block:'center'}));await shot(page,info,`setting-${label}`);
 });
});

const PRIVATE='Synthetic private text 1234.56';
/** The text of the source at a place of the overview. */
const source=(place:string|null)=>{const [,file,line]=/^(apps\/web\/src\/[\w/-]+\.tsx?):(\d+)$/.exec(place??'')??[];expect(file,place??'no place').toBeTruthy();return readFileSync(file,'utf8').split('\n')[Number(line)-1];};
test('P03 P06 a crash of each kind reaches the overview once with its line, and only the use after a yes is counted',async({browser},info)=>{
 test.setTimeout(150_000);
 const server=await ownServer(),device={...info.project.use,baseURL:server.origin,serviceWorkers:'block' as const},open=async()=>{const page=await(await browser.newContext(device)).newPage();page.setDefaultTimeout(20_000);return page;};
 try{
  const admin=await open();await server.signIn(admin,ADMIN,'Ana');
  const reports=(page:Page)=>{const answers:number[]=[];page.on('response',r=>{if(new URL(r.url()).pathname==='/api/v1/crashes')answers.push(r.status());});return answers;};
  // Three faults in the built app, signed in, each on two loads of the page. All say something private.
  const screen=await open(),sentScreen=reports(screen);await server.signIn(screen,ADMIN,'Ana');
  await screen.route('**/api/v1/trips',route=>route.fulfill({json:[{id:'x',name:PRIVATE,start:null,end:null,archived:false}]}));
  const loading=await open(),sentLoading=reports(loading);await server.signIn(loading,ADMIN,'Ana');
  await loading.addInitScript(text=>Object.defineProperty(HTMLElement.prototype,'lang',{configurable:true,set(){throw new RangeError(text);}}),PRIVATE);
  const promise=await open(),sentPromise=reports(promise);await server.signIn(promise,ADMIN,'Ana');
  await promise.addInitScript(text=>{const real=HTMLElement.prototype.focus;HTMLElement.prototype.focus=function(options){if(this.matches('.feedback-button'))throw new TypeError(text);real.call(this,options);};},PRIVATE);
  for(const n of [1,2]){
   await screen.goto('/trips');await expect(screen.getByRole('alert')).toContainText('Something went wrong.');await expect.poll(()=>sentScreen.length).toBe(n);
   await loading.goto('/trips');await expect.poll(()=>sentLoading.length).toBe(n);
   await promise.goto('/trips');await promise.getByRole('banner').getByRole('button',{name:'Send feedback'}).dispatchEvent('click');await expect.poll(()=>sentPromise.length).toBe(n);
  }
  expect([...sentScreen,...sentLoading,...sentPromise]).toEqual(Array(6).fill(204));
  const {crashes,total}=await(await admin.request.get('/api/v1/admin/crashes')).json() as {crashes:Crash[];total:number};expect(total).toBe(3);
  const of=(kind:Crash['kind'])=>crashes.find(crash=>crash.kind===kind)!;
  expect(crashes.map(({kind,class:name,count,screen})=>[kind,name,count,screen]).sort()).toEqual([['error','RangeError',2,'other'],['promise','TypeError',2,'trips'],['screen','TypeError',2,'trips']]);
  expect(source(of('error').place)).toContain('document.documentElement.lang=');expect(source(of('promise').place)).toContain('from?.focus(');expect(source(of('screen').place)).toContain('trip.start');
  // The random ID and the two times are left out, because 1234 can be in them by chance.
  const db=new DatabaseSync(server.database);try{
   const rows=db.prepare('SELECT * FROM client_crashes').all().map(({id,first,last,...rest})=>{expect(id).toMatch(/^[0-9a-f-]{36}$/);for(const time of [first,last])expect(Math.abs(Number(time)-Date.now())).toBeLessThan(300_000);return rest;});
   expect(rows).toHaveLength(3);expect(JSON.stringify(rows)).not.toMatch(/Synthetic|1234|organizer|Ana/);
  }finally{db.close();}
  // The log comes through a pipe, so its last lines can arrive after the answer.
  const logged=()=>server.log().split('\n').slice(0,-1).filter(line=>line.includes('client_crash')).map(line=>JSON.parse(line));
  await expect.poll(()=>logged().reduce((sum,line)=>sum+line.count,0)).toBe(6);const lines=logged();expect(server.log()).not.toMatch(/Synthetic private|1234\.56/);
  expect(new Set(lines.map(line=>Object.keys(line).join()))).toEqual(new Set(['level,time,pid,hostname,event,kind,class,screen,build,count,msg']));
  // As the administrator sees them. One that is deleted is gone, also after loading again.
  await admin.goto('/account/reports');const part=admin.getByRole('region',{name:'Crashes'}),row=(crash:Crash)=>part.getByRole('listitem').filter({hasText:crash.place!});
  for(const crash of crashes){await expect(row(crash)).toHaveCount(1);await expect(row(crash)).toContainText('2 times');}
  await part.scrollIntoViewIfNeeded();await shot(admin,info,'real-crashes');
  admin.on('dialog',d=>void d.accept());await row(of('promise')).getByRole('button',{name:'Delete TypeError'}).click();await expect(row(of('promise'))).toHaveCount(0);await admin.reload();await expect(row(of('error'))).toHaveCount(1);await expect(row(of('promise'))).toHaveCount(0);

  // Use: one person says yes, another no, each with two devices.
  const {id}=await(await admin.request.post('/api/v1/trips',{data:{name:'Usage',start:iso(0),end:iso(3)}})).json(),visit=async(page:Page)=>{for(const path of ['/trips',`/trips/${id}`]){await page.goto(path);await expect(page.getByRole('heading',{level:1})).toBeVisible();}};
  /** A day passes on this device, if it counts at all. */
  const pass=async(page:Page)=>{if(await kept(page))await nextDay(page);await front(page);await page.waitForTimeout(300);};
  const used=async()=>{const {counts,windows}=await(await admin.request.get('/api/v1/admin/statistics')).json() as StatisticsList;return {trips:counts.page.find(x=>x.name==='trips')?.count??0,today:counts.page.find(x=>x.name==='today')?.count??0,added:counts.function.find(x=>x.name==='shoppingItemAdded')?.count??0,days:windows.reduce((sum,x)=>sum+x.days,0)};};
  const {width,height}=admin.viewportSize()!;
  for(const [email,answer,after] of [['yes@splitfairy.test','Yes, gladly',[{trips:2,today:2,added:1,days:1},{trips:3,today:3,added:2,days:2}]],['no@splitfairy.test','No, thanks',[{trips:3,today:3,added:2,days:2},{trips:3,today:3,added:2,days:2}]]] as const){
   expect(await admin.request.post(`/api/v1/trips/${id}/invites`,{data:{email,role:'member'}})).toBeOK();
   const first=await open(),second=await open(),sent=[first,second].map(days),shop=async(page:Page,item:string)=>{
    await openSection(page,'Shop');const saved=page.waitForResponse('**/commands');await add(page,`${item} ${email}`);await saved;
    // It counts when the server has it.
    if(await kept(page))await expect.poll(async()=>(await kept(page))!.now.functions).toEqual({shoppingItemAdded:1});
   };
   await server.signIn(first,email,'Robin');for(const invite of await(await first.request.get('/api/v1/invites')).json())await first.request.post(`/api/v1/invites/${invite.id}/accept`);
   const before=await used();await visit(first);await shop(first,'Synthetic salt');await visit(first);await pass(first);expect(sent,'before the answer').toEqual([[],[]]);
   // Also a report that somebody makes by hand.
   expect((await first.request.post(`${server.origin}${DAY}`,{data:{pages:{today:1},functions:{},starts:{},width:390,height:660,ratio:3,device:'phone',browser:'safari',system:'ios',language:'en',installed:false}})).status()).toBe(403);
   expect(await used(),'before the answer').toEqual(before);
   await card(first).getByRole('button',{name:answer,exact:true}).click();await expect(first.getByText('Your answer is saved.')).toBeVisible();await visit(first);await visit(first);await shop(first,'Synthetic tea');await pass(first);await pass(first);await expect.poll(used).toEqual(after[0]);
   await server.signIn(second,email,'Robin');await visit(second);await expect(card(second)).toHaveCount(0);await shop(second,'Synthetic rice');await pass(second);await expect.poll(used).toEqual(after[1]);
   expect(sent.map(all=>all.length)).toEqual(answer==='No, thanks'?[0,0]:[1,1]);
  }
  // What the server keeps says neither who it was nor what belongs together.
  const stored=new DatabaseSync(server.database);try{
   const counts=stored.prepare('SELECT * FROM statistic_counts').all(),windows=stored.prepare('SELECT * FROM window_counts').all();
   expect(new Set(counts.map(x=>Object.keys(x).join()))).toEqual(new Set(['week,kind,name,count']));expect(windows.map(({week,...x})=>Object.keys(x).join())).toEqual(['width,height,ratio,device,count']);
   // The packing list opens on the way to the shopping list.
   expect(counts.filter(x=>x.kind==='page').map(x=>x.name).sort()).toEqual(['packing','shopping','today','trips']);expect(JSON.stringify([counts,windows])).not.toMatch(/Robin|splitfairy\.test|Synthetic|wise/i);
  }finally{stored.close();}
  await admin.reload();const overview=admin.getByRole('region',{name:'How the app is used'});await expect(overview.getByRole('region',{name:'Pages'}).getByRole('row').nth(1)).toContainText('3');await expect(overview.getByRole('region',{name:'Functions'}).getByRole('row').nth(1)).toHaveText('Shopping item added2');
  await expect(overview.getByRole('region',{name:'Window sizes'}).getByRole('row').nth(1)).toContainText(`${Math.round(width/10)*10} × ${Math.round(height/10)*10}`);await overview.scrollIntoViewIfNeeded();await shot(admin,info,'real-usage');
 }finally{await server.close();for(const context of browser.contexts())await context.close();}
});
