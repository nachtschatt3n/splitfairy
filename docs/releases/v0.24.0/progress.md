# B25 handover

Designed on 22 December 2026 on `release/v0.24.0`, which contains the released v0.23.0. Nothing is built.

Before choosing where to store an answer, the code of v0.21.0, v0.22.0 and v0.23.0 was run from the tags against a trip with the planned data: settings, edits, voiding, deleting a plan, a merged pair with its receipt and stay, a backup, and all three new commands. The results are in [decision 016](../../architecture/decisions/016-expenses-entered-twice.md#old-and-new-together). That was a throwaway script. It did not restore a backup and did not open the web screens apart from the refused change, so the rollback gate in [acceptance](acceptance.md) still needs its test.

Next: the rule in `packages/domain/src/duplicates.ts` with the examples of the decision as its first tests.

To know before building:

- `prepareExpense` drops unknown fields and refuses a changed list of receipts. The merge needs one narrow exception to the second.
- An expense that is only queued has no author in the overlay. The form treats it as entered by the person using the device.
- `commandSchema` applies to every entity. `merge` and the new fields must be refused for all but expenses.
- Several places decide between `delete` and everything else. Check each for the third action.
- The activity log stores "merge expense". Both catalogues need words for it.

Open questions for the operator, none of which blocks the work:

- Whether the questions about pairs already in open trips are welcome right after the update.
- Whether "one day apart" should also cover one person's own entries without a receipt. It would ask about daily costs such as parking.
