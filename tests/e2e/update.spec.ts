import {test,expect,type Page} from '@playwright/test';
import {ADMIN} from './env.js';
import {closeAccount,createTrip,openAccount,openSection,operatorCode,signIn,signInAsAdmin,unique,withAdminLock} from './helpers.js';

// The fake "newer version" answer is set up with page.route, which cannot see requests a service worker makes.
test.use({serviceWorkers:'block'});

test('an app left open on an old version updates when it comes back to the front, but never under an open dialog',async({page},testInfo)=>{
 test.setTimeout(90_000);
 await signInAsAdmin(page);
 await createTrip(page,unique(testInfo,'Update'));
 // The server now has a newer bundle than the one this page runs.
 await page.route(/\/\?version-check=/,async route=>{const html=await (await route.fetch()).text();await route.fulfill({contentType:'text/html',body:html.replace(/\/assets\/index-[\w-]+\.js/,'/assets/index-NEWER.js')});});
 const back=()=>page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 // A dialog is open: offer the update instead of reloading.
 await page.getByRole('button',{name:'Add new'}).click();await expect(page.getByRole('dialog')).toBeVisible();
 await back();
 await expect(page.getByText('A new version of Splitfairy is ready.')).toBeVisible();
 await page.getByRole('dialog').getByRole('button',{name:'Close'}).click();
 // Nothing open: coming back to the app reloads it.
 const reloaded=page.waitForEvent('load',{timeout:20_000});
 await page.locator('body').click({position:{x:5,y:5}});
 await back();
 await reloaded;
});

test('feedback that could not be sent is not lost to an update',async({page})=>{
 test.setTimeout(90_000);
 await signInAsAdmin(page);
 await page.route('**/api/v1/feedback',route=>route.abort('internetdisconnected'));
 await page.getByRole('button',{name:'Send feedback'}).filter({visible:true}).first().click();
 const form=page.getByRole('dialog',{name:'Send feedback'});await form.getByRole('textbox').fill('The list is empty.');
 await form.getByRole('button',{name:'Send',exact:true}).click();await expect(form.getByRole('alert')).toContainText('Your text stays here.');
 await form.getByRole('button',{name:'Close'}).click();await expect(form).toHaveCount(0);await page.locator('body').click({position:{x:5,y:5}});
 await page.route(/\/\?version-check=/,route=>route.fulfill({contentType:'text/html',body:'<script type="module" src="/assets/index-NEWER.js"></script>'}));
 await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await expect(page.getByText('A new version of Splitfairy is ready.')).toBeVisible();
 await page.getByRole('button',{name:'Send feedback'}).filter({visible:true}).first().click();await expect(form.getByRole('textbox')).toHaveValue('The list is empty.');
});

/** Counted at the request: a page can reload before its own load event, which would hide that start. */
const onStart=(page:Page,count:()=>void)=>page.on('request',request=>{if(request.isNavigationRequest()&&request.frame()===page.mainFrame())count();});
/** Counts every page start, against a server that always reports a newer bundle than the one this page runs. */
async function alwaysStale(page:Page,bundle:(check:number)=>string=()=>'NEWER'){
 const seen={loads:0,checks:0};
 onStart(page,()=>{seen.loads++;});
 await page.route(/\/\?version-check=/,route=>route.fulfill({contentType:'text/html',body:`<script type="module" src="/assets/index-${bundle(seen.checks++)}.js"></script>`}));
 return seen;
}
const banner=(page:Page)=>page.getByText('A new version of Splitfairy is ready.');
/** Long enough for several more reloads if anything were still looping. */
const settle=(page:Page)=>page.waitForTimeout(2_000);

test('a cold start on an old version updates by itself, once, and then offers the button',async({page})=>{
 await signInAsAdmin(page);
 const seen=await alwaysStale(page);
 await page.goto('/');
 // The reload did not bring the new version, so the next one is left to the person.
 await expect(banner(page)).toBeVisible();
 await settle(page);
 expect(seen).toEqual({loads:2,checks:2});
 // Coming back to the front does not restart it either.
 await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await settle(page);
 expect(seen.loads).toBe(2);
});

