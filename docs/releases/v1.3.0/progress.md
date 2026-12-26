# Progress

Planned on 25 December 2026 and released on 26 December, see [metrics](metrics.json). The base was v1.2.0, commit `669510a`.

| Part | Scope | Status |
|---|---|---|
| Shared contract | The fields, lists, limits, addresses and tested sizes in `packages/domain/src/monitoring.ts`, the four tables, the answer in the account, and the texts of refusals | Built and [reviewed](review-summary.md) |
| P03 | Crash reports: `apps/web/src/crash-watch.ts`, `apps/server/src/monitoring.ts`, `apps/server/src/source-lines.ts` and the private source maps | Built and [reviewed](review-summary.md) |
| P06, P07 | How the app is used: the question and the setting in `apps/web/src/statistics.tsx`, the counting on the device in `apps/web/src/counting.ts`, and the counts on the server | Built and [reviewed](review-summary.md) |
| Overview | Both in the overview of the administrator | Built and [reviewed](review-summary.md) |
| Records | The texts that [decision 018](../../architecture/decisions/018-feedback-and-monitoring.md) names under "Consequences", and a test that compares the privacy text with the fields | Written and compared with the code in the reviews |
| Feedback | The server drops positions in the code for Wise from feedback too. Until now only files named `wise-*` were left out, but that code is in the main file. Found while building P03 | Built and [reviewed](review-summary.md) |
| CI, release | CI, the image build with its check for source maps, and the rollout | Released. After the rollout the log had no warning, no error and no crash |

## Decided while building

An earlier state asked only whether the size of the screen may be counted. The operator replaced that with one general question on 25 December 2026, before anything was released.

The plan does not say the following. The coordinator confirmed it, and the reviews accepted it.

- The last positions of a crash are stored with it, so that the overview can show all five.
- The 90 days of a crash count from the last time it happened.
- An account sends at most 10 days of use in 24 hours, from all its devices.
- A crash whose positions all lie in the code for Wise is not stored. For the crash screen it is stored without a place.
- An error that names the running build but no file the server has is neither logged nor stored.
- What a device counts belongs to the account that is signed in. A finished day is deleted before it is sent, so one that gets lost is not repeated. It is put back only when the server says that it took nothing.
- A device without a connection keeps at most 7 finished days.
- The page with the reports is not counted, because only the administrator has it.
- A day counts in the week in which it arrives, because it carries no date.
- Several photos or files added at once are one use. Separate receipts count one each.
- A start is not timed if somebody had to sign in first or the app was in the background.
- The question is not shown offline, nor to somebody without a trip. The account page always has it.
- A page and a form have their name for a report as soon as they are shown, not a moment later. CI found that gap after the reviews. A crash in an open form names the form.
