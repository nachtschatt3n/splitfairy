import { test, expect, type Page } from '@playwright/test';
import { closeAccount, createTrip, invite, iso, openAccount, openSection, operatorCode, signInAsAdmin, unique } from './helpers.js';

test.use({ trace: 'off', screenshot: 'off' });
for (const scenario of ['membership revoked', 'conflicting edits', 'a reviewed resubmission'] as const) {
  test('offline sync followed by ' + scenario, async ({ page, browser }, info) => {
    test.setTimeout(90_000);
    await signInAsAdmin(page);
    const name = unique(info, 'West Coast'),
      email = `reader-${crypto.randomUUID()}@splitfairy.test`;
    // The trip heading can render before WebKit finishes updating history.
    const [created] = await Promise.all([
      page.waitForResponse(
        (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/v1/trips',
      ),
      createTrip(page, name, iso(-1), iso(3)),
    ]);
    expect(created.status()).toBe(201);
    const { id } = await created.json();
    expect(id).toEqual(expect.any(String));
    await expect(page).toHaveURL('/trips/' + id);
    const path = '/api/v1/trips/' + id;
    await openSection(page, 'People');
    await invite(page, email, 'member');
    const context = await browser.newContext({ ...info.project.use, timezoneId: 'America/Los_Angeles' });
    try {
      const reader = await context.newPage();
      const api = reader.request;
      const auth = await api.post('/api/v1/auth/verify', {
        data: { email, code: operatorCode(email), name: 'Alex' },
      });
      await expect(auth).toBeOK();
      const owner = await auth.json();
      function readLocalRecords(page: Page, store: 'outbox' | 'snapshots') {
        return page.evaluate(
          ({ id, store }) =>
            new Promise<number>((resolve, reject) => {
              const open = indexedDB.open(`splitfairy-user-${id}`);
              open.onerror = () => reject(open.error);
              open.onsuccess = () => {
                const db = open.result;
                const tx = db.transaction(store, 'readonly');
                const count = tx.objectStore(store).count();
                tx.oncomplete = () => {
                  db.close();
                  resolve(count.result);
                };
                tx.onerror = () => {
                  db.close();
                  reject(tx.error);
                };
              };
            }),
          { id: owner.id, store },
        );
      }
      expect((await api.get(path)).status()).toBe(403);
      await reader.goto('/');
      await reader.getByRole('button', { name: 'Accept invitation' }).click();
      await reader.getByRole('button', { name: new RegExp(name) }).click();
      await openAccount(reader);
      const toggle = reader.getByRole('checkbox', { name: /Allow offline access/ });
      await toggle.click();
      await expect(toggle).toBeChecked();
      await closeAccount(reader);
      await openSection(reader, 'Shop');
      async function count(item: string) {
        const response = await page.request.get(path);
        await expect(response).toBeOK();
        const { trip } = await response.json();
        return trip.shopping.filter((row: { text: string }) => row.text === item).length;
      }
      async function queue(item: string) {
        await context.setOffline(true);
        await reader.evaluate(() => window.dispatchEvent(new Event('offline')));
        const field = reader.getByLabel('Add to the list');
        await field.fill(item);
        await field.press('Enter');
        await expect(reader.locator('.shop-row', { hasText: item })).toBeVisible();
        await expect.poll(() => readLocalRecords(reader, 'outbox')).toBe(1);
        expect(await count(item)).toBe(0);
      }
      async function reconnect() {
        await context.setOffline(false);
        await reader.evaluate(() => window.dispatchEvent(new Event('online')));
      }
      await queue('SyncedOranges');
      await reconnect();
      await expect.poll(() => count('SyncedOranges')).toBe(1);
      await expect.poll(() => readLocalRecords(reader, 'outbox')).toBe(0);
      if (scenario === 'membership revoked') {
        await queue('RevokedApples');
        await expect(await page.request.delete(path + '/members/' + encodeURIComponent(email))).toBeOK();
        await reconnect();
        await expect(reader.getByText('You no longer have access to this trip.')).toBeVisible();
        expect((await api.get(path)).status()).toBe(403);
        for (const key of ['outbox', 'snapshots'] as const)
          await expect.poll(() => readLocalRecords(reader, key)).toBe(0);
        expect(await count('RevokedApples')).toBe(0);
        expect(await count('SyncedOranges')).toBe(1);

        return;
      }
      await page.reload();
      await openAccount(page);
      const adminToggle = page.getByRole('checkbox', { name: /Allow offline access/ });
      await adminToggle.click();
      await expect(adminToggle).toBeChecked();
      await closeAccount(page);
      await openSection(page, 'Shop');
      for (const [p, item] of [
        [page, 'FirstEdit'],
        [reader, 'SecondEdit'],
      ] as const) {
        await p.context().setOffline(true);
        await p.evaluate(() => window.dispatchEvent(new Event('offline')));
        await p.getByRole('button', { name: 'Edit SyncedOranges' }).click();
        const form = p.getByRole('dialog');
        await form.getByLabel('Item', { exact: true }).fill(item);
        await form.getByRole('button', { name: 'Save changes' }).click();
        await expect(p.locator('.shop-row', { hasText: item })).toBeVisible();
      }
      await page.context().setOffline(false);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await expect.poll(() => count('FirstEdit')).toBe(1);
      await reconnect();
      await openSection(reader, 'People');
      await expect(reader.getByText(/clashed with a newer edit/)).toBeVisible();
      await reader.getByText('Review my change').click();
      await expect(reader.locator('.conflict pre')).toContainText('SecondEdit');
      expect(await count('SecondEdit')).toBe(0);
      expect(await count('FirstEdit')).toBe(1);
      if (scenario === 'a reviewed resubmission') {
        await reader.getByText('Compare with the server').click();
        await expect(reader.locator('.conflict dl')).toContainText('On server · FirstEdit');
        await expect(reader.locator('.conflict dl')).toContainText('Yours · SecondEdit');
        reader.once('dialog', (d) => d.accept());
        await reader.getByRole('button', { name: 'Save my version' }).click();
        await expect.poll(() => count('SecondEdit')).toBe(1);
        expect(await count('FirstEdit')).toBe(0);
        await expect.poll(() => readLocalRecords(reader, 'outbox')).toBe(0);
        return;
      }
      reader.once('dialog', (d) => d.accept());
      await reader.getByText('Discard my local change').click();
      await expect.poll(() => readLocalRecords(reader, 'outbox')).toBe(0);
    } finally {
      await context.close();
    }
  });
}
