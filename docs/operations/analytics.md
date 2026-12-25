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

The server keeps only a UTC day number and four integer counts per day in SQLite. This feature collects no account or trip identifiers, browser fingerprints, IP addresses, names, monetary values, images, or event payloads. It sends nothing to third parties. [Feedback](../security/privacy.md#feedback) is separate. It is sent by a person, carries their account and does not count here. On small installations an administrator may still infer activity from changes in the totals.

`GET /api/v1/admin/usage` requires a current administrator session. A personal access token alone cannot read it. The response carries `Cache-Control: no-store` and contains only the four totals. There is no daily, account, or trip breakdown. The browser requests these numbers on demand and keeps them in component memory. Access to individual trips continues to require membership.

## Recovery

Before upgrading, verify a [backup](backup.md) and [restore](restore.md). The additive `daily_usage` table is created on startup. Older binaries ignore it. The server prunes expired rows on startup, hourly during normal operation and whenever it records usage. The read-only dashboard query filters expired days even between cleanup runs. Backups keep their own retention schedule. A restore returns the counters to the backup checkpoint and the server discards expired days at startup.

Run `npm test -- tests/analytics.test.ts` and `npm run test:e2e -- tests/e2e/analytics.spec.ts` to verify access, replay, retention, recovery and browser behavior.
