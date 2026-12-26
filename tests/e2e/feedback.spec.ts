import AxeBuilder from '@axe-core/playwright';
import {expect,test,type Page} from '@playwright/test';
import {REPORT_LIMITS,REPORT_NUMBER} from '../../packages/domain/src/reports.js';
import {DatabaseSync} from 'node:sqlite';
import {ADMIN} from './env.js';
import {ownServer} from './own-server.js';
import {statement} from '../support/wise-statement.js';
import {addFamily,addPerson,createTrip,invite,isPhone,iso,openExpenseForm,openSection,operatorCode,shot,signInAsAdmin,tripList,unique,withAdminLock} from './helpers.js';

// Answers are changed by page.route, which does not see what a service worker asks for.
test.use({serviceWorkers:'block'});
const form=(page:Page)=>page.getByRole('dialog').last();
const topButton=(page:Page,name='Send feedback')=>page.getByRole('banner').getByRole('button',{name,exact:true});
const number=(page:Page)=>form(page).locator('.feedback-number strong');
const reported=(page:Page,report:string)=>page.getByRole('article',{name:report});
type Sent={submission:string;kind:string;text:string;technical:{screen:string;screens:string[];errors:{class:string}[];requests:{route:string}[]};picture?:string};
function watch(page:Page){const sent:Sent[]=[];page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname==='/api/v1/feedback')sent.push(r.postDataJSON());});return sent;}
// One administrator sends in all tests of all projects, and an account may keep only a few new reports an hour: each test takes its own back.
const sentBy=new WeakMap<Page,Sent[]>();
test.beforeEach(({page})=>{sentBy.set(page,watch(page));});
test.afterEach(async({page})=>{for(const id of new Set(sentBy.get(page)?.map(s=>s.submission)))expect([200,404]).toContain((await page.request.delete(`/api/v1/feedback/${id}`)).status());});
/** Nothing outside the screen, every control big enough for a finger, and nothing for axe to say. */
async function sound(page:Page,within:string,judged=within){
 const layout=await page.evaluate(selector=>{
  const wide=document.documentElement.clientWidth,all=[...document.querySelectorAll(selector)].at(-1)!,parts=[...all.querySelectorAll<HTMLElement>('*')].filter(e=>e.getClientRects().length);
  return {scroll:document.documentElement.scrollWidth-wide,out:parts.filter(e=>e.getBoundingClientRect().right>wide+1).map(e=>e.className||e.tagName),
   cut:parts.filter(e=>e.matches('button,a.btn')&&e.scrollWidth>e.clientWidth+1).map(e=>e.textContent),
   small:parts.filter(e=>e.matches('button,summary,input,textarea,a.btn')).map(e=>e.closest('label')??e).filter(e=>e.getBoundingClientRect().height<43.5).map(e=>e.textContent)};
 },within);
 expect(layout).toEqual({scroll:0,out:[],cut:[],small:[]});
 for(const colorScheme of ['dark','light'] as const){
  await page.emulateMedia({colorScheme,reducedMotion:'reduce'});
  expect((await new AxeBuilder({page}).include(judged).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations.map(v=>[colorScheme,v.id,v.nodes.map(n=>n.target)])).toEqual([]);
 }
}
async function write(page:Page,text:string){await form(page).getByRole('textbox').fill(text);}

test('P04 P05 feedback above an open expense form names it, shows its picture, and leaves what was typed',async({page},info)=>{
 test.setTimeout(120_000);await page.setViewportSize({width:375,height:667});
 const sent=watch(page);
 await signInAsAdmin(page);await createTrip(page,unique(info,'Feedback'),iso(0),iso(3));await openSection(page,'People');
 await addFamily(page,'Cedar');await addPerson(page,'Robin','Cedar');await openSection(page,'Spend');
 const expense=await openExpenseForm(page);await expense.getByRole('textbox').first().fill('Marked dinner');
 await page.getByRole('dialog').getByRole('button',{name:'Send feedback'}).click();
 await expect(form(page).getByRole('heading',{name:'Send feedback'})).toBeVisible();await expect(form(page).getByRole('textbox')).toBeFocused();
 await expect(form(page).getByRole('checkbox',{name:'Send this picture too'})).toBeChecked();
 await expect.poll(()=>form(page).getByRole('img').evaluate((img:HTMLImageElement)=>img.naturalWidth)).toBeGreaterThan(300);
 await expect(form(page).getByRole('button',{name:'Send feedback'})).toHaveCount(0);
 await shot(page,info,'feedback-form');
 await form(page).getByText('What is sent along').click();await expect(form(page).locator('dl')).toContainText('New expense');await expect(form(page).locator('dl')).toContainText('Your name and email address');
 await sound(page,'[role=dialog]');await shot(page,info,'feedback-along');
 // Without words it is not sent.
 await form(page).getByRole('button',{name:'Send',exact:true}).click();await expect(form(page).getByRole('alert')).toHaveText('Write a few words first');expect(sent).toHaveLength(0);
 await write(page,'The split is wrong.');await form(page).getByRole('button',{name:'Send',exact:true}).click();
 await expect(form(page).getByRole('heading',{name:'Thank you!'})).toBeVisible();await expect(number(page)).toHaveText(REPORT_NUMBER);
 await expect(form(page).getByText('Your feedback has arrived.')).toBeFocused();
 await sound(page,'[role=dialog]');await shot(page,info,'feedback-sent');
 expect(sent).toHaveLength(1);expect(sent[0].technical.screen).toBe('newExpense');expect(sent[0].technical.screens.at(-1)).toBe('newExpense');
 expect(Buffer.from(sent[0].picture!,'base64').subarray(0,2).toString('hex')).toBe('ffd8');
 expect(JSON.stringify({...sent[0],picture:''})).not.toMatch(/Marked|Feedback |[0-9a-f-]{36}.*[0-9a-f-]{36}/);
 // Taken back, it is gone for the administrator too.
 const report=(await number(page).textContent())!;page.once('dialog',d=>d.accept());
 await form(page).getByRole('button',{name:'Take it back'}).click();await expect(form(page).getByText('Your feedback is deleted.')).toBeFocused();
 await form(page).getByRole('button',{name:'Done'}).click();
 await expect(page.getByRole('dialog')).toHaveCount(1);await expect(expense.getByRole('textbox').first()).toHaveValue('Marked dinner');
 // Back closes the form below, as it would without the report.
 await page.goBack();await expect(page.getByRole('dialog')).toHaveCount(0);
 const list=await (await page.request.get('/api/v1/admin/feedback')).json();expect(list.reports.map((r:{number:string})=>r.number)).not.toContain(report);
});

test('P04 one tap opens the form from every section, the trip list and the account page',async({page},info)=>{
 test.setTimeout(120_000);await page.setViewportSize({width:375,height:667});
 await signInAsAdmin(page);
 const opens=async(name:string,picture=true)=>{
  const before=page.url();await topButton(page).click();await expect(form(page).getByRole('textbox')).toBeVisible();
  await expect(form(page).getByRole('checkbox',{name:'Send this picture too'})).toHaveCount(picture?1:0);
  await expect(form(page).getByText('The picture did not work.')).toHaveCount(0);
  await expect(form(page).locator('dl dd').nth(1)).toHaveText(name);
  await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);await expect(topButton(page)).toBeFocused();expect(page.url()).toBe(before);
 };
 await opens('List of trips');await sound(page,'.topbar','.feedback-button');await shot(page,info,'top-trips');
 await createTrip(page,unique(info,'A trip with a rather long name'),iso(0),iso(3));
 for(const [section,name] of [['Today','Today'],['Plan','Plan'],['Pack','Packing'],['Shop','Shopping'],['Spend','Expenses'],['Settle','Balances'],['People','People']] as const){await openSection(page,section);await opens(name);}
 await sound(page,'.topbar','.feedback-button');await shot(page,info,'top-trip');
 await page.goto('/account');await opens('Account',false);
 await page.getByRole('region',{name:'Feedback',exact:true}).getByRole('button',{name:'Send feedback'}).click();await expect(form(page).getByRole('textbox')).toBeFocused();
});

