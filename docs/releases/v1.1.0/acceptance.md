# Open acceptance criteria

Nothing is shown yet. The criteria are in the [plan](plan.md#acceptance-criteria), and this page records their status. "New" and "Guard" are explained there.

| Gate | Planned evidence | Status |
|---|---|---|
| **Step 1.** An open question blocks Confirm. Both answers give the exact amounts, for one and several credits, also in another currency | `tests/receipt-credits.test.ts` | Open |
| **Step 1.** The answers follow a corrected payer and reassigned items. An invented credit can be removed. A missing reward line asks | `tests/receipt-credits.test.ts`, `tests/browser/receipt-credits.spec.ts` | Open |
| **Step 1.** The payer cannot be changed after posting, in the form and through `save_item` | New tests for both | Open |
| **Step 1.** Double entries and Wise links still match the amount charged | Guard tests, the existing tests unchanged | Open |
| **Step 1.** Older drafts, a reload and an answer given offline | `tests/browser/receipt-credits.spec.ts` | Open |
| **Step 1.** Two languages, 375 px and desktop, keyboard, no axe finding | `tests/browser/receipt-credits.spec.ts` | Open |
| **Step 2.** Credits are stored in every currency. A damaged list keeps the rest of the reading. The self-check never drops a credit | `tests/receipt-credits.test.ts` | Open |
| **Step 2.** Rollback to v1.0.0 and back | `tests/receipt-credits-rollback.test.ts` | Open |
| **Step 2.** The [measurement](plan.md#measuring-the-reader) on 36 receipts, and `npm run smoke:ai` | A table in [receipt reading](../../engineering/receipt-reading.md) | Open, not measured |
| **M06.** The five points under [the picture of a trip](plan.md#the-picture-of-a-trip-m06) | New tests, server and browser | Open |
| **H20.** Without `OLLAMA_URL` the server starts, contacts no address, and a scan fails with the existing message. The two scripts require the variable | A new test | Open |
| **H21.** `SECURITY.md` names the private way to report a vulnerability | The file | Open |
| Type check, unit suite, build and the full Playwright matrix pass in CI on the tagged commit | CI | Open |
| Independent code and security reviews approve the shipped tree | [Code](review-summary.md), [security](security-summary.md) | Open |
| The operator reads the open question in both languages | Their answer, recorded here | Open |
| The README names v1.1.0 in the install command | The README | Open |
| The tested image is the one that runs | The digest in [metrics](metrics.json), compared after the rollout | Open |

Use the [test gates](../../testing/strategy.md) and [shared evidence](../integration.md).
