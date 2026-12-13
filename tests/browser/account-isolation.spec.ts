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
      if (state.forbidden.has(id)) return route.fulfill({ status: 403, json: { error: 'Access denied' } });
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
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText('Sign in again to sync your changes.')).toBeVisible();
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
  await page.getByRole('dialog').getByRole('button', { name: 'Add family' }).click();
  await expect(page.getByText('Saved on this device', { exact: false })).toBeVisible();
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
