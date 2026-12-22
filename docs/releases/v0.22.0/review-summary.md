# Code review

**Approved** at pre-squash commit `7b59663`, with six low findings. All are fixed. A separate rollback rehearsal of the same commit required changes. Both approved the fixes at pre-squash commit `b9c95b8`, and an independent check **approved** what changed after that at pre-squash commit `7673444`.

| Finding | From | Severity | Fix |
|---|---|---|---|
| A stay edited offline with a cost in the trip currency could not be saved once somebody had restated that cost in a new currency, and the message blamed the app's version. | code | low | The comparison says why, as for any other expense. |
| No test noticed when a rate typed for one currency was carried to the next. The code was right. | code | low | Tested in the new expense and in the edit form. |
| The acceptance criterion for v0.21.0 could not be met. | code, security | low | Reworded to what [decision 015](../../architecture/decisions/015-more-currencies.md) says. |
| The handover claimed more looked-at pictures than there were. | code, security | low | The rest was looked at. |
| In a trip in dollars, the example for the euro rate was the wrong way round. | code | low | The examples follow the trip currency. |
| An open or saved receipt review kept a trip rate that was corrected later. | code | low | The review follows the trip's rate until somebody types one. |
| Amounts typed in v0.21.0 as euros into the review of a pound receipt came back labelled as pounds and could be confirmed. | rollback | medium | The review asks for the currency, with nothing preselected. |
| With a trip open in an app, the server took 15 seconds to stop and ended with an error. Older than this release. | rollback | low | The live connections are ended first. |

The rehearsal went back and forth between the v0.21.0 candidate and this version with real builds. No total or balance moved, backups worked in both directions, and changes queued offline arrived with the right cents. Receipts that the old version scans itself need checking; see the [plan](plan.md).

At pre-squash commit `b9c95b8` both noted that the question about amounts typed in v0.21.0 seemed to ask about the paper. It now asks about the amounts.

Each code fix up to there has a test that was shown to fail without it.

Not covered: WebKit, Firefox, tablets, a real phone and the reading of receipts by a real model. The rehearsal used local builds, not the container images, and its browser part ran in English on one phone width.
