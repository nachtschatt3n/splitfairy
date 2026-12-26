# Acceptance criteria

The criteria are in the [plan](plan.md#acceptance-criteria), and this page records their status. "Passed locally" is a run on the release branch, not CI.

| Gate | Status |
|---|---|
| **P02.** A new ID on every answer, the live updates too. One line with the pattern for a failed request, without a trip, a name or an address | Passed locally. `tests/request-id.test.ts` |
| **P02, P04.** Nothing about Wise in a report or a log line | Passed locally. `tests/request-id.test.ts`, `tests/reports-contract.test.ts`, `tests/feedback-web.test.ts`, and after linking a transaction in `tests/e2e/feedback.spec.ts`, "one mail". Found after the release: the position of an error in the code for Wise could be in a report. [v1.3.0](../v1.3.0/progress.md) drops it |
| **P04.** One tap from every section, the trip list and an open expense form at 375 px, and the unsaved input stays | Passed locally. `tests/e2e/feedback.spec.ts`, "above an open expense form" and "one tap" |
| **P04.** A viewer can send. Others than the administrator, a token and an unknown number are refused | Passed locally. `tests/feedback-server.test.ts`, `tests/e2e/feedback.spec.ts` |
| **P04.** One report after a lost answer. A broken technical part does not block it | Passed locally. `tests/feedback-server.test.ts`, `tests/e2e/feedback.spec.ts`, "a lost answer" |
| **P04.** No name or amount from an error message anywhere, and no text of a person in the copy for GitHub | Passed locally. `tests/feedback-web.test.ts`, `tests/feedback-server.test.ts`, `tests/e2e/feedback.spec.ts`, "crash screen" |
| **P04.** From a phone to one mail, the report and its log line | Passed locally. `tests/e2e/feedback.spec.ts`, "one mail", on both phone projects |
| **P05.** No marked text or photo in the copied page on a fixed list of screens and forms, in both languages | Passed locally. `tests/e2e/picture.spec.ts`. `tests/picture.test.ts` fails when a section or form is missing |
| **P05.** Data named like the examples is hidden, and a fixed error message stays readable | Passed locally. `tests/e2e/picture.spec.ts`, `tests/picture.test.ts` |
| **P05.** Trips that differ only in amounts, airline, packing and Wise links give the same copy | Passed locally. `tests/e2e/picture.spec.ts`. On the packing list only the part with the progress bar is compared, because ticks stay visible |
| **P05.** Chromium and WebKit make the picture, and Firefox makes it or says that it cannot | Chromium and WebKit passed locally, `tests/e2e/picture.spec.ts`. Firefox made it with an earlier state of the code. The browser matrix in CI ran on this one |
| **P05.** With the switch off the picture is neither sent nor kept | Passed locally. `tests/e2e/feedback.spec.ts`, "a lost answer" |
| The fields of the code, the privacy text and the list in the form are the same | Passed locally. `tests/feedback-web.test.ts`, "the privacy text" |
| English and German, 375 px and desktop, by keyboard, no axe finding | Passed locally. `tests/e2e/feedback.spec.ts`. Only the new parts and the existing screens of `ux.spec.ts` are judged |
| v1.1.0 runs on the new database | Passed locally with the tag `v1.1.0`, `tests/feedback-server.test.ts` |
| Type check, unit suite, build and the full Playwright matrix pass in CI on the tagged commit | Met, CI of commit `669510a` |
| Independent code and security reviews approve the shipped tree | Met. [Code](review-summary.md), [security](security-summary.md) |
| The operator reads the German texts | They approved the form, the page after sending and the overview on 25 December 2026, from pictures |
| The README names v1.2.0 in the install command | Met |
| The tested image is the one that runs | Met. The digest in [metrics](metrics.json), compared with the running image on 25 December 2026 |

The operator sends a report from a real iPhone after the release. That is not a gate.

Use the [test gates](../../testing/strategy.md) and [shared evidence](../integration.md).
