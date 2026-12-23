# Verify the external review findings

The [review TODO](../roadmap/review-todo.md) is the list of findings these cases cover. It is kept as history. Use Node 24, dependencies from npm ci, and Playwright Chromium. From the repository root run

```sh
npm run test:review
```

This command runs the selected Vitest cases and both browser fixtures even when a layer fails. It exits nonzero if either layer fails. The browser checks use a separate Vite server on loopback port 5229, synthetic routes and isolated browser storage. They do not reset the real-server .e2e directory. The store and MCP tests use in-memory SQLite. The suite does not contact production or send email.

The same assertions participate in normal Vitest and Playwright discovery. A normal npm run check stops before the build when a unit test fails. Run the focused command to see both layers. Do not mark the failures expected or skip them. Close an item only when its positive and negative controls pass and the remaining acceptance checks are complete.

## First run against the reviewed application

| Test IDs | What is checked | Passed | Failed |
|---|---|---:|---:|
| A13, A14 | Production link configuration and existing administrator rotation | 0 | 2 |
| B14, B15, B16 | Missing allocations, aggregate limits and an old repayment retry after deletion | 0 | 3 |
| B17, B18 | Omitted participants in positive and negative splits, posted and void transitions | 0 | 4 |
| D08, D09, E09 | Unrelated events, receipt processing versions and day 63 | 0 | 3 |
| G03, G04 | Accepted trip only, revoked token and access, payment validation | 2 | 0 |
| C15 | Offline recovery after HTML 403, 404 and 503. Only the 503 control passed. | 1 | 2 |
| D07, D11 | Failed USD receipt save and pending totals after voiding | 0 | 2 |
| A16, E08 | Viewer and archived receipt controls, keyboard dismissal and focus return | 0 | 3 |
| **Total** | **22 cases** | **3** | **19** |

Four unrelated MCP cases are filtered out by the focused command. Full Vitest ran 179 cases with 167 passes and the same 12 failures. The 19 prior mocked browser cases passed separately. The complete device matrix and hosted CI were not rerun in this review.

## Decisions represented by the tests

A13 uses secure-cookie mode as the app factory's production signal and requires startup rejection without a canonical public URL. A14 models ADMIN_EMAIL as authoritative after a configured rotation. Preview the changes with --preview-admin before an authorized production restart. See [deployment](../operations/deployment.md). These tests do not alter any live account.

B14 requires refusing to generate a statement from incomplete financial history. B15 requires all recommended transfers to fit the payment schema. B16 permits a rejected retry or an idempotent acknowledgement but forbids resurrecting a deleted payment. E09 expects every day of an accepted trip to be visible. D07 checks the retained form first, then the retry identity and final posted amount when a fix allows the test to continue.

## Run individual layers

```sh
npx vitest run tests/review.test.ts tests/mcp.test.ts -t 'review regression'
npx playwright test --config playwright.review.config.ts --grep 'review regression'
npx playwright test --config playwright.review.config.ts --grep-invert 'review regression'
```

The [domain and server checks](../../tests/review.test.ts), [live MCP test](../../tests/mcp.test.ts), [account fixture](../../tests/browser/account-isolation.spec.ts) and [receipt fixture](../../tests/browser/receipt-flow.spec.ts) cover the first reproducible cases. Remaining tasks such as a deployment rollback, image verification, receipt accuracy, legacy account verification and physical-device behavior still need separate evidence. Passing this command alone cannot approve a release.

## Local fixes on 13 December 2026

All 19 originally failing cases and the three original controls passed after integration. The focused command now includes additional cases. The following suites cover the expanded work.

| Findings | Evidence and limits |
|---|---|
| A13–A17, G03 | [Server checks](../../tests/server-review.test.ts), [current grant inventory](../../tests/review-memberships.test.ts) and [two-trip matrix](../../tests/permissions.test.ts) exercise admin rotation, canonical URLs, roles, private gear, attachments, REST, MCP and live stream revocation. Test grants are synthetic. |
| B14–B20, G04 | [Review cases](../../tests/review.test.ts), [permission and financial checks](../../tests/permissions.test.ts) and [store tests](../../tests/store.test.ts) cover verified allocation recovery, payment retries after pruning, USD cents, legacy EUR, split previews, duplicate requests and draft transitions. Manual entry retries use the receipt browser suite. |
| C15–C18 | [Account isolation](../../tests/browser/account-isolation.spec.ts) covers interrupted requests, generic denials, partial lists, overlapping expiry, two tabs, storage failure, clock rollback and reload. [Booking tests](../../tests/booking.test.ts) cover failed, retried and conflicting stay changes with money. |
| D07–D11, E08–E09 | [Receipt UI](../../tests/browser/receipt-flow.spec.ts), [server checks](../../tests/server-review.test.ts) and [device matrix](../../tests/e2e/ux.spec.ts) cover explicit assignment, totals, retries, retained corrections, changing permissions, merge recovery, interrupted extraction, focus and screen sizes. The calendar limit is 366 days inclusive. |
| F08 | [Snapshot consistency](../../tests/backup-consistency.test.ts), [scheduler](../../tests/backup-schedule.test.ts) and [restore](../../tests/restore.test.ts) cover overlapping writes, attachment changes, interrupted staging, retention, timeouts, shutdown and restored access. An operator must still verify recovery off-volume. |
| G04–G05 | [Viewer and Pacific time](../../tests/e2e/viewer.spec.ts) and [worker tests](../../tests/e2e/worker.spec.ts) cover invitations, device time, daylight saving and interrupted sign-in locks. Treat all local artifacts as private. |
| H11–H14 | [Engineering checks](../../tests/engineering-review.test.ts) and the [promotion fixture](../../scripts/engineering/test-promotion.ts) test provider selection, provenance and digest preservation. Live providers, registry protections and hosted policy require separate evidence. |

Run npm run check and npm run test:e2e in a disposable checkout with Node 24, npm ci and the matching Playwright browsers. The real-server harness resets its local .e2e directory. Run the two gates sequentially so the browser matrix does not starve CLI process tests.

At cf741c8, npm run check passed 231 tests in 24 files and the production build. npm run test:review passed 17 selected Vitest cases and 21 browser cases. Four unrelated MCP cases filtered by that command ran in the full Vitest suite. Those counts overlap. A separate 100,000-case financial run passed, as did 100 seeded replay interruptions. A local production-mode process with synthetic configuration passed readiness, served HTML and the service worker, published a backup, and exited with status zero on SIGTERM. That exercise did not contact SMTP or run a container.

The isolated browser matrix at 5e4e4b3 ran 194 cases with six workers. It passed 154, skipped 34 profile-specific checks and failed six. One failure exposed duplicate replay on expiry and five WebKit layout checks hit 180 seconds under load. At cf741c8 a clean rebuild followed by playwright test --last-failed --workers=2 passed all six with the same layout assertions and time limits. The expiry fixture now deliberately schedules overlapping refreshes. This gives 160 passing cases across two revisions. Repeat the entire matrix on the signed candidate. Prefer two workers for layout runs on this laptop.

## Automatic membership carryover

[Membership migration tests](../../tests/review-memberships.test.ts) exercise existing trip and role preservation, old invitations, contact-only records, rollback of an interrupted migration, retries, revocation and subsequent explicit acceptance. A separate local rehearsal used the v0.16.8 store to create synthetic Family, Friends and Shared trips. All four non-organizer grants moved into the migrated count and no unresolved rows remained. Both the upgraded restore and the matching pre-upgrade rollback retained the expected trip boundaries.
