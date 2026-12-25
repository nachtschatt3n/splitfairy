# Installation usage

An installation administrator can open **People → Usage analytics (admin) → Show usage** in any trip they can access. Refresh to fetch new totals. Counts cover today and the previous 29 UTC calendar days across the installation. A new deployment starts counting from zero. Earlier activity is never reconstructed.

| Counter | When it increments |
|---|---|
| Trips created | A new trip and its organizer grant have been saved. |
| Invitations accepted | A recipient accepts a valid invitation. |
| Expenses added | A new expense is saved, including a draft. Edits and posting a saved draft do not count again. |
| Receipts uploaded | A new receipt is stored. Multiple pages count once. |

An offline action counts on successful server sync. Replaying a mutation or an upload with its original idempotency key does not increment the counter twice. Removing or voiding an item leaves the count unchanged. The counters are best effort and can miss events if the process stops after a successful save or the counter write fails. Use ledger records for reconciliation.

## Privacy and access

The server keeps only a UTC day number and four integer counts per day in SQLite. This feature collects no account or trip identifiers, browser fingerprints, IP addresses, names, monetary values, images, or event payloads. It sends nothing to third parties. [Feedback](../security/privacy.md#feedback), [crash reports](../security/privacy.md#crash-reports) and [how the app is used](#how-the-app-is-used) are separate and do not count here. On small installations an administrator may still infer activity from changes in the totals.

`GET /api/v1/admin/usage` requires a current administrator session. A personal access token alone cannot read it. The response carries `Cache-Control: no-store` and contains only the four totals. There is no daily, account, or trip breakdown. The browser requests these numbers on demand and keeps them in component memory. Access to individual trips continues to require membership.

## How the app is used

The last part of `/account/reports` shows what the devices of people counted who [said yes](../security/privacy.md#how-the-app-is-used). Each device sends a day when it is over, so the first numbers appear on the next day. All counts add up the last 90 days.

| Table | What a number means |
|---|---|
| Pages | How often a page or form was opened. |
| Functions | How often something was finished, such as an expense typed in. An action without a connection counts when it is saved on the device. |
| Start of the app | How often the first page took that long. A start is left out if somebody had to sign in first or the app was in the background. |
| Devices | Days of use by browser, system, language, and app or browser page. |
| Window sizes | Days of use for one combination of width, height, pixel ratio and phone, tablet or computer. |

A day of use is one device on one day. 30 can be one phone on 30 days or 30 phones on one day. Nothing says which numbers belong to the same device, and there is no total of pages or functions.

"Tested size near it" says whether the browser tests run with a window whose width differs by at most a tenth and its height by at most a fifth. They run with the sizes in [playwright.config.ts](../../playwright.config.ts). A size that is used often and not tested is a reason to add one.

At most 300 windows are kept for each week. The server refuses sides below 200 and above 8,000 pixels, names outside its lists and counts above 200. `GET /api/v1/admin/statistics` requires a current administrator session, and a personal access token cannot read it. Any member can send wrong numbers after a yes, up to 10 reports in 24 hours, so a single odd row means little. A report that gets lost is not repeated, and a restart of the server resets the limit.

## Recovery

Before upgrading, verify a [backup](backup.md) and [restore](restore.md). The additive `daily_usage` table is created on startup. Older binaries ignore it, and the tables of crashes and of how the app is used too. The server prunes expired rows on startup, hourly during normal operation and whenever it records usage. The read-only dashboard query filters expired days even between cleanup runs. Backups keep their own retention schedule. A restore returns the counters to the backup checkpoint and the server discards expired days at startup.

Run `npm test -- tests/analytics.test.ts` and `npm run test:e2e -- tests/e2e/analytics.spec.ts` to verify access, replay, retention, recovery and browser behavior.