test('servers that disagree about the current version cannot keep the app reloading',async({page})=>{
 await signInAsAdmin(page);
 const seen=await alwaysStale(page,check=>check%2?'OTHER':'NEWER');
 await page.goto('/');
 await expect(banner(page)).toBeVisible();
 await settle(page);
 expect(seen.loads).toBe(3);
});

test('a server that names a new version every time stops reloading the app after three tries',async({page})=>{
 await signInAsAdmin(page);
 const seen=await alwaysStale(page,check=>`N${check}`);
 await page.goto('/');
 await expect(banner(page)).toBeVisible();
 await settle(page);
 expect(seen.loads).toBe(4);
});

test('without session storage a cold start only offers the update',async({page})=>{
 await signInAsAdmin(page);
 await page.addInitScript(()=>Object.defineProperty(window,'sessionStorage',{get(){throw new DOMException('denied','SecurityError');}}));
 const seen=await alwaysStale(page);
 await page.goto('/');
 await expect(banner(page)).toBeVisible();
 await settle(page);
 expect(seen.loads).toBe(1);
});

test('a cold start from a sign-in link keeps the link instead of reloading',async({page})=>{
 const seen=await alwaysStale(page);
 await page.goto(`/login#${'x'.repeat(43)}`);
 await expect(page.getByRole('alert')).toContainText('expired or was already used');
 await expect.poll(()=>seen.checks).toBe(1);
 await settle(page);
 await expect(page.getByRole('alert')).toContainText('expired or was already used');
 expect(seen.loads).toBe(1);
 // Switching to the mail app and back runs the check again; it must not take the link away either.
 await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await settle(page);
 await expect(page.getByRole('alert')).toContainText('expired or was already used');
 expect(seen.loads).toBe(1);
});

test('a dialog opened while the new version downloads is not reloaded away',async({page})=>{
 await signInAsAdmin(page);
 // Hold the download open until the test lets it finish.
 await page.addInitScript(()=>Object.defineProperty(navigator,'serviceWorker',{value:{register:async()=>undefined,getRegistration:()=>new Promise<void>(resolve=>{(window as any).finishDownload=resolve;})}}));
 const seen=await alwaysStale(page);
 await page.goto('/');
 await page.waitForFunction(()=>!!(window as any).finishDownload);
 await page.getByRole('button',{name:'Create a vacation'}).click();await expect(page.getByRole('dialog')).toBeVisible();
 await page.evaluate(()=>(window as any).finishDownload());
 await expect(banner(page)).toBeVisible();
 await settle(page);
 await expect(page.getByRole('dialog')).toBeVisible();
 expect(seen.loads).toBe(1);
});

test('text typed while the new version downloads is kept, even after leaving the field',async({page},testInfo)=>{
 await signInAsAdmin(page);
 await createTrip(page,unique(testInfo,'Typing'));
 await page.addInitScript(()=>Object.defineProperty(navigator,'serviceWorker',{value:{register:async()=>undefined,getRegistration:()=>new Promise<void>(resolve=>{(window as any).finishDownload=resolve;})}}));
 const seen=await alwaysStale(page);
 await page.reload();
 await page.waitForFunction(()=>!!(window as any).finishDownload);
 // Any inline field will do: the check only cares that someone typed, then moved on.
 await page.evaluate(()=>{const field=document.createElement('input');field.id='inline';document.body.append(field);});
 await page.locator('#inline').fill('12.50');await page.locator('#inline').blur();
 await page.evaluate(()=>(window as any).finishDownload());
 await expect(banner(page)).toBeVisible();
 await settle(page);
 await expect(page.locator('#inline')).toHaveValue('12.50');
 expect(seen.loads).toBe(1);
});

