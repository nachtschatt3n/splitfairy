# Code review

**Changes required** at pre-squash commit `c4e9896`. All findings are fixed. The final verdict on the fixes is pending.

| Finding | Severity | Fix |
|---|---|---|
| When the device was full, German blamed the connection, because the browser gives both errors the same name. | medium, blocking | A failed request is marked where it is made. A full device has a German text of its own, which says that the change was not kept. |
| The German description of a refused expense listed a person twice when their share had two parts. | low | The parts are added up, per person and per family. The booking cost of a stay had the same fault in both languages and is fixed too. |
| `release/v0.20.0` had moved on by one commit, which changes only documents. | low | Merged at pre-squash commit `251389b`. |

A separate rollback rehearsal between v0.20.0 and v0.21.0 approved the same commit. Money, receipts, languages and backups were identical in both directions. It found one low fault: v0.20.0 replaces only the text of a stored refusal, so after upgrading again German showed the reason of the earlier refusal. The text now counts where the two disagree.

Each code fix has a test that was shown to fail without it.

Not done: no real phone, email program or production-size data was used, and WebKit, Firefox and tablets were not run. The rehearsal ran on macOS with local builds, not with the container images.
