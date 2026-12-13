# Verify the external review findings

The [review TODO](../roadmap/review-todo.md) is the authoritative work list. Use Node 24, dependencies from npm ci, and Playwright Chromium. From the repository root run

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

A13 uses secure-cookie mode as the app factory's production signal and requires startup rejection without a canonical public URL. A14 models ADMIN_EMAIL as authoritative after a configured rotation. The current system has no dedicated rotation command. If the agreed design uses explicit migration instead, exercise that operation and verify the same privilege postconditions. These tests do not alter any live account.

B14 requires refusing to generate a statement from incomplete financial history. B15 requires all recommended transfers to fit the payment schema. B16 permits a rejected retry or an idempotent acknowledgement but forbids resurrecting a deleted payment. E09 expects every day of an accepted trip to be visible. D07 checks the retained form first, then the retry identity and final posted amount when a fix allows the test to continue.

## Run individual layers

```sh
npx vitest run tests/review.test.ts tests/mcp.test.ts -t 'review regression'
npx playwright test --config playwright.review.config.ts --grep 'review regression'
npx playwright test --config playwright.review.config.ts --grep-invert 'review regression'
```

The [domain and server checks](../../tests/review.test.ts), [live MCP test](../../tests/mcp.test.ts), [account fixture](../../tests/browser/account-isolation.spec.ts) and [receipt fixture](../../tests/browser/receipt-flow.spec.ts) cover the first reproducible cases. Remaining tasks such as a deployment rollback, image verification, receipt accuracy, family contact reassignment, physical-device behavior and a multi-tab race still need separate evidence. Passing this command alone cannot approve a release.
