import { expect, test, type Page } from '@playwright/test';
import type { Trip, User } from '../../packages/domain/src/model.js';

const owner: User = { id: 'alice', name: 'Alice', email: 'alice@example.invalid', admin: true };
const other: User = { id: 'beatrice', name: 'Beatrice', email: 'beatrice@example.invalid', admin: true };
const trustKey = 'splitfairy-personal-device';
const privateName = 'Alice’s private itinerary';
const otherName = 'Beatrice’s itinerary';
const deniedName = 'Revoked itinerary';
const pageTitle = (name: string) => `Here's what's happening in ${name}.`;

function trip(id: string, name: string): Trip {
  return {
    id, name, start: '2026-10-01', end: '2026-10-05', version: 1, archived: false,
    families: [], people: [], events: [], shopping: [], expenses: [], payments: [], receipts: [], activity: [],
  };
}

async function setup(page: Page) {
  const state = {
    user: owner, offline: false, forbidden: new Set<string>(), commandStatus: 200,
    heldResponse: undefined as Promise<void> | undefined, waiting: false,
    reads: [] as (string | undefined)[], writes: [] as (string | undefined)[],
  };
  await page.addInitScript(({ key, id }) => {
    if (!sessionStorage.getItem('test-trust-initialized')) {
      localStorage.setItem(key, id);
      sessionStorage.setItem('test-trust-initialized', 'yes');
    }
  }, { key: trustKey, id: owner.id });
  await page.route('**/api/v1/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    if (state.offline) return route.abort('internetdisconnected');
    const name = state.user.id === owner.id ? privateName : otherName;
    if (path.endsWith('/events')) return route.fulfill({ status: 204 });
    if (path === '/me') return route.fulfill({ json: state.user });
    if (path === '/auth/verify') {
      state.user = other;
      return route.fulfill({ json: state.user });
    }
    if (path === '/invites') return route.fulfill({ json: [] });
    const account = request.headers()['x-splitfairy-account'];
    if (path === '/trips') return route.fulfill({ json: [trip('shared', name), trip('denied', deniedName)]
      .filter(({ id }) => !state.forbidden.has(id) || id === 'denied') });
    if (path === '/trips/shared/commands') {
      state.writes.push(account);
      return route.fulfill({ status: state.commandStatus, json: { error: 'Session expired' } });
    }
    if (path === '/trips/shared' || path === '/trips/denied') {
      const id = path.split('/').at(-1)!;
      state.reads.push(account);
      if (state.forbidden.has(id)) return route.fulfill({ status: 403, json: { error: 'Access denied',code:'TRIP_ACCESS_DENIED' } });
      if (id === 'shared' && state.heldResponse) {
        const response = state.heldResponse;
        state.heldResponse = undefined;
        state.waiting = true;
        await response;
      }
      return route.fulfill({ json: { trip: trip(id, id === 'shared' ? name : deniedName),
        role: 'organizer', cursor: 0, members: [] } });
    }
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto('/trips/shared');
  await expect(page.getByText(pageTitle(privateName))).toBeVisible();
  return state;
}

function readLocalRecords(page: Page, store: 'outbox' | 'snapshots') {
  return page.evaluate(({ id, store }) => new Promise<number>((resolve, reject) => {
    const open = indexedDB.open(`splitfairy-user-${id}`);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(store, 'readonly');
      const count = tx.objectStore(store).count();
      tx.oncomplete = () => { db.close(); resolve(count.result); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  }), { id: owner.id, store });
}

async function signInAsOther(page: Page) {
  await page.getByLabel('Email address').fill(other.email);
  await page.getByRole('button', { name: 'I already have a code' }).click();
  await page.getByLabel('Your six-digit code').fill('123456');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

test('loads a trusted account snapshot offline and hides it for an unknown owner', async ({ page }) => {
  const state = await setup(page);
  expect(state.reads).toEqual([owner.id]);
  state.offline = true;
  await page.reload();
  await expect(page.getByText(pageTitle(privateName))).toBeVisible();
  await page.evaluate(key => localStorage.setItem(key, 'unknown-owner'), trustKey);
  await page.reload();
  await expect(page.getByLabel('Email address')).toBeVisible();
  await expect(page.getByText(pageTitle(privateName))).toHaveCount(0);
});

test('403 revocation removes the current trip and deletes its local snapshot', async ({ page }) => {
  const state = await setup(page);
  await expect.poll(() => readLocalRecords(page, 'snapshots')).toBe(1);
  state.forbidden.add('shared');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText('You no longer have access to this trip.')).toBeVisible();
  await expect(page.getByText(privateName)).toHaveCount(0);
  await expect.poll(() => readLocalRecords(page, 'snapshots')).toBe(0);
  state.offline = true;
  await page.goto('/trips/shared');
  await expect(page.getByLabel('Email address')).toBeVisible();
  await expect(page.getByText(privateName)).toHaveCount(0);
});

test('expired replay preserves the original outbox and uses account headers after a new sign-in', async ({ page }) => {
  const state = await setup(page);
  await queueFamilyOffline(page, state);
  state.commandStatus = 401;
  state.offline = false;
  // Overlapping reconnect and refresh must share a terminal authentication failure.
  await page.evaluate(() => {window.dispatchEvent(new Event('online'));window.dispatchEvent(new Event('online'));});
  await expect(page.getByText('Sign in again to continue. Changes that were not sent yet are kept on this device.')).toBeVisible();
  await signInAsOther(page);
  await expect(page.getByRole('button', { name: `Switch trip, current: ${otherName}` }).first()).toBeVisible();
  await expect(page.getByText('Alice’s pending family')).toHaveCount(0);
  await expect(page.getByText(privateName)).toHaveCount(0);
  expect(state.writes).toEqual([owner.id]);
  expect(state.reads.at(-1)).toBe(other.id);
  expect(await page.evaluate(key => localStorage.getItem(key), trustKey)).toBeNull();
  expect(await readLocalRecords(page, 'outbox')).toBe(1);
  expect(await readLocalRecords(page, 'snapshots')).toBe(0);
});

test('a late response for the same trip cannot replace the new account’s view', async ({ page }) => {
  const state = await setup(page);
  // Use a direct read on a shared device so an old successful response reaches the UI.
  await page.evaluate(key => localStorage.removeItem(key), trustKey);
  const deferred = Promise.withResolvers<void>();
  state.heldResponse = deferred.promise;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  try {
    await expect.poll(() => state.waiting).toBe(true);
    await page.getByRole('button', { name: 'Sign out', exact: true }).first().click();
    await signInAsOther(page);
    await page.getByRole('button', { name: new RegExp(otherName) }).click();
    await expect(page.getByText(pageTitle(otherName))).toBeVisible();
    const lateResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/trips/shared');
    deferred.resolve();
    expect(await (await lateResponse).finished()).toBeNull();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(page.getByText(pageTitle(otherName))).toBeVisible();
    await expect(page.getByText(pageTitle(privateName))).toHaveCount(0);
    expect(state.reads).toEqual([owner.id, owner.id, other.id]);
  } finally { deferred.resolve(); }
});

test('a late response cannot reopen a trip after switching to a denied trip', async ({ page }) => {
  const state = await setup(page);
  const deferred = Promise.withResolvers<void>();
  state.heldResponse = deferred.promise;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  try {
    await expect.poll(() => state.waiting).toBe(true);
    await page.getByRole('button', { name: `Switch trip, current: ${privateName}` }).first().click();
    state.forbidden.add('denied');
    await page.getByRole('button', { name: new RegExp(deniedName) }).click();
    await expect(page.getByText('You no longer have access to this trip.')).toBeVisible();
    const lateResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/trips/shared');
    deferred.resolve();
    await (await lateResponse).finished();
    await expect(page.getByRole('region', { name: 'Your trips' })).toBeVisible();
    await expect(page.getByText(pageTitle(privateName))).toHaveCount(0);
    await expect(page.getByText(deniedName)).toHaveCount(0);
    await expect(page).toHaveURL(/\/trips$/);
  } finally { deferred.resolve(); }
});

async function queueFamilyOffline(page: Page, state: Awaited<ReturnType<typeof setup>>) {
  state.offline = true;
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.getByRole('button', { name: 'People & settings' }).click();
  await page.getByRole('button', { name: 'Add family', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Family name').fill('Alice’s pending family');
  // The save notice precedes the asynchronous sync attempt. Keep the mock
  // offline until that request fails, before a test changes the gateway rules.
  const failed = page.waitForEvent('requestfailed', request =>
    request.method() === 'POST' && new URL(request.url()).pathname === '/api/v1/trips/shared/commands');
  await page.getByRole('dialog').getByRole('button', { name: 'Add family' }).click();
  await expect(page.getByText('Saved on this device', { exact: false })).toBeVisible();
  expect((await failed).failure()?.errorText).toContain('ERR_INTERNET_DISCONNECTED');
  await expect.poll(() => readLocalRecords(page, 'outbox')).toBe(1);
}

for (const status of [403, 404, 503]) {
  test(`review regression C15 preserves a queued edit through an HTML ${status} gateway response`, async ({ page }) => {
    const state = await setup(page);
    await queueFamilyOffline(page, state);
    const gateway = '**/api/v1/trips/shared**';
    await page.route(gateway, route => route.fulfill({ status, contentType: 'text/html', body: 'Gateway unavailable' }));
    state.offline = false;
    const rejected = page.waitForResponse(response => response.url().endsWith('/commands') && response.status() === status);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    const original = (await rejected).request().postDataJSON();
    expect(original.mutationId).toBeTruthy();
    // Do not reload before the client classifies the failure.
    await expect(page.locator('.sync-indicator.offline').or(
      page.getByText('You no longer have access to this trip.')).first()).toBeVisible();
    await expect(page.getByText('You no longer have access to this trip.')).toHaveCount(0);
    expect(await readLocalRecords(page, 'outbox')).toBe(1);
    const writes: string[] = [];
    await page.unroute(gateway);
    await page.route('**/commands', async route => {
      const request = route.request();
      expect(request.headers()['x-splitfairy-account']).toBe(owner.id);
      const command = request.postDataJSON();
      writes.push(command.mutationId);
      const saved = trip('shared', privateName);
      saved.families = [{...command.value, version: 1}];
      await route.fulfill({json:{trip:saved,role:'organizer'}});
    });
    await page.reload();
    await expect.poll(() => writes).toEqual([original.mutationId]);
    await expect.poll(() => readLocalRecords(page, 'outbox')).toBe(0);
  });
}

test('review regression C16 another tab sees trust only after successful snapshot persistence',async({page,context})=>{
 const otherTab=await context.newPage();
 for(const tab of [page,otherTab]){
  await setup(tab);
  await tab.getByRole('button',{name:'People & settings'}).click();
  await tab.getByRole('button',{name:'Open your account'}).click();
 }
 const toggle=(tab:Page)=>tab.getByRole('checkbox',{name:/Allow offline access/});
 await toggle(page).click();await expect(toggle(page)).not.toBeChecked();
 await expect(toggle(otherTab)).not.toBeChecked();
 await page.evaluate(()=>{
  const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(...args:Parameters<typeof put>){
   if(this.name==='snapshots'){
    IDBObjectStore.prototype.put=put;
    throw new DOMException('Snapshot full','QuotaExceededError');
   }
   return put.apply(this,args);
  };
 });
 await toggle(page).click();
 await expect(page.getByRole('alert')).toHaveText('This device has no room left. Your change was not kept.');
 await expect(toggle(otherTab)).not.toBeChecked();
 expect(await readLocalRecords(page,'snapshots')).toBe(0);
 await toggle(page).click();await expect(toggle(page)).toBeChecked();
 await expect(toggle(otherTab)).toBeChecked();
 expect(await readLocalRecords(page,'snapshots')).toBe(1);
});

test('review regression C17 dependent edits keep order through a second tab, clock rollback and reload',async({page,context})=>{
 const second=await context.newPage();
 for(const tab of [page,second]){
  await tab.route('**/queue-test',route=>route.fulfill({contentType:'text/html',body:'<html></html>'}));
  await tab.goto('/queue-test');
 }
 const edit=(tab:Page,id:string,version:number)=>tab.evaluate(async({id,version})=>{
  const path='/apps/web/src/offline.ts';
  const client=await import(path);
  client.openAccount('sequence');
  localStorage.setItem(client.trustedKey,'sequence');
  Date.now=()=>1800000000000-version*100000;
  await client.queue('shared',{mutationId:id,entity:'family',action:'save',expectedVersion:version,value:{id:'family',name:id}});
  return (await client.pendingFor('shared')).map((row:{id:string})=>row.id);
 },{id,version});
 expect(await edit(page,'z',0)).toEqual(['z']);
 expect(await edit(second,'b',1)).toEqual(['z','b']);
 await page.reload();
 expect(await edit(page,'a',2)).toEqual(['z','b','a']);
 expect(await edit(second,'b',1)).toEqual(['z','b','a']);
});

test('review regression D07 a shared device retains the family editor after a refused write',async({page})=>{
 const state=await setup(page);
 await page.getByRole('button',{name:'People & settings'}).click();
 await page.getByRole('button',{name:'Open your account'}).click();
 const toggle=page.getByRole('checkbox',{name:/Allow offline access/});
 await toggle.click();
 await expect(toggle).not.toBeChecked();
 await page.getByRole('button',{name:/^Back to /}).click();
 state.commandStatus=503;
 await page.getByRole('button',{name:'Add family',exact:true}).click();
 const editor=page.getByRole('dialog');
 await editor.getByLabel('Family name').fill('Visiting relatives');
 const reply=page.waitForResponse(r=>r.url().endsWith('/commands')&&r.status()===503);
 await editor.getByRole('button',{name:'Add family'}).click();
 await reply;
 await expect(editor.getByRole('button',{name:'Add family'})).toBeEnabled();
 await expect(editor.getByLabel('Family name')).toHaveValue('Visiting relatives');
 expect(await readLocalRecords(page,'outbox')).toBe(0);
});

test('review regression C15 a partial trip list and generic JSON denial hide the trip and preserve unfinished work',async({page})=>{
 const state=await setup(page);
 await queueFamilyOffline(page,state);
 state.offline=false;
 await page.route('**/api/v1/trips',route=>route.fulfill({json:[]}));
 await page.route('**/api/v1/trips/shared',route=>route.fulfill({status:403,json:{error:'Access denied'}}));
 await page.reload();
 await expect(page).toHaveURL(/\/trips$/);
 await expect(page.getByText(privateName)).toHaveCount(0);
 expect(await readLocalRecords(page,'snapshots')).toBe(0);
 expect(await readLocalRecords(page,'outbox')).toBe(1);
 expect(state.writes).toEqual([]);
});
