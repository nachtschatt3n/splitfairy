# Open acceptance criteria

| Gate | Status |
|---|---|
| Only the two currencies and a fixed amount go to Wise. No redirect is followed, and a wrong, old, endless or missing answer is refused | Passed locally. `tests/rates.test.ts` |
| Only signed-in people can ask, and only for two different currencies the app knows | Passed locally. `tests/rates.test.ts` |
| Nothing is asked before somebody presses, and no field changes before somebody takes the rate. A late answer never lands on another currency | Passed locally in both languages at 375 px. `tests/browser/rate-offer.spec.ts` |
| Turned round, the stored rate stays the one Wise gave, above and below one | Passed locally. The same file |
| A double tap does not take a rate nobody read, and the keyboard focus stays on the button | Passed locally in Chromium. The same file |
| The real service answers as expected | Tried by hand on 26 December 2026 for all ten currencies against EUR |
| The operator reads the German texts | Met on 26 December 2026 |
| Type check, unit suite, build and the full Playwright matrix pass in CI on the tagged commit | Met on `2a2fc32b` |
| Independent code and security reviews approve the shipped tree | Met. [Code](review-summary.md), [security](security-summary.md) |
| The README names v1.4.0 in the install command | Met |
| The tested image is the one that runs, and can get a rate from Wise | Met. The digest in [metrics](metrics.json) was compared after the rollout on 26 December 2026, and Wise answered a request from the running container |

Use the [test gates](../../testing/strategy.md).
