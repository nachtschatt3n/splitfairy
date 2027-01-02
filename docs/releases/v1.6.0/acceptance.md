# Open acceptance criteria

| Gate | Status |
|---|---|
| A receipt and a typed expense with the same total, people and split give every family and person the same cents, for all six options, with discounts, one-cent items and generated amounts | Passed locally. `tests/receipt-split.test.ts` |
| The parts of the items add up to each item and to the total, with the sign of each item | Passed locally. `tests/receipt-split.test.ts` |
| A new review starts with an equal split between the families, and can be confirmed without an answer for each item | Passed locally. `tests/browser/receipt-split.spec.ts` |
| An item that differs is shown, keeps its split when the receipt's split changes, and can be brought back | Passed locally. `tests/browser/receipt-split.spec.ts` and `tests/receipt-split.test.ts` |
| The split of a confirmed receipt can be changed without voiding, with a preview and an entry in the history | Passed locally. `tests/receipt-split-server.test.ts` and `tests/browser/receipt-split.spec.ts` |
| Renaming an expense of any earlier version changes no share | Passed locally. `tests/receipt-split.test.ts` |
| A payer's credit stays, and a shared credit follows the new shares to the cent | Passed locally. `tests/receipt-split.test.ts` |
| All six options work in another currency and add up after the conversion | Passed locally. `tests/receipt-draft.test.ts` |
| A review begun in v1.5.0 opens with its answers, and v1.5.0 reads an expense of this version with the right amounts | Passed locally. `tests/receipt-draft.test.ts` and `tests/receipt-split-server.test.ts` |
| Viewers, archived trips and other people's expenses get no new way to change anything | Passed locally. `tests/receipt-split-server.test.ts` for other people. The checks for viewers and archived trips are unchanged and have their own tests |
| The screens work by keyboard in both languages at 375 px and in landscape | Passed locally. `tests/browser/receipt-split.spec.ts` |
| Type check, unit suite, build and the full Playwright matrix pass in CI on the tagged commit | Met on `2eb69bd2` |
| Independent code and security reviews approve the shipped tree | Approved. [Code](review-summary.md), [security](security-summary.md) |
| The README names v1.6.0 in the install command | Done |
| The tested image is the one that runs | Met. The digest in [metrics](metrics.json) was compared after the rollout on 2 January 2027 |

Use the [test gates](../../testing/strategy.md).
