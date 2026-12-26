# Work queue

Use IDs in the [master plan](master-plan.md). Block promotion on unauthorized disclosures, silent financial changes, lost acknowledged saves, false settlement, missing reviews or an unverified restore. Retain unresolved work through migration.

<<<<<<< HEAD
## Next: v1.4.0

An exchange rate from Wise, offered beside the typed one (B22). See the [plan](../releases/v1.4.0/plan.md) and its [progress](../releases/v1.4.0/progress.md).
=======
## Next: v1.3.1

English says two things in words that German already did (L07, L08), and the library that serves the files of the app is updated (H23). See the [plan](../releases/v1.3.1/plan.md) and its [progress](../releases/v1.3.1/progress.md).
>>>>>>> origin/main

## Open, not code

| ID | Item | Target |
|---|---|---|
| G06 | Real-device checks: two physical devices for conflict recovery, account isolation and invitations; a physical phone for the camera, the rate gate and receipt review; an installed app updated between two real builds; real receipt photos, taken with consent and kept outside Git. One phone and one real receipt were tried; the rest is [waived](../releases/v1.0.0/acceptance.md#waived-by-the-operator) for v1.0.0. | After v1.0.0 |
| F09 | Recovery passed on 22 December 2026, see [v1.0.0](../releases/v1.0.0/plan.md). Open: exercise a rollback in production. | After v1.0.0 |

## Open features

| ID | Item | Target |
|---|---|---|
| L02–06 | [German](../releases/v0.21.0/plan.md) shipped in v0.21.0. Open: the pictures of the sign-in tour still show the English app, and no native speaker outside the project has read the texts. The operator [waived that](../releases/v1.0.0/acceptance.md#waived-by-the-operator) for v1.0.0. | Unscheduled |
| N01–05, Q01–04, R01–03 | [Links to Wise transactions](../releases/v0.23.0/plan.md) shipped in v0.23.0 without comparing a real statement, by decision of the operator. Open: compare the first import with the [accepted columns](../releases/v0.23.0/acceptance.md#what-the-parser-accepts). | First import |
<<<<<<< HEAD
| R04 | Fetch transactions from Wise directly. The operator decided on 26 December 2026 that each person may keep their own key on the server. First somebody with a personal German account has to see whether Wise offers them a read-only key at all: the documentation contradicts itself, and statements are closed to keys from the EEA. Then plan storage, a second check before each use, and what Wise's terms say about a key on somebody else's server. | Next, if Wise allows it |
=======
| R04 | Fetch from Wise directly. **Needs an operator decision:** whether the server or the browser may keep a Wise credential at all. | Needs a decision |
>>>>>>> origin/main
| M04 | A light or dark choice of one's own. Today the app follows the device; the look of a trip belongs to the trip. Not asked for yet. | Unscheduled |
| M05 | Show the release number next to the build on the account page. An image is built before its version is chosen, so the server would have to be told. | Unscheduled |
| J01–06 | iPhone Duo layout. Blocked on a Duo simulator or device. | Later number |

## Closed since the original plan

<<<<<<< HEAD
B21, B23 and H17 shipped in v0.18.0. C09–14, D12 and P01 shipped in v0.19.0. D13–15, E10, F10 and F12 shipped in v0.20.0. L02–06 shipped in v0.21.0. B24 and M02–03 shipped in v0.22.0. N01–05, Q01–04 and R01–03 shipped in v0.23.0. B25 shipped in v0.24.0. H19 shipped in v0.24.1. H22 shipped in v0.24.2. D16, M06, H20 and H21 shipped in v1.1.0. P02, P04 and P05 shipped in v1.2.0. P03, P06 and P07 shipped in v1.3.0. L07, L08 and H23 shipped in v1.3.1. B22 is in v1.4.0. G01–02 were accepted with v1.0.0. F11 was configured with the deployment on 23 December 2026. A09–12, B06–12, C01–08, D01–06, statements with CSV, and backup with restore were found already built.
=======
B21, B23 and H17 shipped in v0.18.0. C09–14, D12 and P01 shipped in v0.19.0. D13–15, E10, F10 and F12 shipped in v0.20.0. L02–06 shipped in v0.21.0. B24 and M02–03 shipped in v0.22.0. N01–05, Q01–04 and R01–03 shipped in v0.23.0. B25 shipped in v0.24.0. H19 shipped in v0.24.1. H22 shipped in v0.24.2. D16, M06, H20 and H21 shipped in v1.1.0. P02, P04 and P05 shipped in v1.2.0. P03, P06 and P07 shipped in v1.3.0. L07, L08 and H23 are in v1.3.1. G01–02 were accepted with v1.0.0. F11 was configured with the deployment on 23 December 2026. A09–12, B06–12, C01–08, D01–06, statements with CSV, and backup with restore were found already built.
>>>>>>> origin/main

C15 and C16 name two things each: app-shell items in v0.17.4, and earlier offline items in the review TODO. Do not reuse them.

## Rules for this queue

- A fix to a guard is new code and needs its own adversarial review.
- Prove that a test can fail: change the source one place at a time and watch it fail.
- Check `git rev-parse HEAD` before trusting a file and line, and check a claim that something is missing against the code before planning on it.

The [prioritized review TODO](review-todo.md) keeps the December review of b99af84 as history.
