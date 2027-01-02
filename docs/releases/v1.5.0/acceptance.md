# Open acceptance criteria

| Gate | Status |
|---|---|
| The key is in no answer, log line, database, backup of the app or readable file, and opens only for its account and secret | Passed locally. `tests/wise-fetch.test.ts` |
| Only the administrator, in a browser session, can save or use a key | Passed locally. The same file |
| Only `GET` requests to one address, with limits. Every refusal has words of its own | Passed locally. The same file |
| Amounts, directions and days are read exactly or counted as unread | Passed locally with invented examples of the known forms. The same file |
| The screen works in both languages at 375 px, asks nothing before a press, and drops late answers | Passed locally. `tests/browser/wise-fetch.spec.ts` |
| A real key works, and its numbers match those of a real statement | Open. The operator tries it after the release |
| The operator reads the German texts | Met on 26 December 2026. They decided that later releases need no such reading |
| Type check, unit suite, build and the full Playwright matrix pass in CI on the tagged commit | Met on `864dc6f0` |
| Independent code and security reviews approve the shipped tree | Met. [Code](review-summary.md), [security](security-summary.md) |
| The README names v1.5.0 in the install command | Met |
| The tested image is the one that runs, with `WISE_KEY_SECRET` | Met. The digest in [metrics](metrics.json) was compared after the rollout on 26 December 2026 |

Use the [test gates](../../testing/strategy.md).
