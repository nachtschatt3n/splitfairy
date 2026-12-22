# Open acceptance criteria

Nothing is built yet, so no gate is met. A gate names the test that proves it when it is.

- **The rule.** Every example in [decision 016](../../architecture/decisions/016-expenses-entered-twice.md) is a test, asked or not asked, in both orders of the pair. So are each paid currency, refunds, zero, drafts, voided expenses, month and year ends, and several payers.
- **Nothing moves by itself.** Property test: finding pairs and "keep both" leave every total, payer, split, allocation and balance as they were.
- **Only the void moves money.** Property test with random ledgers, foreign amounts and people who changed family: after "keep only one" and after a merge, the balances equal those before without the voided expense, to the cent. The kept expense has the same total, payers, lines and allocations.
- **Atomic and repeatable.** Each command sent twice acts once. If any step of a merge fails, the stored trip and the history are byte-identical.
- **Stale answers.** A change to either expense makes "keep only one" and merge fail with 409 and no change. Two people who each keep a different one end with exactly one posted expense.
- **Nothing is lost in a merge.** Receipts with several photos, notes and a stay's link arrive at the kept expense. The voided one has its history. The documented way to undo a merge works. Notes over the limit and more than ten receipts are refused without a change.
- **Remembered.** After "keep both" nobody is asked again, on any device, also after a backup and restore. A new title does not ask again. A new date or amount does, if the two are still similar.
- **An entry is never refused for being similar.** Not in the app, over the API or through an assistant, and not when a listed expense is unknown or has changed.
- **Permissions.** Author, other member, organizer and viewer, for each answer, on an open and an archived trip. The server refuses what the screen does not offer. A member of another trip learns nothing.
- **Before saving.** Adding, editing, posting a receipt and restoring each ask, save anyway, or open the other one. An edit does not ask about a pair that is already waiting. Offline the same.
- **After synchronizing.** Two devices enter the same dinner offline. Both show the pair after both have synchronized, and an answer on one removes it on the other.
- **Offline answers.** Each answer given offline is shown at once, survives a reload and is sent once. A refused one says why, can be discarded and leaves the pair open. Later edits of both expenses wait with it.
- **Shared device.** Answers work with a connection. Without one they fail with a reason, and nothing is stored on the device.
- **Assistants.** Without a pair, both answers are byte-identical to v0.23.0. With one they name it. The list of tools is unchanged. `not_duplicate_of` is remembered.
- **Rollback.** v0.21.0, v0.22.0 and v0.23.0, run from their tags, open, edit, void, back up and restore a database with answers and merged expenses. Balances and answers are unchanged when the new version returns. Each refuses a queued merge as a whole, and its app shows it without a crash.
- **Two languages.** Every state in English and German, at 375 px and on a desktop. Nothing is cut off, no axe finding, all of it possible by keyboard, and differences are not shown by colour alone.
- **Large trips.** A trip with 2,000 expenses, all of one amount, stays usable. The measured time is recorded.
- Type check, unit suite, build and the full Playwright matrix pass in CI on the tagged commit.
- Independent code and security reviews approve the shipped tree.

Use the [test gates](../../testing/strategy.md) and [shared evidence](../integration.md).
