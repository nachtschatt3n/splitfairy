# Work queue

Use IDs in the [master plan](master-plan.md). Block promotion on unauthorized disclosures, silent financial changes, lost acknowledged saves, false settlement, missing reviews or an unverified restore. Retain unresolved work through migration.

## Next: v1.6.0

A receipt is split like any other expense, in the review and afterwards (D17–20). See the [plan](../releases/v1.6.0/plan.md).

## Then: v1.7.0

**B26 The normal split of a trip.** Approved by the operator on 2 January 2027.

- A setting for each trip: equally between the families (as now), equally for each person, or by shares, where a child counts half.
- New expenses typed by hand, receipts and expenses added by an assistant without a split all start with it. Any other split can still be chosen.
- Only organizers change it. Saved expenses stay as they are, and trips without the setting behave as before.
- A receipt review that is already open keeps its split.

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
| R04 | [Fetching transactions from Wise](../releases/v1.5.0/plan.md) is in v1.5.0 for the administrator. Open: other people. That needs a code to their own address before a key is saved or used, and an answer from Wise whether a key may be kept on somebody else's server. | After Wise answers |
| M04 | A light or dark choice of one's own. Today the app follows the device; the look of a trip belongs to the trip. Not asked for yet. | Unscheduled |
| M05 | Show the release number next to the build on the account page. An image is built before its version is chosen, so the server would have to be told. | Unscheduled |
| J01–06 | iPhone Duo layout. Needs Xcode 27.1 or later with its Duo simulator, or a device. | Later number |

## Closed since the original plan

B21, B23 and H17 shipped in v0.18.0. C09–14, D12 and P01 shipped in v0.19.0. D13–15, E10, F10 and F12 shipped in v0.20.0. L02–06 shipped in v0.21.0. B24 and M02–03 shipped in v0.22.0. N01–05, Q01–04 and R01–03 shipped in v0.23.0. B25 shipped in v0.24.0. H19 shipped in v0.24.1. H22 shipped in v0.24.2. D16, M06, H20 and H21 shipped in v1.1.0. P02, P04 and P05 shipped in v1.2.0. P03, P06 and P07 shipped in v1.3.0. L07, L08 and H23 shipped in v1.3.1. B22 shipped in v1.4.0. R04 shipped in v1.5.0 for the administrator. G01–02 were accepted with v1.0.0. F11 was configured with the deployment on 23 December 2026. A09–12, B06–12, C01–08, D01–06, statements with CSV, and backup with restore were found already built.

C15 and C16 name two things each: app-shell items in v0.17.4, and earlier offline items in the review TODO. Do not reuse them.

## Rules for this queue

- A fix to a guard is new code and needs its own adversarial review.
- Prove that a test can fail: change the source one place at a time and watch it fail.
- Check `git rev-parse HEAD` before trusting a file and line, and check a claim that something is missing against the code before planning on it.

The [prioritized review TODO](review-todo.md) keeps the December review of b99af84 as history.
