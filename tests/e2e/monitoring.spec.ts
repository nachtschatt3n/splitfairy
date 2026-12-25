import AxeBuilder from '@axe-core/playwright';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {expect,test,type Page,type TestInfo} from '@playwright/test';
import type {Crash,SizeCount} from '../../packages/domain/src/monitoring.js';
import {ADMIN} from './env.js';
import {ownServer} from './own-server.js';
import {createTrip,iso,operatorCode,shot,signInAsAdmin,unique} from './helpers.js';

// Answers are changed by page.route, which does not see what a service worker asks for.
test.use({serviceWorkers:'block'});
/** Nothing outside the screen, every control big enough for a finger, and nothing for axe to say. */
async function sound(page:Page,within:string){
 const layout=await page.evaluate(selector=>{
  const wide=document.documentElement.clientWidth,parts=[...document.querySelector(selector)!.querySelectorAll<HTMLElement>('*')].filter(e=>e.getClientRects().length);
  return {scroll:document.documentElement.scrollWidth-wide,out:parts.filter(e=>e.getBoundingClientRect().right>wide+1).map(e=>e.className||e.tagName),
   cut:parts.filter(e=>e.matches('button')&&e.scrollWidth>e.clientWidth+1).map(e=>e.textContent),small:parts.filter(e=>e.matches('button,summary')&&e.getBoundingClientRect().height<43.5).map(e=>e.textContent)};
 },within);
 expect(layout).toEqual({scroll:0,out:[],cut:[],small:[]});
 for(const colorScheme of ['dark','light'] as const){
  await page.emulateMedia({colorScheme,reducedMotion:'reduce'});
  expect((await new AxeBuilder({page}).include(within).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations.map(v=>[colorScheme,v.id,v.nodes.map(n=>n.target)])).toEqual([]);
 }
}
/** A person with an account of their own, because an answer belongs to it, and one trip. */
async function person(page:Page,info:TestInfo,email=`screens-${crypto.randomUUID()}@splitfairy.test`){
 await signInAsAdmin(page);const trip=await(await page.request.post('/api/v1/trips',{data:{name:unique(info,'Sizes'),start:iso(0),end:iso(3)}})).json();
 expect(await page.request.post(`/api/v1/trips/${trip.id}/invites`,{data:{email,role:'member'}})).toBeOK();
 await page.request.post('/api/v1/auth/logout');
 const again=async(to:Page)=>{
  await expect(await to.request.post('/api/v1/auth/verify',{data:{email,code:operatorCode(email),name:'Robin'}})).toBeOK();
  const {invites}={invites:await(await to.request.get('/api/v1/invites')).json() as {id:string}[]};for(const {id} of invites)await to.request.post(`/api/v1/invites/${id}/accept`);
 };
 await again(page);return {trip:trip.id as string,again};
}
function counts(page:Page){const sent:{body:object;headers:Record<string,string>;status?:number}[]=[];page.on('response',r=>{const q=r.request();if(new URL(q.url()).pathname==='/api/v1/screens')sent.push({body:q.postDataJSON(),headers:q.headers(),status:r.status()});});return sent;}
const card=(page:Page,name='May Splitfairy count your screen size?')=>page.getByRole('region',{name});
const front=(page:Page)=>page.evaluate(()=>{document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'));});

test('P06 nothing is counted before a yes, and then one device counts once a day',async({page,browser},info)=>{
 test.setTimeout(120_000);const sent=counts(page),{trip,again}=await person(page,info);
 await page.goto('/trips');await expect(card(page)).toBeVisible();await page.goto(`/trips/${trip}`);await expect(card(page)).toBeVisible();
 // The last thing on the page, and not a dialog.
 expect(await card(page).evaluate(e=>e===document.querySelector('main')!.lastElementChild)).toBe(true);await expect(page.getByRole('dialog')).toHaveCount(0);
 await front(page);await page.waitForTimeout(300);expect(sent).toEqual([]);
 await card(page).scrollIntoViewIfNeeded();await sound(page,'.screens-card');await shot(page,info,'question-today');
 // By keyboard.
 await card(page).getByRole('button',{name:'Yes'}).focus();await page.keyboard.press('Enter');
 await expect(page.getByText('Your answer is saved.')).toBeFocused();await expect(card(page)).toHaveCount(0);await shot(page,info,'question-kept');
 await expect.poll(()=>sent.length).toBe(1);const {width,height}=page.viewportSize()!;
 expect(sent[0]).toMatchObject({status:204,body:{width:Math.round(width/10)*10,height:Math.round(height/10)*10,device:info.project.name.startsWith('desktop')?'computer':'phone'}});expect(Object.keys(sent[0].body)).toEqual(['width','height','ratio','device']);
 await front(page);await page.reload();await expect(page.getByRole('main')).toBeVisible();await front(page);await page.goto('/trips');await expect(page.getByRole('region',{name:'Your trips'})).toBeVisible();await page.waitForTimeout(300);
 expect(sent).toHaveLength(1);await expect(card(page)).toHaveCount(0);
 // Another device of the same account is not asked, and counts by itself.
 const context=await browser.newContext({...info.project.use,serviceWorkers:'block'});
 try{
  const other=await context.newPage(),there=counts(other);await again(other);await other.goto('/trips');await expect.poll(()=>there.map(x=>x.status)).toEqual([204]);await expect(card(other)).toHaveCount(0);
  // Taken back there, this one stops, although it still has the yes.
  await other.goto('/account');await card2(other).getByRole('button',{name:'No'}).click();await expect(card2(other)).toContainText('Your screen size is not counted.');
  await page.evaluate(()=>localStorage.removeItem('splitfairy-screens-day'));
  const asked=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/me');await front(page);await asked;await expect.poll(()=>sent.at(-1)?.status).toBe(403);
  await page.waitForTimeout(200);const before=sent.length;await front(page);await page.waitForTimeout(300);expect(sent).toHaveLength(before);
 }finally{await context.close();}
});
const card2=(page:Page)=>page.getByRole('region',{name:'Screen size',exact:true});

test('P06 after a no nobody is asked again, here or on another device, and nothing is sent',async({page,browser},info)=>{
 test.setTimeout(90_000);const sent=counts(page),{trip,again}=await person(page,info);
 await page.goto('/trips');await card(page).scrollIntoViewIfNeeded();await shot(page,info,'question-trips');
 // An answer that does not get through is not taken for one.
 await page.route('**/api/v1/me/screens',route=>route.abort());await card(page).getByRole('button',{name:'No'}).click();await expect(card(page).getByRole('alert')).toBeVisible();await page.unroute('**/api/v1/me/screens');
 await card(page).getByRole('button',{name:'No'}).click();await expect(page.getByText('Your answer is saved.')).toBeFocused();
 for(const path of [`/trips/${trip}`,'/trips']){await page.goto(path);await expect(page.getByRole('heading',{level:1})).toBeVisible();await front(page);await expect(card(page)).toHaveCount(0);}
 const context=await browser.newContext({...info.project.use,serviceWorkers:'block'});
 try{const other=await context.newPage();const there=counts(other);await again(other);await other.goto(`/trips/${trip}`);await expect(other.getByRole('heading',{level:1})).toBeVisible();await other.waitForTimeout(300);await expect(card(other)).toHaveCount(0);expect(there).toEqual([]);}finally{await context.close();}
 expect(sent).toEqual([]);
 // Changed on the account page.
 await page.goto('/account');const setting=card2(page);await expect(setting.getByRole('button',{name:'No'})).toHaveAttribute('aria-pressed','true');await sound(page,'.screens-setting');await setting.scrollIntoViewIfNeeded();await shot(page,info,'setting');
 await setting.getByRole('button',{name:'Yes'}).click();await expect(setting).toContainText('Your screen size is counted.');await expect.poll(()=>sent.map(x=>x.status)).toEqual([204]);
});

test('P06 the question waits while there is no connection',async({page},info)=>{
 await person(page,info);await page.goto('/trips');await expect(card(page)).toBeVisible();
 await page.context().setOffline(true);await expect(card(page)).toHaveCount(0);await page.context().setOffline(false);await expect(card(page)).toBeVisible();
});

const AT='2026-10-03T18:30:00.000Z';
const row=(n:number,more:Partial<Crash>={}):Crash=>({id:`c${n}`,kind:'error',class:'TypeError',place:`apps/web/src/expenses.tsx:${100+n}`,count:n,firstAt:'2026-10-01T08:00:00.000Z',lastAt:AT,firstBuild:'Ab_1-c',lastBuild:'Xy_2-d',at:['index-Xy_2-d.js:14:20331','index-Xy_2-d.js:9:1204'],screen:'expenses',browser:'safari',system:'ios',...more});
const size=(width:number,height:number,ratio:SizeCount['ratio'],device:SizeCount['device'],days:number):SizeCount=>({width,height,ratio,device,days});
const CRASHES=[row(1,{count:14}),row(2,{kind:'screen',class:'Other',place:'index-AbCdEfGh.js:14:203312',firstBuild:'Ab_1-c',lastBuild:'Ab_1-c',screen:'today'}),row(3,{kind:'promise',class:'QuotaExceededError',place:null,at:[],firstBuild:null,lastBuild:null,screen:'photo',browser:'other',system:'other'})];
const SIZES=[size(390,660,3,'phone',41),size(1370,900,1.25,'computer',12),size(820,1180,2,'tablet',3),size(3840,2160,1,'computer',1)];
/** The overview with these answers; `null` never comes and a number is a refusal. */
async function overview(page:Page,crashes:object|number|null,sizes:object|number|null){
 for(const [path,answer] of [['crashes',crashes],['screens',sizes]] as const){await page.unroute(`**/api/v1/admin/${path}`);await page.route(`**/api/v1/admin/${path}`,route=>answer===null?undefined:typeof answer==='number'?route.fulfill({status:answer,json:{error:'Synthetic'}}):route.fulfill({json:answer}));}
 await page.goto('/account/reports');
}
for(const viewport of [{width:375,height:667},{width:1366,height:900}])for(const locale of ['en-GB','de-DE'])test.describe(`${locale}, ${viewport.width}px`,()=>{
 test.use({locale,viewport});const de=locale==='de-DE',say=(en:string,german:string)=>de?german:en,label=`${locale.slice(0,2)}-${viewport.width}`;
 test('P03 P06 the administrator reads both parts, and the question fits',async({page},info)=>{
  test.setTimeout(120_000);await expect(await page.request.post('/api/v1/auth/verify',{data:{email:'organizer@splitfairy.test',code:operatorCode('organizer@splitfairy.test'),name:'Ana'}})).toBeOK();
  await overview(page,{crashes:[...CRASHES,...Array.from({length:9},(_,i)=>row(i+10))],total:240},{sizes:SIZES,total:4});
  const crashes=page.getByRole('region',{name:say('Crashes','Abstürze')}),sizes=page.getByRole('region',{name:say('Screen sizes','Bildschirmgrößen')});
  const first=crashes.getByRole('listitem',{name:'TypeError'}).first();
  for(const text of ['apps/web/src/expenses.tsx:101',say('Expenses · 14 times','Ausgaben · 14-mal'),say('Builds Ab_1-c to Xy_2-d','Builds Ab_1-c bis Xy_2-d')])await expect(first).toContainText(text);
  await expect(crashes).toContainText(say('Anyone can send an invented crash.','Jeder kann einen erfundenen Absturz senden.'));await expect(crashes).toContainText(say('Only 12 of 240 are listed.','Nur 12 von 240 stehen in der Liste.'));
  await expect(crashes.locator('.crash-list>li')).toHaveCount(10);await crashes.getByRole('button',{name:say('Show all 12','Alle 12 zeigen')}).click();await expect(crashes.locator('.crash-list>li')).toHaveCount(12);
  await first.getByText(say('Details','Einzelheiten')).click();await expect(first).toContainText('index-Xy_2-d.js:9:1204');
  await expect(sizes.getByRole('row')).toHaveCount(5);await expect(sizes.getByRole('row').nth(1)).toContainText(say('Phone · density 3','Handy · Dichte 3'));
  expect(await sizes.getByRole('row').evaluateAll(rows=>rows.slice(1).map(r=>[...r.querySelectorAll('td')].map(c=>c.textContent)))).toEqual([['41',say('Yes','Ja')],['12',say('Yes','Ja')],['3',say('Yes','Ja')],['1',say('No','Nein')]]);
  await sound(page,'main');await crashes.evaluate(e=>e.scrollIntoView());await shot(page,info,`crashes-${label}`);await sizes.evaluate(e=>e.scrollIntoView());await shot(page,info,`sizes-${label}`);
  // Deleted by keyboard; the first answer fails.
  let tries=0;await page.route('**/api/v1/admin/crashes/c1',route=>++tries===1?route.fulfill({status:500,json:{error:'x'}}):route.fulfill({status:404,json:{error:'gone',code:'CRASH_NOT_FOUND'}}));page.on('dialog',d=>void d.accept());
  const remove=first.getByRole('button',{name:say('Delete TypeError','TypeError löschen')});await remove.focus();await page.keyboard.press('Enter');await expect(first.getByRole('alert')).toBeVisible();
  await page.keyboard.press('Enter');await expect(crashes.getByRole('status')).toHaveText(say('The crash is deleted.','Der Absturz ist gelöscht.'));await expect(crashes.locator('.crash-list>li')).toHaveCount(11);await expect(crashes.getByRole('heading',{level:2})).toBeFocused();
  // Each part has its own empty, failed and loading state.
  await overview(page,{crashes:[],total:0},500);await expect(crashes).toContainText(say('No crashes','Keine Abstürze'));await expect(sizes.getByRole('alert')).toHaveText(say('The screen sizes could not be loaded.','Die Bildschirmgrößen konnten nicht geladen werden.'));await sound(page,'main');
  await crashes.evaluate(e=>e.scrollIntoView());await shot(page,info,`states-${label}`);
  await page.unroute('**/api/v1/admin/screens');await page.route('**/api/v1/admin/screens',route=>route.fulfill({json:{sizes:[],total:0}}));await sizes.getByRole('button',{name:say('Try again','Noch einmal versuchen')}).click();await expect(sizes).toContainText(say('Nothing counted yet','Noch nichts gezählt'));
  await overview(page,500,null);await expect(crashes.getByRole('alert')).toBeVisible();await expect(sizes.getByRole('status')).toHaveText(say('Loading screen sizes…','Bildschirmgrößen werden geladen…'));
  // The question and the setting, whatever this account has answered.
  await page.route('**/api/v1/me',async route=>{const {screens:_,...me}=await(await route.fetch()).json();await route.fulfill({json:me});});
  const trip=await(await page.request.post('/api/v1/trips',{data:{name:unique(info,'Texts'),start:iso(0),end:iso(3)}})).json();
  for(const [path,name] of [[`/trips/${trip.id}`,'today'],['/trips','trips']]){await page.goto(path);await expect(page.locator('.screens-card')).toBeVisible();await page.waitForLoadState('networkidle').catch(()=>{});await page.locator('.screens-card').evaluate(e=>e.scrollIntoView({block:'end'}));await page.evaluate(()=>window.scrollBy(0,120));await sound(page,'.screens-card');await shot(page,info,`question-${name}-${label}`);}
  await page.goto('/account');await expect(page.locator('.screens-setting')).toBeVisible();await sound(page,'.screens-setting');await page.locator('.screens-setting').evaluate(e=>e.scrollIntoView({block:'center'}));await shot(page,info,`setting-${label}`);
 });
});

const PRIVATE='Synthetic private text 1234.56';
/** The text of the source at a place of the overview. */
const source=(place:string|null)=>{const [,file,line]=/^(apps\/web\/src\/[\w/-]+\.tsx?):(\d+)$/.exec(place??'')??[];expect(file,place??'no place').toBeTruthy();return readFileSync(file,'utf8').split('\n')[Number(line)-1];};
test('P03 P06 a crash of each kind reaches the overview once with its line, and only the devices of a yes are counted',async({browser},info)=>{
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

  // Sizes: one person says yes, another no, each with two devices.
  const {id}=await(await admin.request.post('/api/v1/trips',{data:{name:'Sizes',start:iso(0),end:iso(3)}})).json(),visit=async(page:Page)=>{for(const path of ['/trips',`/trips/${id}`]){await page.goto(path);await expect(page.getByRole('heading',{level:1})).toBeVisible();await front(page);}await page.waitForTimeout(300);};
  const counted=async()=>{await admin.reload();const table=admin.getByRole('region',{name:'Screen sizes'});await expect(table.getByRole('heading',{level:2})).toBeVisible();await expect(table.getByText('Loading screen sizes…')).toHaveCount(0);return table.getByRole('row').evaluateAll(rows=>rows.slice(1).map(r=>r.querySelector('td')!.textContent));};
  const {width,height}=admin.viewportSize()!;
  for(const [email,answer,days] of [['yes@splitfairy.test','Yes',['1','2']],['no@splitfairy.test','No',['2','2']]] as const){
   expect(await admin.request.post(`/api/v1/trips/${id}/invites`,{data:{email,role:'member'}})).toBeOK();
   const first=await open(),second=await open();
   await server.signIn(first,email,'Robin');for(const invite of await(await first.request.get('/api/v1/invites')).json())await first.request.post(`/api/v1/invites/${invite.id}/accept`);
   const before=await counted();await visit(first);expect(await counted(),'before the answer').toEqual(before);
   await card(first).getByRole('button',{name:answer,exact:true}).click();await expect(first.getByText('Your answer is saved.')).toBeVisible();await visit(first);await visit(first);expect(await counted()).toEqual([days[0]]);
   await server.signIn(second,email,'Robin');await visit(second);await visit(second);await expect(card(second)).toHaveCount(0);expect(await counted()).toEqual([days[1]]);
  }
  await expect(admin.getByRole('region',{name:'Screen sizes'}).getByRole('row').nth(1)).toContainText(`${Math.round(width/10)*10} × ${Math.round(height/10)*10}`);await shot(admin,info,'real-sizes');
 }finally{await server.close();for(const context of browser.contexts())await context.close();}
});
