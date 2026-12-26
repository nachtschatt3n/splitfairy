# Acceptance criteria

| Gate | Status |
|---|---|
| **L07.** A refused expense shows no stored record in either language, unless this version cannot read it, and fits a phone 375 px wide | Passed locally. `tests/german-money.test.ts`, `tests/browser/conflict-recovery.spec.ts` |
| **L08.** Every way in which a change is not kept on a full device says so in both languages. An error elsewhere is not blamed on the device | Passed locally. `tests/language.test.ts`, and with a browser that is really full in `tests/browser/conflict-recovery.spec.ts` |
| **H23.** The app, its pictures and its offline download are served as before | Met. The full Playwright matrix in CI |
| Type check, unit suite, build and the full Playwright matrix pass in CI on the tagged commit | Met on `04b3d9e4` |
| Independent code and security reviews approve the shipped tree | Met. [Code](review-summary.md), [security](security-summary.md) |
| The README names v1.3.1 in the install command | Met |
| The tested image is the one that runs | Met. The digest in [metrics](metrics.json) was compared after the rollout on 26 December 2026 |

Use the [test gates](../../testing/strategy.md).
