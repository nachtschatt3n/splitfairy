import {test,expect,type Page,type Request} from '@playwright/test';
import {CRASH_FIELDS} from '../../packages/domain/src/monitoring.js';
import {addFamily,addPerson,createTrip,iso,openExpenseForm,openSection,signInAsAdmin,tripList,unique} from './helpers.js';

// Answers are changed by page.route, which does not see what a service worker asks for.
test.use({serviceWorkers:'block'});
const PRIVATE='Synthetic private text 1234.56';
/** A signed-out visitor whose app fails while rendering: the server's answer has a shape React cannot show. */
async function crash(page:Page){
 await page.route('**/api/v1/me',route=>route.fulfill({json:{id:'synthetic',name:{[PRIVATE]:1},email:'alice@example.invalid',admin:false}}));
 await page.route('**/api/v1/trips',route=>route.fulfill({json:[]}));
 await page.goto('/?private=synthetic-route');
 await expect(page.getByRole('alert')).toContainText('Something went wrong.');
}
function watch(page:Page){const reports:Request[]=[];page.on('request',r=>{if(/^\/api\/v1\/crash/.test(new URL(r.url()).pathname))reports.push(r);});return reports;}
const PLACE=expect.stringMatching(/^[\w-]+\.js:\d+:\d+$/);
/** Only the fields of the plan, and nothing that was in the message. */
async function check(report:Request,expected:object){
 expect(new URL(report.url()).pathname).toBe('/api/v1/crashes');
 const body=report.postDataJSON(),headers=await report.allHeaders();
 expect(Object.keys(body)).toEqual(CRASH_FIELDS);expect(body).toMatchObject({build:expect.stringMatching(/^[\w-]+$/),...expected});
 expect(body.at.length).toBeGreaterThan(0);expect(body.at.length).toBeLessThanOrEqual(5);for(const at of body.at)expect(at).toEqual(PLACE);
 expect(report.postData()).not.toMatch(/synthetic|1234|alice|trips\//i);
 expect(headers.referer).toBeUndefined();expect(headers.cookie).toBeUndefined();
}
/** Makes something the app uses fail, as a browser fault would. The first place in our files is where the app used it. */
const breakLang=()=>Object.defineProperty(HTMLElement.prototype,'lang',{configurable:true,set(){throw new RangeError('Synthetic private text 1234.56');}});

test('a crash is reported once, with its class and place only, and the real server accepts it',async({page})=>{
 const reports=watch(page),answered=page.waitForResponse('**/api/v1/crashes');
 await crash(page);
 // 204 also proves that dropping the referrer keeps the Origin header the cross-site check needs.
 expect((await answered).status()).toBe(204);
 await page.waitForTimeout(500);
 expect(reports).toHaveLength(1);await check(reports[0],{kind:'screen',class:'Error',screen:'trips'});
});

test('an error while a module loads is reported, although the app never starts',async({page})=>{
 const reports=watch(page);await page.addInitScript(breakLang);
 await page.goto('/');await expect.poll(()=>reports.length).toBe(1);await page.waitForTimeout(300);
 expect(reports).toHaveLength(1);await check(reports[0],{kind:'error',class:'RangeError',screen:'other'});
});

test('errors and refused promises that nobody handled are reported once each, and the app goes on',async({page},info)=>{
 const reports=watch(page);
 // No answer at all: nothing may wait for it.
 await page.route('**/api/v1/crashes',()=>{});
 await signInAsAdmin(page);await page.evaluate(breakLang);
 for(let i=0;i<3;i++)await page.evaluate(()=>window.dispatchEvent(new StorageEvent('storage',{key:null})));
 await expect.poll(()=>reports.length).toBe(1);await check(reports[0],{kind:'error',class:'RangeError',screen:'trips'});
 await page.evaluate(()=>{const real=HTMLElement.prototype.focus;HTMLElement.prototype.focus=function(options){if(this.matches('.feedback-button'))throw new TypeError('Synthetic private text 1234.56');real.call(this,options);};});
 const button=page.getByRole('banner').getByRole('button',{name:'Send feedback'});for(let i=0;i<2;i++)await button.dispatchEvent('click');
 await expect.poll(()=>reports.length).toBe(2);await check(reports[1],{kind:'promise',class:'TypeError',screen:'trips'});
 await createTrip(page,unique(info,'Goes on'));expect(reports).toHaveLength(2);
});

test('an error in something that is not ours is not reported',async({page})=>{
 const reports=watch(page);await signInAsAdmin(page);
 await page.evaluate(()=>{setTimeout(()=>{throw new TypeError('an extension');});void Promise.reject(new Error('an extension'));});
 await page.waitForTimeout(500);expect(reports).toHaveLength(0);
});

for(const [label,failure] of [['refused',429],['offline',null],['not answered','never']] as const)test(`the crash screen still reloads the app when the report is ${label}`,async({page})=>{
 let tries=0;
 await page.route('**/api/v1/crashes',route=>{tries++;return failure==='never'?undefined:failure?route.fulfill({status:failure,json:{error:'no'}}):route.abort();});
 await crash(page);
 await page.waitForTimeout(500);
 expect(tries).toBe(1);
 await expect(page.getByRole('alert')).toContainText('Your unsynced changes stay on this device.');
 await page.unroute('**/api/v1/me');await page.unroute('**/api/v1/trips');
 await page.getByRole('button',{name:'Reload Splitfairy'}).click();
 await expect(page.getByLabel('Email address')).toBeVisible();
});

test('a crash in an open form names the form, not the page below it',async({page},info)=>{
 test.setTimeout(120_000);const reports=watch(page);
 await signInAsAdmin(page);await createTrip(page,unique(info,'Crash'),iso(0),iso(3));await openSection(page,'People');
 await addFamily(page,'Cedar');await addPerson(page,'Robin','Cedar');await openSection(page,'Spend');
 const form=await openExpenseForm(page);
 // Drawing the form again writes an amount.
 await page.evaluate(()=>{Number.prototype.toFixed=()=>{throw new RangeError('Synthetic private text 1234.56');};});
 await form.getByRole('textbox').first().fill('12');await expect(page.getByRole('alert')).toContainText('Something went wrong.');
 await expect.poll(()=>reports.length).toBe(1);await check(reports[0],{kind:'screen',class:'RangeError',screen:'newExpense'});
});

test('an update is installed while a crash report gets no answer',async({page})=>{
 const reports=watch(page);await page.route('**/api/v1/crashes',()=>{});await signInAsAdmin(page);
 await page.evaluate(breakLang);await page.evaluate(()=>window.dispatchEvent(new StorageEvent('storage',{key:null})));await expect.poll(()=>reports.length).toBe(1);
 await page.route(/\/\?version-check=/,route=>route.fulfill({contentType:'text/html',body:'<script type="module" src="/assets/index-NEWER.js"></script>'}));
 const reloaded=page.waitForEvent('load',{timeout:20_000});await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await reloaded;await expect(tripList(page)).toBeVisible();
});