test('P05 a picture that takes too long is given up, and the form says so',async({page})=>{
 await signInAsAdmin(page);await page.evaluate(()=>{HTMLCanvasElement.prototype.toBlob=function(){/* never answers */};});
 const started=Date.now();await topButton(page).click();await expect(topButton(page)).toHaveAttribute('aria-busy','true');
 await expect(form(page).getByText('The picture did not work. You can send your feedback without it.')).toBeVisible();
 expect(Date.now()-started).toBeGreaterThan(REPORT_LIMITS.pictureWaitMs-200);await expect(form(page).getByRole('checkbox')).toHaveCount(0);await expect(form(page).getByRole('textbox')).toBeFocused();
});

test('P04 without a connection the text and the picture stay, and a lost answer makes one report',async({page},info)=>{
 test.setTimeout(90_000);
 const sent=watch(page);await signInAsAdmin(page);
 let mode:'offline'|'lost'|'on'='offline';
 await page.route('**/api/v1/feedback',async route=>{if(mode==='offline')return route.abort('internetdisconnected');if(mode==='lost'){await route.fetch();return route.abort('connectionreset');}return route.continue();});
 await topButton(page).click();await write(page,'The list is empty.');await form(page).getByRole('button',{name:'Something is wrong'}).click();
 const send=form(page).getByRole('button',{name:'Send',exact:true});
 await send.click();await expect(form(page).getByRole('alert')).toContainText('Your text stays here.');
 await expect(form(page).getByRole('textbox')).toHaveValue('The list is empty.');await expect(form(page).getByRole('img')).toBeVisible();await shot(page,info,'feedback-offline');
 mode='lost';await send.click();await expect.poll(()=>sent.length).toBe(2);await expect(form(page).getByRole('alert')).toBeVisible();
 // Closed by mistake: the text is still there, and it is still the same report.
 await form(page).getByRole('button',{name:'Close'}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
 mode='on';await topButton(page).click();await expect(form(page).getByRole('textbox')).toHaveValue('The list is empty.');
 const shown=(await form(page).getByRole('img').getAttribute('src'))!,held=()=>page.evaluate(src=>new Promise(done=>{const image=new Image();image.onload=()=>done(true);image.onerror=()=>done(false);image.src=src;}),shown);expect(await held()).toBe(true);
 await form(page).getByRole('checkbox',{name:'Send this picture too'}).uncheck();await expect(form(page).getByRole('img')).toHaveCount(0);
 await form(page).getByRole('button',{name:'Send',exact:true}).click();await expect(number(page)).toBeVisible();
 expect(new Set(sent.map(s=>s.submission)).size).toBe(1);expect(sent.map(s=>!!s.picture)).toEqual([true,true,false]);
 const report=(await number(page).textContent())!,{reports}=await (await page.request.get('/api/v1/admin/feedback')).json();
 expect(reports.filter((r:{text:string;number:string})=>r.number===report)).toMatchObject([{text:'The list is empty.',picture:false,technical:{screen:'trips'}}]);
 // Sent means gone from here.
 await form(page).getByRole('button',{name:'Done'}).click();expect(await held()).toBe(false);await topButton(page).click();await expect(form(page).getByRole('textbox')).toHaveValue('');
});

test('P04 the crash screen offers a report in words only, and stays when the form fails',async({page},info)=>{
 test.setTimeout(90_000);
 const sent=watch(page);await signInAsAdmin(page);
 // The answer has a shape the app cannot draw.
 const broken=async()=>{await page.route('**/api/v1/trips',route=>route.request().method()==='GET'?route.fulfill({json:[{id:'x',name:{'Marked name':1},start:iso(0),end:iso(1),archived:false}]}):route.continue());await page.goto('/trips');await expect(page.getByText('Something went wrong.')).toBeVisible();};
 await page.route(/\/assets\/feedback-[\w-]+\.js/,route=>route.abort());
 await broken();await page.getByRole('button',{name:'Report this problem'}).click();
 await expect(form(page).getByRole('heading',{name:'The form did not open'})).toBeVisible();await form(page).getByRole('button',{name:'Close'}).click();
 await expect(page.getByRole('button',{name:'Reload Splitfairy'})).toBeVisible();
 await page.unroute(/\/assets\/feedback-[\w-]+\.js/);await broken();await shot(page,info,'crash');
 await page.getByRole('button',{name:'Report this problem'}).click();
 await expect(form(page).getByText('Tell us what you did just before.')).toBeVisible();await expect(form(page).getByRole('checkbox')).toHaveCount(0);await expect(form(page).getByText('The picture did not work.')).toHaveCount(0);
 await write(page,'I opened the list.');await sound(page,'[role=dialog]');await form(page).getByRole('button',{name:'Send',exact:true}).click();await expect(number(page)).toBeVisible();
 expect(sent[0]).not.toHaveProperty('picture');expect(sent[0].technical.screen).toBe('trips');expect(sent[0].technical.screens.at(-1)).toBe('crash');expect(sent[0].technical.errors.map(e=>e.class)).toContain('Error');expect(JSON.stringify(sent[0])).not.toContain('Marked');
 await form(page).getByRole('button',{name:'Done'}).click();
 await page.unroute('**/api/v1/trips');await page.getByRole('button',{name:'Reload Splitfairy'}).click();await expect(tripList(page)).toBeVisible();
});

test('P04 when the session has ended the text can be copied',async({page})=>{
 await signInAsAdmin(page);
 await page.route('**/api/v1/feedback',route=>route.fulfill({status:401,json:{error:'Sign in required',code:'SIGN_IN'}}));
 await topButton(page).click();await write(page,'A long thought.');await form(page).getByRole('button',{name:'Send',exact:true}).click();
 await expect(form(page).getByRole('alert')).toHaveText('Sign in again to send this. Copy your text first.');
 await page.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{value:{writeText:async(text:string)=>{(window as unknown as {clip:string}).clip=text;}}});});
 await form(page).getByRole('button',{name:'Copy text'}).click();await expect(form(page).getByRole('button',{name:'Copied'})).toBeVisible();
 expect(await page.evaluate(()=>(window as unknown as {clip:string}).clip)).toBe('A long thought.');
});

