# Work queue

Use IDs in the [master plan](master-plan.md). Block promotion on unauthorized disclosures, silent financial changes, lost acknowledged saves, false settlement, missing reviews or an unverified restore. Retain unresolved work through migration.

## Next: v1.1.0

Who gets a reward or credit on a receipt (D16), the picture of a trip (M06), a required `OLLAMA_URL` (H20) and a `SECURITY.md` (H21). See the [plan](../releases/v1.1.0/plan.md).

## After it: v1.2.0

Request IDs (P02), feedback with a number and an overview (P04), and the picture in a report (P05). See the [plan](../releases/v1.2.0/plan.md) and its [progress](../releases/v1.2.0/progress.md). Crash reports and screen sizes follow in v1.3.0.

## Open, not code

| ID | Item | Target |
|---|---|---|
| G06 | Real-device checks: two physical devices for conflict recovery, account isolation and invitations; a physical phone for the camera, the rate gate and receipt review; an installed app updated between two real builds; real receipt photos, taken with consent and kept outside Git. One phone and one real receipt were tried; the rest is [waived](../releases/v1.0.0/acceptance.md#waived-by-the-operator) for v1.0.0. | After v1.0.0 |
| F09 | Recovery passed on 22 December 2026, see [v1.0.0](../releases/v1.0.0/plan.md). Open: exercise a rollback in production. | After v1.0.0 |

## Open features

| ID | Item | Target |
|---|---|---|
| B22 | Offer a fetched EUR/USD rate beside the typed one. **Needs operator approval for the outside rate service.** Round to the six decimal places a rate may have. If no rate is available, say so; never fall back to 1:1 or to another day's rate silently. Store which service a rate came from. | Unscheduled |
| L02–06 | [German](../releases/v0.21.0/plan.md) shipped in v0.21.0. Open: the pictures of the sign-in tour still show the English app, and no native speaker outside the project has read the texts. The operator [waived that](../releases/v1.0.0/acceptance.md#waived-by-the-operator) for v1.0.0. | Unscheduled |
| H20 | Require `OLLAMA_URL`. Without it the server uses a built-in private address, and receipt photos would go to whatever answers there. Two scripts for testing the model contain the same address. Built, not released. | v1.1.0 |
| H21 | A `SECURITY.md` that names the private way to report a vulnerability. The operator chose GitHub's private reporting, which is switched on. Built, not released. | v1.1.0 |
| L07 | Describe a refused expense in words in English too. German does; English still shows the stored record as JSON, with amounts in cents. The words are already in the catalogue. | Unscheduled |
| L08 | Say in English that the device is full and the change was not kept. German does; English shows the browser's own words, such as `QuotaExceededError`. The English text is already in `i18n/errors.ts`. | Unscheduled |
| N01–05, Q01–04, R01–03 | [Links to Wise transactions](../releases/v0.23.0/plan.md) shipped in v0.23.0 without comparing a real statement, by decision of the operator. Open: compare the first import with the [accepted columns](../releases/v0.23.0/acceptance.md#what-the-parser-accepts). | First import |
| R04 | Fetch from Wise directly. **Needs an operator decision:** whether the server or the browser may keep a Wise credential at all. | Needs a decision |
| P02 | Every answer of the API carries a random request ID, and the log has one line for each request that failed. | v1.2.0 |
| P04 | Feedback with a number from every page and form, and an overview for the administrator. | v1.2.0 |
| P05 | A picture of the page in a report, with names, amounts and photos hidden. | v1.2.0 |
| P03 | Crash reports with positions in the code, also for errors outside the crash screen. They carry no account. See [decision 018](../architecture/decisions/018-feedback-and-monitoring.md). Not planned in detail. | v1.3.0 |
| P06 | Which screen sizes people use, counted only after a yes. See [decision 018](../architecture/decisions/018-feedback-and-monitoring.md). Not planned in detail. | v1.3.0 |
| M04 | A light or dark choice of one's own. Today the app follows the device; the look of a trip belongs to the trip. Not asked for yet. | Unscheduled |
| M05 | Show the release number next to the build on the account page. An image is built before its version is chosen, so the server would have to be told. | Unscheduled |
| J01–06 | iPhone Duo layout. Blocked on a Duo simulator or device. | Later number |

## Closed since the original plan

B21, B23 and H17 shipped in v0.18.0. C09–14, D12 and P01 shipped in v0.19.0. D13–15, E10, F10 and F12 shipped in v0.20.0. L02–06 shipped in v0.21.0. B24 and M02–03 shipped in v0.22.0. N01–05, Q01–04 and R01–03 shipped in v0.23.0. B25 shipped in v0.24.0. H19 shipped in v0.24.1. H22 shipped in v0.24.2. G01–02 were accepted with v1.0.0. F11 was configured with the deployment on 23 December 2026. A09–12, B06–12, C01–08, D01–06, statements with CSV, and backup with restore were found already built.

C15 and C16 name two things each: app-shell items in v0.17.4, and earlier offline items in the review TODO. Do not reuse them.

## Rules for this queue

- A fix to a guard is new code and needs its own adversarial review.
- Prove that a test can fail: change the source one place at a time and watch it fail.
- Check `git rev-parse HEAD` before trusting a file and line, and check a claim that something is missing against the code before planning on it.

The [prioritized review TODO](review-todo.md) keeps the December review of b99af84 as history.
