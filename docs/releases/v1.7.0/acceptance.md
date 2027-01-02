# Open acceptance criteria

| Gate | Status |
|---|---|
| A typed expense, a receipt and `add_expense` start with the normal split | Passed locally. `tests/browser/normal-split.spec.ts`, `tests/receipt-split-server.test.ts` and `tests/mcp.test.ts` |
| A trip without the setting behaves as before | Passed locally. The same files |
| Only organizers change it, and only to one of the three | Passed locally. `tests/receipt-split-server.test.ts` |
| Saved expenses, open reviews and reviews of v1.6.0 keep their split | Passed locally. The same file |
| A client that does not send the setting leaves it alone | Passed locally. The same file |
| The setting works in both languages at 375 px and in landscape | Passed locally. `tests/browser/normal-split.spec.ts` |
| Type check, unit suite, build and the full Playwright matrix pass in CI on the tagged commit | Open |
| Independent code and security reviews approve the shipped tree | Approved. [Code](review-summary.md), [security](security-summary.md) |
| The README names v1.7.0 in the install command | Done |
| The tested image is the one that runs | Open |

Use the [test gates](../../testing/strategy.md).