test('an update that interrupts the start still reopens the last trip',async({page},testInfo)=>{
 const name=unique(testInfo,'Interrupted');
 await signInAsAdmin(page);
 await createTrip(page,name);
 // The address follows the new trip a moment after its page shows, noticeably so in WebKit.
 await page.waitForURL(/\/trips\/[^/]+/);
 const trip=new URL(page.url()).pathname.split('/')[2]!;
 // Only a personal device reopens its last trip.
 await openAccount(page);await page.getByRole('checkbox',{name:/Allow offline access/}).click();
 await expect(page.getByRole('checkbox',{name:/Allow offline access/})).toBeChecked();
 await closeAccount(page);
 // The first start is still waiting for the trip list when the update reloads it.
 let first=true;
 await page.route('**/api/v1/trips',async route=>{if(first){first=false;await new Promise(resolve=>setTimeout(resolve,3_000));}await route.continue().catch(()=>{});});
 const seen=await alwaysStale(page);
 await page.goto('/');
 await expect(page).toHaveURL(new RegExp(`/trips/${trip}`));
 expect(seen.loads).toBe(2);
});

test('an update after a start without the server keeps the section that is open by then',async({page},testInfo)=>{
 await signInAsAdmin(page);
 await createTrip(page,unique(testInfo,'Unreachable'));
 await page.waitForURL(/\/trips\/[^/]+/);
 const trip=new URL(page.url()).pathname.split('/')[2]!;
 await openAccount(page);await page.getByRole('checkbox',{name:/Allow offline access/}).click();
 await expect(page.getByRole('checkbox',{name:/Allow offline access/})).toBeChecked();
 await closeAccount(page);
 await page.route('**/api/v1/**',route=>route.abort());
 await page.goto('/');
 // The saved copy opens instead, and the person moves on from where it landed.
 await expect(page).toHaveURL(new RegExp(`/trips/${trip}$`));
 await openSection(page,'Plan');
 await expect(page).toHaveURL(new RegExp(`/trips/${trip}/plan`));
 const open=new URL(page.url()).pathname;
 // The server is back, with a newer version.
 await page.unroute('**/api/v1/**');
 const seen=await alwaysStale(page);
 await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await expect.poll(()=>seen.loads).toBe(1);
 await expect(banner(page)).toBeVisible();
 await settle(page);
 expect(seen.loads).toBe(1);
 expect(new URL(page.url()).pathname).toBe(open);
});

test('an update after a sign-in that could not load the trips keeps the section that is open by then',async({page},testInfo)=>{
 let first=true;
 await page.route('**/api/v1/trips',route=>{if(first&&route.request().method()==='GET'){first=false;return route.abort();}return route.continue();});
 await withAdminLock(()=>signIn(page,ADMIN,operatorCode(ADMIN),'Ana'));
 expect(first).toBe(false);
 await createTrip(page,unique(testInfo,'Late list'));
 await openSection(page,'Plan');
 await expect(page).toHaveURL(/\/trips\/[^/]+\/plan/);
 const open=new URL(page.url()).pathname;
 const seen=await alwaysStale(page);
 await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await expect(banner(page)).toBeVisible();
 await settle(page);
 expect(seen.loads).toBe(1);
 expect(new URL(page.url()).pathname).toBe(open);
});

test.describe('with the real offline copy',()=>{
 test.use({serviceWorkers:'allow'});
 test('a service worker that keeps serving the old shell cannot cause a reload loop',async({page})=>{
  await signInAsAdmin(page);
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
  // Answered inside the page, because page.route is not reliable next to a service worker.
  await page.addInitScript(()=>{const real=window.fetch;window.fetch=async(input,init)=>String(input).startsWith('/?version-check=')?new Response('<script src="/assets/index-NEWER.js"></script>'):real(input,init);});
  let loads=0;onStart(page,()=>{loads++;});
  await page.goto('/');
  await expect(banner(page)).toBeVisible({timeout:20_000});
  await settle(page);
  expect(loads).toBe(2);
  // The shell really came from the worker, on the last load too.
  expect(await page.evaluate(()=>({controlled:!!navigator.serviceWorker.controller,fromWorker:(performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming).workerStart>0}))).toEqual({controlled:true,fromWorker:true});
 });
});
