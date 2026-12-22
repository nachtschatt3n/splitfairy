# v0.24.0 candidate: expenses entered twice

Builds on v0.23.0. The operator asked for a check of all expenses and changes for something created twice, which then asks what to keep or merge. The design is [decision 016](../../architecture/decisions/016-expenses-entered-twice.md). Gates are in [acceptance](acceptance.md).

B25 has these parts:

| Part | Item |
|---|---|
| Rule | A pure function that finds similar expenses in a trip, and whether a pair was answered. |
| Server | `notDuplicateOf` when saving an expense, and the action `resolve` for an answer about two. "Keep both" is stored on the trip for everyone. The stay and private Wise links follow the kept expense. |
| Offline | Answers in the outbox, the overlay, and refused answers under Sync & history. |
| Before saving | The question in the expense form, the edit form, the receipt review and on restoring. |
| After synchronizing | The card under Spend, a line on Today, and the sheet that compares, keeps one or merges. |
| Assistants | `possible_duplicates` in the answers of `add_expense` and `save_item`, `not_duplicate_of` as a parameter, the skill. |
| Rollback | A test that runs v0.21.0, v0.22.0 and v0.23.0 from their tags on a database with the new data. |

Order: rule, server with the rollback test, offline, screens, assistants. The rule and the server fix the contract; after them, screens and assistants can be built side by side. Documentation goes with the code.

## What shapes the design

- **Nothing happens without a click**, and no expense is refused for being similar.
- **A merge does not touch amounts.** The user picks the expense with the right amounts, and it takes over notes and receipts from the other. The only change to a balance is the void the user confirmed.
- **Two different answers at once must not void both.** That is why every answer checks both, and why it is an action that an older server refuses instead of half doing it.
- **Older versions drop unknown fields of an expense, but not of the trip.** So the answer is on the trip.
- **"Save anyway" means two payments.** Someone who scans a receipt for a dinner that is already there needs another way on, so the question before saving also offers to save and compare.

## What people will notice after the update

Pairs that are already in open trips are shown at once, so a trip can start with a few questions. Archived trips show none.

## Not in this release

Similar but unequal amounts, more than two at a time, a question in the stay form, repayments, choosing title or date while merging, merging through an assistant, and notifications. The reasons are in the decision.
