# Progress

Planned on 25 December 2026. The base is the released v1.2.0, commit `669510a`.

| Part | Scope | Status |
|---|---|---|
| Shared contract | The fields, limits, addresses and tested sizes in `packages/domain/src/monitoring.ts`, the three tables, the answer in the account, and the texts of refusals | Built and [reviewed](review-summary.md) |
| P03 | Crash reports: `apps/web/src/crash-watch.ts`, `apps/server/src/monitoring.ts`, `apps/server/src/source-lines.ts` and the private source maps | Built and [reviewed](review-summary.md) |
| P06 | Screen sizes: the question, the setting and the count | Built and [reviewed](review-summary.md) |
| Overview | Both in the overview of the administrator | Built and [reviewed](review-summary.md) |
| Records | The texts that [decision 018](../../architecture/decisions/018-feedback-and-monitoring.md) names under "Consequences", and a test that compares the privacy text with the fields | Written and compared with the code in the reviews |
| Feedback | The server drops positions in the code for Wise from feedback too. Until now only files named `wise-*` were left out, but that code is in the main file. Found while building P03 | Built and [reviewed](review-summary.md) |
| CI, release | CI, the image build with its check for source maps, and the rollout | Open |

## Decided while building

The plan does not say these. The coordinator confirmed them, and the reviews accepted them.

- The last positions of a crash are stored with it, so that the overview can show all five.
- The 90 days of a crash count from the last time it happened.
- An account sends at most 30 sizes a day.
- A crash whose positions all lie in the code for Wise is not stored. For the crash screen it is stored without a place.
- An error that names the running build but no file the server has is neither logged nor stored.
- The day of the last count belongs to the device. Two people on one tablet count once a day together, and a count that got lost is not repeated.
- The question is not shown offline, nor to somebody without a trip. The account page always has it.
