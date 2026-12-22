# B25 handover

Designed on 22 December 2026 on `release/v0.24.0`, which contains the released v0.23.0. The rule, the server and the assistants are built. The offline part and the screens are not.

Before choosing where to store an answer, the code of v0.21.0, v0.22.0 and v0.23.0 was run from the tags against a trip with the planned data: settings, edits, voiding, deleting a plan, a merged pair with its receipt and stay, a backup, and the first form of the new commands. The results are in [decision 016](../../architecture/decisions/016-expenses-entered-twice.md#old-and-new-together). That was a throwaway script. It did not restore a backup and did not open the web screens apart from the refused change. `tests/duplicate-rollback.test.ts` now does both.

The design was then challenged against the code, and corrected. The answers became one action, `resolve`. It was run against the same three tags: refused as a whole, shown without a crash in English and German. The same run showed that a stay cannot be saved while its cost has a receipt of one item, which a merge would have made common.

Built so far:

| Part | Code | Tests |
|---|---|---|
| Rule and stored answer | `packages/domain/src/duplicates.ts`, `commandSchema` | `tests/duplicates.test.ts` |
| Answers | `resolvePair` and `mutate` in `apps/server/src/store.ts` | `tests/duplicate-answers.test.ts` |
| Rollback to v0.21.0, v0.22.0 and v0.23.0 | none | `tests/duplicate-rollback.test.ts` |
| Assistants | `apps/server/src/mcp.ts`, the skill | `tests/mcp.test.ts` |

Finding the pairs among 2,000 expenses of one amount and day took 156 ms on the development Mac when every two had to be compared and none matched, and 1 ms when all matched.

Next: the overlay, the outbox and refused answers, then the screens. The app does not send or show any of this yet, and the overlay still treats `resolve` as an edit. The activity log needs German words for "keep" and "merge".

To know before building:

- `prepareExpense` drops unknown fields and refuses a changed list of receipts. The merge needs one narrow exception to the second.
- An expense that is only queued has no author in the overlay. The rule and `canChange` treat it as entered by the person using the device.
- `commandSchema` applies to every entity. `resolve`, `pair` and `notDuplicateOf` must be refused for all but expenses, and `pair` must come with `resolve` and only with it.
- Several places decide between `delete` and everything else, or between `save` and everything else: `mutate` and its call of `saveTrip`, the overlay, `writes` and `ReviewExpense`. Check each for the third action.
- `useExpenseSave` and the outbox compare a retry with the first attempt. `notDuplicateOf` belongs to what is compared, or a changed answer is sent under the old mutation ID.
- The activity log stores "keep expense", "void expense" and "merge expense". Both catalogues need words for them.

Open questions for the operator, none of which blocks the work:

- Whether the questions about pairs already in open trips are welcome right after the update.
- Whether it is acceptable that, only after a rollback, a stay whose cost took over a receipt of one item cannot be saved until that expense is voided.
- Whether repayments entered twice should be checked as well. The request says "all expenses"; this release covers expenses only.
- Whether "one day apart" should also cover one person's own entries without a receipt. It would ask about daily costs such as parking.
