# Acceptance criteria

The code is built, and the tests named here pass on the release branch. It is reviewed, measured and released. The criteria are in the [plan](plan.md#acceptance-criteria), and this page records their status. "New" and "Guard" are explained there.

"Tests pass" means on the developer's machine. CI on the tagged commit is a gate of its own below.

| Gate | Evidence | Status |
|---|---|---|
| **Step 1.** An open question blocks Confirm. Both answers give the exact amounts, for one and several credits, also in another currency | `tests/receipt-credits.test.ts`, "a credit on a receipt" and the property test after "drafts on the device" | Tests pass |
| **Step 1.** The answers follow a corrected payer and reassigned items. An invented credit can be removed. A missing reward line asks | `tests/receipt-credits.test.ts`, "a difference", and `tests/browser/receipt-credits.spec.ts` | Tests pass |
| **Step 1.** The payer cannot be changed after posting, in the form and through `save_item`, also as the booking cost of a stay | Form: `tests/browser/receipt-credits.spec.ts`, "asks by keyboard, shows what each answer does, and is readable in every state". Assistant: `tests/receipt-credits.test.ts`, "after posting" | Tests pass |
| **Step 1.** A plan whose people change while the expense waits offline does not leave a wrong credit | `tests/browser/receipt-credits.spec.ts`, "a plan that changed while the expense waited" and the two tests after it | Tests pass |
| **Step 1.** With one family on the trip no credit blocks Confirm | `tests/receipt-credits.test.ts`, the two tests about one family | Tests pass |
| **Step 1.** Double entries and Wise links still match the amount charged | `tests/receipt-credits.test.ts`, "an expense with a credit matches a typed one and a bank row of what was charged". The existing tests of conversion, duplicates and Wise links are unchanged | Tests pass |
| **Step 1.** Older drafts, a reload and an answer given offline | `tests/receipt-credits.test.ts`, "drafts on the device", and `tests/browser/receipt-credits.spec.ts`, "an answer given offline survives a reload and is sent later" | Tests pass |
| **Step 1.** Two languages, 375 px and desktop, keyboard, no axe finding | `tests/browser/receipt-credits.spec.ts` | Tests pass |
| **Step 2.** The server recognises credits by their label and stores them in every currency. No line is lost or changed, and the model is asked as in v1.0.0 | `tests/receipt-lines.test.ts` | Tests pass |
| **Step 2.** Rollback to v1.0.0 and back | `tests/receipt-credits-rollback.test.ts` | Tests pass |
| **Step 2.** The [measurement](plan.md#measuring-the-reader) on 44 receipts, and `npm run smoke:ai` | A table in [receipt reading](../../engineering/receipt-reading.md). `tests/receipt-fixtures.test.ts` checks the receipts and the scorer, not the reader | 10 of 12 credits found in each of four runs, none invented, no older receipt worse. Not met: the two credits on receipts that print only the full total |
| **M06.** The five points under [the picture of a trip](plan.md#the-picture-of-a-trip-m06), and a choice that fails late is reported | `tests/trip-picture.test.ts` with the rollback to v1.0.0, and `tests/browser/trip-picture.spec.ts` | Tests pass |
| **H20.** Without `OLLAMA_URL` the server starts, contacts no address, and a scan fails with the existing message. The two scripts require the variable | `tests/ollama-url.test.ts` | Tests pass |
| **H21.** `SECURITY.md` names the private way to report a vulnerability | [The file](../../../SECURITY.md), required by `npm run docs:check` and `tests/engineering-review.test.ts` | Met |
| Type check, unit suite, build and the full Playwright matrix pass in CI on the tagged commit | CI of commit `98b60a0` | Met |
| Independent code and security reviews approve the shipped tree | [Code](review-summary.md), [security](security-summary.md) | Met |
| The operator reads the open question in both languages | They approved the German question, both answers and the sentence about a changed plan on 25 December 2026. The English texts were shown to them in the full table, without a separate answer | Met for German |
| The README names v1.1.0 in the install command | The README | Met |
| The tested image is the one that runs | The digest in [metrics](metrics.json), compared with the running image on 25 December 2026 | Met |

Use the [test gates](../../testing/strategy.md) and [shared evidence](../integration.md).
