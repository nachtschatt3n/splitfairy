import {expect,test,type Page} from '@playwright/test';
import {closeAccount,createTrip,openAccount,shot,signInAsAdmin,tripList,unique} from './helpers.js';

// The only retained screenshots of tokens are masked by shot().
test.use({trace:'off',screenshot:'off'});
const title=(page:Page)=>page.getByRole('heading',{name:'Your account',level:1});
const back=(page:Page)=>page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));

test.describe('versions',()=>{
 // The answers about the version come from page.route, which cannot see requests a service worker makes.
 test.use({serviceWorkers:'block'});
 test('M02 the account page names the running build and says whether there is a newer one',async({page},testInfo)=>{
  test.setTimeout(90_000);
  await signInAsAdmin(page);await page.goto('/account');
  const version=page.getByRole('region',{name:'App version'}),check=version.getByRole('button',{name:'Check for a new version'});
  const build=await page.evaluate(()=>document.querySelector<HTMLScriptElement>('script[src*="/assets/index-"]')!.src.match(/index-([\w-]+)\.js/)![1]);
  await expect(version.locator('code')).toHaveText(build);
  await check.click();await expect(version.getByRole('status')).toHaveText('You have the newest version.');
  await page.route(/\/\?version-check=/,route=>route.abort());
  await check.click();await expect(version.getByRole('status')).toContainText('Could not check.');
  await page.unroute(/\/\?version-check=/);
  await page.route(/\/\?version-check=/,route=>route.fulfill({contentType:'text/html',body:'<script type="module" src="/assets/index-NEWER.js"></script>'}));
  await check.click();await expect(version.getByRole('status')).toHaveText('A new version of Splitfairy is ready.');
  await shot(page,testInfo,'account-newer');
  // The button starts the app again, on the same page.
  const loaded=page.waitForEvent('load',{timeout:20_000});await version.getByRole('button',{name:'Update now'}).click();await loaded;
  await expect(title(page)).toBeVisible();await expect(page).toHaveURL(/\/account$/);
 });
 test('M02 an update never takes away a token shown once or a name not saved yet',async({page},testInfo)=>{
  test.setTimeout(90_000);page.on('dialog',d=>d.accept());
  await signInAsAdmin(page);await page.goto('/account');await expect(title(page)).toBeVisible();
  let loads=0;page.on('request',r=>{if(r.isNavigationRequest()&&r.frame()===page.mainFrame())loads++;});
  await page.route(/\/\?version-check=/,route=>route.fulfill({contentType:'text/html',body:'<script type="module" src="/assets/index-NEWER.js"></script>'}));
  const banner=page.locator('.update-banner'),name=unique(testInfo,'Kept'),block=page.locator('.tokens-block');
  await block.getByLabel('Name').fill(name);await block.getByRole('button',{name:'Create token'}).click();await expect(block.locator('.token-value')).toBeVisible();
  await title(page).focus();await back(page);await expect(banner).toBeVisible();
  await page.waitForTimeout(1_000);await expect(block.locator('.token-value')).toBeVisible();expect(loads).toBe(0);
  await block.getByRole('button',{name:`Revoke ${name}`}).click();await expect(block.locator('.token-value')).toHaveCount(0);
  await page.getByLabel('Your name').fill('Not saved yet');await title(page).focus();await back(page);
  await page.waitForTimeout(1_000);await expect(page.getByLabel('Your name')).toHaveValue('Not saved yet');expect(loads).toBe(0);
 });
});

test('M03 the account page starts without a connection on a personal device and fills in when it is back',async({page,browserName},testInfo)=>{
 test.skip(browserName!=='chromium','The start without a connection has only been tried in Chromium');
 test.setTimeout(120_000);
 await signInAsAdmin(page);const name=unique(testInfo,'Offline account');await createTrip(page,name);
 await openAccount(page);const allow=page.getByRole('checkbox',{name:/Allow offline access/});await allow.click();await expect(allow).toBeChecked();
 // From the second start on, the service worker serves the app.
 await page.evaluate(()=>navigator.serviceWorker.ready);await page.reload();await expect(page.getByLabel('Your name')).toHaveValue('Ana');
 await page.context().setOffline(true);await page.reload();
 await expect(title(page)).toBeVisible();await expect(page).toHaveURL(/\/account$/);await expect(allow).toBeChecked();
 await expect(page.getByText('Your name, language and access tokens need a connection.')).toBeVisible();
 await shot(page,testInfo,'account-offline');
 // The last trip is open behind the page.
 await page.getByRole('button',{name:`Back to ${name}`}).click();await expect(page.getByText(`Here's what's happening in ${name}.`)).toBeVisible();
 await openAccount(page);
 await page.context().setOffline(false);await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await expect(page.getByLabel('Your name')).toHaveValue('Ana');
 await closeAccount(page);await page.getByRole('button',{name:/Switch trip/}).first().click();await expect(tripList(page)).toBeVisible();
});
