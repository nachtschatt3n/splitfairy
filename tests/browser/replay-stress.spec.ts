import { DatabaseSync } from 'node:sqlite';
import { expect, test, type Page } from '@playwright/test';
import { Store } from '../../apps/server/src/store.js';
import { commandSchema, type User } from '../../packages/domain/src/model.js';

const count = Number(process.env.REPLAY_CASES ?? 3);
if (!Number.isSafeInteger(count) || count < 1) {
  throw new Error('REPLAY_CASES must be a positive integer');
}

const owner: User = { id: 'replay-owner', name: 'Owner', email: 'owner@example.invalid', admin: true };
const caseSeed = 0x7d838a21;
test.describe.configure({ mode: 'parallel' });

function cases() {
  let state = caseSeed;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };
  return Array.from({ length: count }, (_, index) => {
    const people = index < 3 ? 2 : 1 + next() % 3;
    return {
      index,
      people,
      dropAt: index < 3 ? index : next() % (people + 1),
      afterCommit: index < 3 ? index === 1 : next() % 2 === 0,
      error: next() % 2 ? 'connectionreset' : 'internetdisconnected',
    };
  });
}

function outboxIds(page: Page) {
  return page.evaluate(ownerId => new Promise<string[]>((resolve, reject) => {
    const open = indexedDB.open(`splitfairy-user-${ownerId}`);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('outbox', 'readonly');
      const request = tx.objectStore('outbox').index('seq').getAll();
      tx.oncomplete = () => { db.close(); resolve(request.result.map(row => row.id)); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  }), owner.id);
}

for (const { index, people, dropAt, afterCommit, error } of cases()) {
  test(`replay 0x${caseSeed.toString(16)}/${index}: ${error} ${afterCommit ? 'after' : 'before'} commit ${dropAt + 1}/${people + 1}`, async ({ page, context }) => {
    const db = new DatabaseSync(':memory:');
    try {
      const store = new Store(db);
      store.addUser(owner);
      const trip = store.createTrip(owner, 'Replay exercise', '2026-10-01', '2026-10-05');
      const tripPath = `/api/v1/trips/${trip.id}`;
      const commandsPath = `${tripPath}/commands`;
      const commandsApplied = db.prepare('SELECT id FROM mutations ORDER BY rowid');
      const appliedIds = () => commandsApplied.all().map(row => row.id);
      const attempts: string[] = [];
      let disconnected = false;
      let droppedId: string | undefined;
      const view = () => ({ trip: store.getTrip(owner, trip.id), role: 'organizer', cursor: 0, members: [] });
      await page.addInitScript(id => localStorage.setItem('splitfairy-personal-device', id), owner.id);
      await page.route('**/api/v1/**', async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        if (disconnected) return route.abort('internetdisconnected');
        if (path === '/api/v1/me') return route.fulfill({ json: owner });
        if (path === '/api/v1/trips') return route.fulfill({ json: [trip] });
        if (path === `${tripPath}/events`) return route.fulfill({ status: 204 });
        if (path === tripPath) return route.fulfill({ json: view() });
        if (path === commandsPath) {
          expect(request.headers()['x-splitfairy-account']).toBe(owner.id);
          const command = commandSchema.parse(request.postDataJSON());
          const drop = droppedId === undefined && attempts.length === dropAt;
          attempts.push(command.mutationId);
          if (!drop || afterCommit) store.mutate(owner, trip.id, command);
          if (drop) {
            droppedId = command.mutationId;
            disconnected = true;
            return route.abort(error);
          }
          return route.fulfill({ json: view() });
        }
        return route.fulfill({ json: { ok: true } });
      });

      await page.goto(`/trips/${trip.id}/people`);
      await expect(page.getByText('All synced')).toBeVisible();
      disconnected = true;
      await context.setOffline(true);
      await expect(page.getByText('Offline', { exact: true })).toBeVisible();

      const familyName = `Family ${index}`;
      await page.getByRole('button', { name: 'Add family', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('Family name').fill(familyName);
      await dialog.getByRole('button', { name: 'Add family' }).click();
      const names = Array.from({ length: people }, (_, person) => `Traveler ${index}-${person}`);
      for (const name of names) {
        await page.getByRole('button', { name: `Add person to ${familyName}` }).click();
        await dialog.getByLabel('Name').fill(name);
        await dialog.getByRole('button', { name: 'Add person' }).click();
        await expect(page.getByRole('button', { name: `Edit ${name}` })).toBeVisible();
      }
      const queued = await outboxIds(page);
      expect(queued).toHaveLength(people + 1);
      expect(new Set(queued).size).toBe(queued.length);
      expect(appliedIds()).toEqual([]);

      const failure = page.waitForEvent('requestfailed', request =>
        new URL(request.url()).pathname === commandsPath
        && request.postDataJSON().mutationId === queued[dropAt] && droppedId === queued[dropAt]);
      disconnected = false;
      await context.setOffline(false);
      const browserError = error === 'connectionreset' ? 'ERR_CONNECTION_RESET' : 'ERR_INTERNET_DISCONNECTED';
      expect((await failure).failure()?.errorText).toContain(browserError);
      await context.setOffline(true);
      await expect(page.getByText('Offline', { exact: true })).toBeVisible();
      expect(droppedId).toBe(queued[dropAt]);
      expect(appliedIds()).toEqual(queued.slice(0, dropAt + Number(afterCommit)));
      await expect.poll(() => outboxIds(page)).toEqual(queued.slice(dropAt));

      disconnected = false;
      await context.setOffline(false);
      await expect(page.getByText('All synced')).toBeVisible();
      expect(appliedIds()).toEqual(queued);
      expect(attempts).toEqual([...queued.slice(0, dropAt + 1), ...queued.slice(dropAt)]);
      expect(await outboxIds(page)).toEqual([]);
      const recovered = store.getTrip(owner, trip.id);
      expect(recovered.families.map(family => family.name)).toEqual([familyName]);
      expect(recovered.people.map(person => person.name)).toEqual(names);
      expect(recovered.people.every(person => person.familyId === recovered.families[0].id)).toBe(true);
      expect(recovered.version).toBe(trip.version + queued.length);
      await page.reload();
      for (const name of names) await expect(page.getByRole('button', { name: `Edit ${name}` })).toBeVisible();
      expect(appliedIds()).toEqual(queued);
      expect(attempts).toHaveLength(queued.length + 1);
    } finally { db.close(); }
  });
}
