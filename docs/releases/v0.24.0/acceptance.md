# Open acceptance criteria

Everything is built, and the findings of the [reviews](review-summary.md) are fixed. They were approved at pre-squash commit `754f902`. **Understandable is not met**: the release goes out without it, and the first use will show. The CI matrix passed on the released commit. These gates have tests:

| Gate | Test |
|---|---|
| The rule; nothing moves by itself | `tests/duplicates.test.ts` |
| Only the void moves money; atomic and repeatable; only the server's amounts; stale answers; keep both writes no expense; nothing is lost in a merge; permissions on the server | `tests/duplicate-answers.test.ts` |
| Stay and Wise links follow the payment, except the new stay form | `tests/duplicate-answers.test.ts`, `tests/duplicate-rollback.test.ts` |
| Assistants, comparing the fields of the answers and not yet their bytes with v0.23.0 | `tests/mcp.test.ts` |
| Rollback | `tests/duplicate-rollback.test.ts` |
| Before saving; offline answers; shared device; two languages; the new stay form | `tests/browser/twice.spec.ts`, `tests/duplicate-offline.test.ts` |
| After synchronizing | `tests/e2e/twice.spec.ts` |

- **The rule.** Every example in [decision 016](../../architecture/decisions/016-expenses-entered-twice.md) is a test, asked or not asked, in both orders of the pair. So are each paid currency, two paid amounts that convert to one total, refunds, zero, drafts, voided expenses, month and year ends, several payers and several plans.
- **Nothing moves by itself.** Property test: finding pairs and "keep both" leave every total, payer, split, allocation and balance as they were.
- **Only the void moves money.** Property test with random ledgers, foreign amounts and people who changed family: after "keep only one" and after a merge, the balances equal those before without the voided expense, to the cent. The kept expense has the same total, payers, lines and allocations.
- **Atomic and repeatable.** Each command sent twice acts once. If any step of an answer fails, the stored trip, the history and the Wise links are byte-identical.
- **Only the server's amounts.** An answer whose `value` has another total, payer, split, title or receipt changes none of them.
- **Stale answers.** A change to either expense makes every answer fail with 409 and no change. Two people who each keep a different one end with exactly one posted expense, also with three equal expenses and in every order. An answer after "keep both" is refused, and "keep both" twice succeeds.
- **Keep both writes no expense.** Both versions and the history stay as they were, and an edit queued elsewhere still goes through.
- **Nothing is lost in a merge.** Receipts with several photos and notes arrive at the kept expense. The voided one has its history. The documented way to undo a merge works. Notes over the limit and more than ten receipts are refused without a change.
- **Stay and Wise links follow the payment**, for "keep only one" and for a merge. Editing the stay afterwards does not change a cost that others share too. A stay whose cost has a receipt can be saved from its form and by an app of v0.23.0. The owner of a Wise link finds it on the kept expense, also after linking the same transaction to both. For everyone else the answer, the trip, the activity, the events and the log are byte-identical whether or not a link exists.
- **Remembered.** After "keep both" nobody is asked again, on any device, also after a backup and restore. A new title does not ask again. A new date or amount does, if the two are still similar.
- **An entry is never refused for being similar.** Not in the app, over the API or through an assistant, and not when a listed expense is unknown or has changed.
- **Permissions.** Author, other member, organizer and viewer, for each answer, on an open and an archived trip. The server refuses what the screen does not offer. A member of another trip learns nothing.
- **Before saving.** Adding, editing, posting a receipt and restoring each ask, save anyway, save and compare, or open the other one. A receipt scanned for a dinner that was typed before can be merged with it without a second scan. An edit does not ask about a pair that is already waiting. Offline the same.
- **After synchronizing.** Two devices enter the same dinner offline. Both show the pair after both have synchronized, and an answer on one removes it on the other.
- **Offline answers.** Each answer given offline is shown at once, survives a reload and is sent once. A refused one says why, can be discarded and leaves the pair open. Later edits of both expenses wait with it. A pair with an expense that is itself queued can be answered, and the answer waits if that expense is refused.
- **Shared device.** Answers work with a connection. Without one they fail with a reason, and nothing is stored on the device.
- **Assistants.** Without a pair, both answers are byte-identical to v0.23.0. With one they name it. The list of tools is unchanged. `not_duplicate_of` is remembered. `get_trip` is identical with and without stored answers.
- **Rollback.** v0.21.0, v0.22.0 and v0.23.0, run from their tags, open, edit, void, back up and restore a database with answers and merged expenses. Balances and answers are unchanged when the new version returns. Each refuses a queued answer as a whole, and its app shows it without a crash. The one known limit, saving a stay whose cost has a receipt and is still a single line paid by one family, is asserted as it is, with a receipt of several items.
- **Two languages.** Every state in English and German, at 375 px and on a desktop. Nothing is cut off, no axe finding, all of it possible by keyboard, and differences are not shown by colour alone.
- **Understandable.** Two people who did not build it, one per language, can say what each button will do before pressing it. Until then this gate is open.
- **Large trips.** A trip with 2,000 expenses, all of one amount and day, stays usable and shows at most 100 pairs. With 16,000 the search ends after the fixed number of comparisons. The measured time is recorded.
- Type check, unit suite, build and the full Playwright matrix pass in CI on the tagged commit.
- Independent code and security reviews approve the shipped tree.

Use the [test gates](../../testing/strategy.md) and [shared evidence](../integration.md).