test('P04 a viewer reports a problem and only the administrator reads, answers, finishes and deletes it',async({page,browser},info)=>{
 test.setTimeout(150_000);await page.setViewportSize({width:375,height:667});
 const email=`reader-${crypto.randomUUID()}@splitfairy.test`,words=`Marked words ${crypto.randomUUID()}`;
 await signInAsAdmin(page);const name=unique(info,'Shared');await createTrip(page,name,iso(0),iso(3));await openSection(page,'People');await invite(page,email,'viewer');
 const context=await browser.newContext({...info.project.use,viewport:{width:375,height:667}});let report='';
 try{
  const reader=await context.newPage();await expect(await reader.request.post('/api/v1/auth/verify',{data:{email,code:operatorCode(email),name:'Alex Reader'}})).toBeOK();
  await reader.goto('/');await reader.getByRole('button',{name:'Accept invitation'}).click();await reader.getByRole('button',{name:new RegExp(name)}).click();await openSection(reader,'Spend');
  await topButton(reader).click();await write(reader,words);await form(reader).getByRole('button',{name:'Send',exact:true}).click();report=(await number(reader).textContent())!;
  // The address shows them their own account, and nothing of the overview.
  await reader.goto('/account/reports');await expect(reader.getByRole('heading',{name:'Your account',level:1})).toBeVisible();await expect(reader.getByText('Reports (admin)')).toHaveCount(0);await expect(reader.getByText(report)).toHaveCount(0);
 }finally{await context.close();}
 // The way of the mail, and the way from the account page.
 await page.goto('/account');const card=page.getByRole('region',{name:'Reports (admin)'});await expect(card).toContainText(/\d+ open report/);await card.getByRole('button',{name:'Open reports'}).click();
 await expect(page).toHaveURL(/\/account\/reports$/);await expect(page.getByRole('heading',{name:'Reports',level:1})).toBeFocused();
 await page.goBack();await expect(card).toBeVisible();await page.goto('/account/reports');
 const mine=reported(page,report);await expect(mine).toContainText(words);await expect(mine).toContainText('Alex Reader');await expect(mine).toContainText(email);await expect(mine).toContainText('Expenses');
 await mine.scrollIntoViewIfNeeded();await expect.poll(()=>mine.getByRole('img').evaluate((img:HTMLImageElement)=>img.naturalWidth)).toBeGreaterThan(300);
 await mine.evaluate(e=>e.scrollIntoView());await shot(page,info,'reports');
 await mine.getByText('Technical details').click();await expect(mine.locator('dl')).toContainText('GET /api/v1/trips');await sound(page,'main');
 await expect(mine.getByRole('link',{name:'Answer by email'})).toHaveAttribute('href',`mailto:${email}?subject=${encodeURIComponent(`Your Splitfairy feedback ${report}`)}`);
 await page.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{value:{writeText:async(text:string)=>{(window as unknown as {clip:string}).clip=text;}}});});
 await mine.getByRole('button',{name:'Copy for GitHub'}).click();await expect(mine.getByRole('status')).toContainText('no name, text or picture');
 const clip=await page.evaluate(()=>(window as unknown as {clip:string}).clip);expect(clip).toContain(report);expect(clip).not.toMatch(/Marked|Alex|splitfairy\.test/);
 await shot(page,info,'reports-actions');
 // By keyboard.
 await mine.getByRole('button',{name:'Done'}).focus();await page.keyboard.press('Enter');
 await expect(page.getByRole('status').filter({hasText:`${report} is done.`})).toBeVisible();await expect(page.getByRole('heading',{name:'Reports',level:1})).toBeFocused();await expect(mine).toBeHidden();
 await page.getByText(/^Done \(\d+\)$/).click();await mine.getByRole('button',{name:'Open again'}).click();await expect(mine.getByRole('button',{name:'Done'})).toBeVisible();
 page.once('dialog',d=>d.accept());await mine.getByRole('button',{name:'Delete'}).click();await expect(mine).toHaveCount(0);await expect(page.getByRole('status').filter({hasText:`${report} is deleted.`})).toBeVisible();
});

