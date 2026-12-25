# Open acceptance criteria

The criteria are in the [plan](plan.md#acceptance-criteria), and this page records their status. "Passed locally" is a run on the uncommitted release branch on 25 December 2026, not CI. Browser tests ran on iPhone (WebKit and Chromium) and desktop (Chromium).

| Gate | Status |
|---|---|
| **P03.** Each kind of crash arrives once with exactly the planned fields, also one thrown while a module loads. A name and an amount in the message are in neither the request, the database nor the log | Passed locally. `tests/e2e/monitoring.spec.ts`, "a crash of each kind", throws all three in the built app, one while a module loads, and reads the database and the log. `tests/e2e/crash.spec.ts`, `tests/crash-report.test.ts` and `tests/crashes-server.test.ts` compare the fields and the message |
| **P03.** The app starts, shows the crash screen and updates while the crash route fails or does not answer | Passed locally. `tests/e2e/crash.spec.ts`: the crash screen reloads when the report is refused, offline or not answered, the app goes on without an answer, and an update is installed meanwhile |
| **P03.** A position of the shipped build leads to the right line. No source map is served, is in the offline download or is named in a shipped file | Passed locally on a production build. `tests/source-maps.test.ts` for the line, the served files, the offline download and the shipped files, `tests/e2e/monitoring.spec.ts`, "a crash of each kind", for three real faults. The check in the image build is **not run**: there is no Docker here, so CI has to show it |
| **P03.** Invented reports cannot add more than 100 rows a day or push out a real crash of the running build. Reports during a backup do not make it fail | Passed locally. `tests/crashes-server.test.ts`, with a real backup, and the same reports breaking it when they do not wait. A backup started by hand is not protected |
| **P06.** Without a yes there is no request, and the server refuses one. After a no there is no question again, on another device either. After a yes one device counts once a day | Passed locally with two devices each. `tests/e2e/monitoring.spec.ts`, "only the devices of a yes" against the overview and two more tests, and `tests/screens-server.test.ts` for the refusal |
| **P06.** The table has no account, address or time of day. A size outside the limits is refused, and the number of rows is limited | Passed locally. `tests/monitoring-contract.test.ts`, `tests/screens-server.test.ts` |
| **P03, P06.** Only the administrator, with a browser session, reads or deletes. At 375 px both parts can be read, in both languages, by keyboard, without an axe finding | Passed locally. `tests/crashes-server.test.ts` and `tests/screens-server.test.ts` for access, `tests/e2e/monitoring.spec.ts`, "the administrator reads both parts", for 375 and 1,366 px, both languages, keyboard and axe in light and dark |
| The fields of the code and the privacy text are the same. The tests of the old promise change only where the plan says so | Passed locally. `tests/feedback-web.test.ts`, "the privacy text". The changed tests are listed [below](#tests-of-the-old-promise) |
| v1.2.0 runs on the new database | Passed locally, but from commit `8415216`, because the tag did not exist yet. `tests/crashes-server.test.ts`. The test takes the tag as soon as it exists |
| Type check, unit suite, build and the full Playwright matrix pass in CI on the tagged commit | Open. Locally `npm run check` passed with 1,578 tests and 2 skipped, and so did the mocked browser tests (421) and eight files of the full flows on three projects. The other flows and projects, Firefox among them, were not run on this state |
| Independent code and security reviews approve the shipped tree | Not started. [Code](review-summary.md), [security](security-summary.md) |
| The operator reads the German texts | Open |
| The README names v1.3.0 in the install command | Met |
| The tested image is the one that runs | Open. The digest in [metrics](metrics.json), compared after the rollout |

## Tests of the old promise

- `tests/crash-report.test.ts`, the part about the browser, and `tests/e2e/crash.spec.ts`: a report had the class alone and went out once for each page load. Now it has the seven fields and goes to `/crashes`, the same crash once and five at most. The part about the old route is unchanged.
- `tests/browser/account-page.spec.ts`: the exact list of sections has "Screen size" too.

Use the [test gates](../../testing/strategy.md) and [shared evidence](../integration.md).
