# Open acceptance criteria

The criteria are in the [plan](plan.md#acceptance-criteria), and this page records their status. "Passed locally" is a run on the uncommitted release branch on 25 and 26 December 2026, not CI. Browser tests ran on iPhone (WebKit and Chromium) and desktop (Chromium).

| Gate | Status |
|---|---|
| **P03.** Each kind of crash arrives once with exactly the planned fields, also one thrown while a module loads. A name and an amount in the message are in neither the request, the database nor the log | Passed locally. `tests/e2e/monitoring.spec.ts`, "a crash of each kind", throws all three in the built app, one while a module loads, and reads the database and the log. `tests/e2e/crash.spec.ts`, `tests/crash-report.test.ts` and `tests/crashes-server.test.ts` compare the fields and the message |
| **P03.** The app starts, shows the crash screen and updates while the crash route fails or does not answer | Passed locally. `tests/e2e/crash.spec.ts`: the crash screen reloads when the report is refused, offline or not answered, the app goes on without an answer, and an update is installed meanwhile |
| **P03.** A position of the shipped build leads to the right line. No source map is served, is in the offline download or is named in a shipped file | Passed locally on a production build. `tests/source-maps.test.ts` for the line, the served files, the offline download and the shipped files, `tests/e2e/monitoring.spec.ts`, "a crash of each kind", for three real faults. The check in the image build is **not run**: there is no Docker here, so CI has to show it |
| **P03.** Invented reports cannot add more than 100 rows a day or push out a real crash of the running build. Reports during a backup do not make it fail | Passed locally. `tests/crashes-server.test.ts`, with a real backup, and the same reports breaking it when they do not wait. A backup started by hand is not protected |
| **P06, P07.** Without a yes there is no request, and the server refuses one. After a no there is no question again, on another device either. After a yes one device sends once a day, and a page or function counts as often as it was used | Passed locally. `tests/e2e/monitoring.spec.ts`, "only the use after a yes", on the built server: a yes on two devices, a no by another account on two devices, nothing before an answer, and the counts in the overview. Four more tests there, `tests/monitoring-web.test.ts` for the counting and `tests/statistics-server.test.ts` for the refusal |
| **P06, P07.** The tables have no account, address or time of day, and no row joins a page or function with a device. A size outside the limits is refused, and the number of rows is limited | Passed locally. `tests/monitoring-contract.test.ts`, `tests/statistics-server.test.ts`, and the rows after the flow above |
| **P03, P06, P07.** Only the administrator, with a browser session, reads or deletes. At 375 px both parts can be read, in both languages, by keyboard, without an axe finding | Passed locally. `tests/crashes-server.test.ts` and `tests/statistics-server.test.ts` for access, `tests/e2e/monitoring.spec.ts`, "the administrator reads both parts", for 320, 375 and 1,366 px, both languages, keyboard and axe in light and dark |
| The question names every kind of information ([decision 018](../../architecture/decisions/018-feedback-and-monitoring.md)) | Met. Whether the app is installed was not named and is no longer counted |
| The fields of the code and the privacy text are the same. The tests of the old promise change only where the plan says so | Passed locally. `tests/feedback-web.test.ts`, "the privacy text". The changed tests are listed [below](#tests-of-the-old-promise) |
| v1.2.0 runs on the new database | Passed locally with the tag `v1.2.0`, `tests/crashes-server.test.ts` |
| Type check, unit suite, build and the full Playwright matrix pass in CI on the tagged commit | Open. Locally `npm run check` passed with 1,615 tests and 2 skipped, and so did the mocked browser tests (421) and eight files of the full flows on three projects (230 passed, 7 skipped). The other flows and projects, Firefox among them, were not run on this state |
| Independent code and security reviews approve the shipped tree | **Open for P06 and P07.** The reviews of [code](review-summary.md) and [security](security-summary.md) approved the crash reports and an earlier, narrower question. The general question is not reviewed yet |
| The operator reads the German texts | They approved the question and the name of the setting on 25 December 2026. They saw pictures of the setting and the overview with an earlier question and asked to change only the question. The lines about functions, devices and start times came later |
| The README names v1.3.0 in the install command | Met |
| The tested image is the one that runs | Open. The digest in [metrics](metrics.json), compared after the rollout |

## Tests of the old promise

- `tests/crash-report.test.ts`, the part about the browser, and `tests/e2e/crash.spec.ts`: a report had the class alone and went out once for each page load. Now it has the seven fields and goes to `/crashes`, the same crash once and five at most. The part about the old route is unchanged.
- `tests/browser/account-page.spec.ts`: the exact list of sections has "Improve the app" too.

Use the [test gates](../../testing/strategy.md) and [shared evidence](../integration.md).