for(const viewport of [{width:375,height:667},{width:1366,height:900}])test.describe(`auf Deutsch, ${viewport.width}px`,()=>{
 test.use({locale:'de-DE',viewport});
 test('P04 Feedback, Dank und Übersicht',async({page},info)=>{
  test.setTimeout(90_000);
  // A new code replaces that of another worker.
  await withAdminLock(async()=>expect(await page.request.post('/api/v1/auth/verify',{data:{email:ADMIN,code:operatorCode(ADMIN),name:'Ana'}})).toBeOK());
  await page.goto('/trips');
  // By keyboard from the top bar to the number.
  await topButton(page,'Feedback senden').focus();await page.keyboard.press('Enter');await expect(form(page).getByRole('textbox',{name:'Was ist passiert? Was hast du erwartet?'})).toBeFocused();
  await page.keyboard.type('Der Betrag fehlt.');await expect(form(page).getByRole('checkbox',{name:'Dieses Bild mitsenden'})).toBeChecked();await sound(page,'[role=dialog]');await shot(page,info,`de-form-${viewport.width}`);
  await form(page).getByText('Was mitgesendet wird').click();await sound(page,'[role=dialog]');
  await form(page).getByRole('button',{name:'Senden',exact:true}).focus();await page.keyboard.press('Enter');
  await expect(form(page).getByRole('heading',{name:'Danke!'})).toBeVisible();await sound(page,'[role=dialog]');await shot(page,info,`de-sent-${viewport.width}`);
  const report=(await number(page).textContent())!;await form(page).getByRole('button',{name:'Fertig'}).click();
  await page.goto('/account');await expect(page.getByRole('region',{name:'Meldungen (Admin)'})).toContainText(/offene Meldung/);await sound(page,'main');await page.getByRole('region',{name:'Meldungen (Admin)'}).evaluate(e=>e.scrollIntoView({block:'end'}));await shot(page,info,`de-account-${viewport.width}`);
  await page.goto('/account/reports');await expect(reported(page,report)).toContainText('Der Betrag fehlt.');await reported(page,report).getByText('Technische Angaben').click();await sound(page,'main');await shot(page,info,`de-reports-${viewport.width}`);
 });
});

test('P02 P04 P05 from a fault on a phone to one mail, the report and its line in the log',async({page,browser},info)=>{
 test.setTimeout(240_000);test.skip(!isPhone(page),'A journey on a phone');
 // The mail goes out one minute after a start.
 const server=await ownServer(),use={...info.project.use,baseURL:server.origin,viewport:{width:375,height:667},serviceWorkers:'block' as const},email='reader@splitfairy.test',words='The history of the dinner does not open.';
 try{
  const admin=await(await browser.newContext(use)).newPage(),reader=await(await browser.newContext(use)).newPage();
  for(const page of [admin,reader])page.setDefaultTimeout(20_000);
  await server.signIn(admin,ADMIN,'Ana');
  const api=admin.request,{id}=await(await api.post('/api/v1/trips',{data:{name:'Marked harbour',start:'2026-10-01',end:'2026-10-08'}})).json(),path=`/api/v1/trips/${id}`;
  const save=async(entity:string,value:object,expectedVersion=0)=>expect(await api.post(`${path}/commands`,{data:{mutationId:crypto.randomUUID(),entity,action:'save',expectedVersion,value}})).toBeOK();
  await save('family',{id:'cedar',name:'Cedar'});await save('person',{id:'p',name:'Alex',familyId:'cedar',weight:1});
  // Changed once, so it has a history.
  for(const version of [0,1])await save('expense',{id:'dinner',notes:version?'Marked note':'',title:'Marked dinner',date:'2026-10-03',category:'food',total:8400,payers:[{familyId:'cedar',amount:8400}],lines:[{id:'l',label:'Marked dinner',amount:8400,splits:[{amount:8400,weights:[{id:'p',weight:1}]}]}],status:'posted'},version);
  expect(await api.post(`${path}/invites`,{data:{email,role:'viewer'}})).toBeOK();
  await server.signIn(reader,email,'Alex Reader');
  await reader.goto('/');await reader.getByRole('button',{name:'Accept invitation'}).click();await reader.getByRole('button',{name:/Marked harbour/}).click();
  // Something nobody may ever learn from a report.
  await openSection(reader,'Settle');await reader.getByRole('button',{name:'Match Wise transactions'}).click();
  const links=reader.getByRole('dialog',{name:'Wise transactions'});await links.getByLabel('Wise statement (CSV)').setInputFiles({name:'statement.csv',mimeType:'text/csv',buffer:Buffer.from(statement({}))});
  await links.getByRole('button',{name:'Link Harbour Grill to Marked dinner'}).click();await expect(links.getByRole('button',{name:/^Unlink /})).toBeVisible();await links.getByRole('button',{name:'Close'}).click();
  // The fault.
  const db=new DatabaseSync(server.database);try{db.exec('ALTER TABLE expense_revisions RENAME TO gone');}finally{db.close();}
  await openSection(reader,'Spend');await reader.getByRole('button',{name:'Open Marked dinner'}).click();
  const expense=reader.getByRole('dialog');await expect(expense.getByText('Linked to your Wise transaction')).toBeVisible();
  await expense.getByRole('button',{name:'View history'}).click();await expect(expense.getByRole('alert')).toContainText('History unavailable');
  await expense.getByRole('button',{name:'Send feedback'}).click();await write(reader,words);await expect(form(reader).getByRole('checkbox',{name:'Send this picture too'})).toBeChecked();
  const [request]=await Promise.all([reader.waitForRequest('**/api/v1/feedback'),form(reader).getByRole('button',{name:'Send',exact:true}).click()]);
  const report=(await number(reader).textContent())!,{picture,...sent}=request.postDataJSON() as Sent;
  expect(picture).toBeTruthy();expect(sent.technical).toMatchObject({screen:'expense'});expect(JSON.stringify(sent)).not.toMatch(/wise|Marked|Cedar|Reader|8400|84\.00/i);
  await form(reader).getByRole('button',{name:'Done'}).click();await expect(expense.getByRole('alert')).toContainText('History unavailable');
  await server.restart();
  const told=()=>server.mails().filter(mail=>mail.text.includes('/account/reports'));
  await expect.poll(()=>told().length,{timeout:90_000,intervals:[1000]}).toBe(1);
  expect(told()[0]).toMatchObject({to:ADMIN,subject:'1 new report in Splitfairy'});expect(told()[0].text).not.toMatch(/dinner|Reader|SF-/);
  // From the mail to the report, on a phone.
  await admin.goto(/https?:\S+/.exec(told()[0].text)![0]);
  const mine=reported(admin,report);await expect(mine).toContainText(words);await expect(mine).toContainText('Alex Reader');await expect(mine).toContainText('Expense');
  await mine.getByRole('img').scrollIntoViewIfNeeded();await expect.poll(()=>mine.getByRole('img').evaluate((img:HTMLImageElement)=>img.naturalWidth)).toBeGreaterThan(300);
  await mine.getByText('Technical details').click();
  const failed=mine.locator('li',{hasText:'/expenses/:expenseId/revisions'});await expect(failed).toContainText('500');const [,traced]=await failed.locator('code').allTextContents();
  const lines=server.log().split('\n').filter(line=>line.includes(traced));expect(lines).toHaveLength(1);
  expect(JSON.parse(lines[0])).toMatchObject({level:50,event:'request_failed',id:traced,method:'GET',route:'/api/v1/trips/:tripId/expenses/:expenseId/revisions',status:500});
  // Nothing of the trip, the links, the person or the report in the whole log.
  expect(server.log()).not.toMatch(/wise|Marked|Cedar|Reader|splitfairy\.test|history of/i);for(const secret of [id,report])expect(server.log()).not.toContain(secret);
  await shot(admin,info,'journey-report');
 }finally{await server.close();}
});
