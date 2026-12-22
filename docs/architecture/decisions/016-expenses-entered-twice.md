# 016. Expenses entered twice

**Status** Proposed for v0.24.0 (B25). Not built. Extends [002](002-integer-cents.md), [005](005-offline-isolation.md) and [006](006-receipt-review.md), whose rules all still apply.

Two people can enter the same dinner, by hand, from a receipt photo or through an assistant. Both records are valid, so nothing notices, and every family pays its share twice. This is about two **different** expense records. Two edits of the **same** expense are already compared under Sync & history.

## What does not change

- The app asks. It never removes, joins or changes an expense by itself, and the server never refuses one for looking like another.
- A total, a payer, a split or an allocation is never rewritten by an answer. The only thing that moves a balance is voiding the expense the user chose to void.
- Voiding keeps the expense and its history, and it can be restored, as today.
- No stored trip is migrated.

## When two expenses count as similar

One pure function in `packages/domain/src/duplicates.ts` decides, from the current state of the trip. It therefore covers new entries, edits, restored expenses, receipts, offline work and assistants, whichever app version wrote them. Both expenses must be posted, and **all** of this must hold:

1. **Same amount.** The ledger totals are equal, or both were paid in the same currency with the same paid amount (`entryOf`). The sign counts, so a refund only matches a refund. Zero never matches. Nothing is converted for the comparison.
2. **Same day**, and a paying family or the category in common. **Or one day apart**, a paying family in common, and a sign that two entries describe one payment: they have different authors, or exactly one of them has a receipt.
3. **Not known to be different.** They are not linked to different plans, and they are not the costs of two different stays.
4. **Not answered.** Nobody has said "keep both" about them as they are now.

| Example | Asked? |
| --- | --- |
| "Dinner" and "Pizzeria", 87.40, same day, different payers | Yes. The category is the same, and a wrong payer is a common mistake: the form preselects the first family. |
| The dinner typed on Tuesday night by one person, dated Wednesday by another | Yes, if the same family paid. |
| A receipt posted a day after the same person had typed the amount | Yes. |
| 50.00 GBP entered twice at different rates | Yes. |
| Two coffees for 3.50 on one day | Once, when the second is saved. "Save anyway" is remembered. |
| Parking for 20.00 every day, entered by one person | No. |
| Lunch for 20.00 paid by one family and a taxi for 20.00 by another | No. Nothing in common. |
| Breakfast and lunch, each linked to its plan | No. |
| A charge and its refund | No. |

Titles play no part. Two people rarely choose the same one, and a recurring cost always has the same one. The screen shows them.

**Known misses.** 58.50 EUR typed from the bill and 58.93 EUR typed from the card statement; a tip that only one person included; dates two or more days apart; one person who enters a payment twice on neighbouring days without a receipt. A looser rule would ask about ordinary days, and people would stop reading the question.

Three equal expenses are three pairs. Expenses are grouped by amount first, so only equal amounts are compared.

## What is stored

One optional field on the trip:

```ts
notDuplicates?: {ids:[string,string]; seen:[string,string]}[]
```

`ids` are the two expenses in sorted order. `seen` holds, for each of them, the date and the ledger total at the time of the answer, such as `2026-03-03 8740`. The answer counts only while both still match. So a new title, note or category does not ask again, but a new date or amount does if the two are still similar. Replacing an answer or adding one removes those that no longer match.

It is on the trip and not on the expense because older versions drop unknown fields of an expense they save, but keep unknown fields of the trip. It holds no name and no text. Reading ignores a damaged entry, which means asking again.

Everything else uses what exists: a void expense, its earlier versions in `expense_revisions`, and the links of receipts and stays.

## Commands

No new route, entity or tool. `POST /trips/:tripId/commands` with `entity: 'expense'` gets three optional fields beside `value`:

| Answer | Command | The server |
| --- | --- | --- |
| Save anyway, keep both | `save` with `notDuplicateOf: [{id, date, total}]`, at most 20 | Saves the expense as usual. Stores an answer for each listed expense that is still similar and still has that date and total. Any other is skipped without an error, so an entry is never lost over it and the question comes back. |
| Keep only one | `save` that voids one, with `keeps: {id, version}` | Voids only if the other is posted at that version. |
| Merge | `merge` with `voids: {id, version}`. `value` is the kept expense, with its new notes. | See below. |

**Keep both** on two saved expenses saves one of them unchanged. That needs the right to edit it, is queued offline like any edit, and adds one version to its history.

**`keeps` is needed** because two people may answer differently at the same moment. With two ordinary voids, each on its own record and version, both would succeed and the dinner would be gone.

**Merge** happens in one transaction, under the existing mutation ID:

1. Both expenses are posted, at the given versions, and similar. Otherwise 409 `DUPLICATE_CHANGED`, and nothing is written. `keeps` is refused the same way.
2. The other one is voided through `prepareExpense`, as today. That records its previous version and releases its receipts.
3. The kept one is saved through `prepareExpense` with the server's own receipts of both. Its total, what was paid, payers, lines and allocations must be the stored ones, or the command is refused. `RECEIPT_LINK_FIXED` is relaxed for exactly this step. More than ten receipts are refused.
4. A stay that points to the voided expense points to the kept one, and its version goes up.

Sending any of these again with the same mutation ID returns the trip and does nothing. An old version is refused with 409, as today. A merge may use the space kept free for voiding in a full trip.

### What a merge carries over

| Kept expense | From the other |
| --- | --- |
| Amount, currency, rate, payers, split, title, date, category | Nothing. **Choosing the expense to keep is choosing its amounts and split.** |
| Notes | Added below its own if they differ. The text can be edited before confirming, up to the usual 2,000 characters. |
| Receipts | Added. |
| Stay | Taken over. |
| Plan | Not carried over, because it decides the split. |

An expense with a receipt cannot have its amount edited in the app today. A typed expense that takes over a receipt becomes such an expense, and the screen says so before confirming. For the same reason the one with the receipt is suggested as the one to keep.

**Undoing a merge.** Void the kept expense, which frees the receipt, then restore the other. The kept one cannot be restored as well while the other holds the receipt. That is the existing protection against posting one receipt twice.

## Who may answer

The same rule as for editing and voiding: the author or an organizer, on a trip that is not archived.

| Answer | Needs the right to edit |
| --- | --- |
| Keep both | One of the two |
| Keep only one | The one that is voided |
| Merge | Both |

Someone who may do none of these is not asked. An organizer always can, so no pair is without anyone to answer it. A button that is missing for lack of rights is explained in one line. Viewers and archived trips show no question; reopening a trip shows it again.

## Screens

Every text is in both catalogues.

**Before saving**, in the expense form, the edit form, the receipt review and when restoring a voided expense. After pressing Save, a panel above the button shows each similar expense with title, date, amount, payer and whether it has a receipt.

- **Save anyway** saves and counts as "keep both" for all that are shown. At most 20 are sent.
- **Open the other one** closes the form without saving, which the panel says. A receipt stays in the inbox.
- Changing the amount, date, payer, category or plan closes the panel, and Save checks again.
- An edit asks only about pairs it creates. One that is already waiting under Spend does not stop every correction of a title.
- The check runs on what the device knows, so it also works offline.

**Under Spend**, above the list, a card "Entered twice?" with one row for each open pair. Today shows one line that leads there. A row opens a sheet:

| State | What it shows |
| --- | --- |
| Compare | Both side by side, also at 375 px: title, date, amount, amount paid, payers, share of each family, notes, receipt, stay, who entered it (you or someone else). Differences are marked in words, not only by colour. |
| Choose | Keep both. Keep only the left one, keep only the right one. Merge, if either has notes, a receipt or a stay the other lacks. |
| Merge | Which one to keep. If amount, currency, payers or shares differ, nothing is preselected. Otherwise the one with the receipt is, or the older one. Then the notes. |
| Confirm | Which expense is voided, and the balance of each family before and after. If a voided expense has a receipt and this is not a merge, that the receipt returns to the inbox. |
| Changed meanwhile | If either changes while the sheet is open, it returns to Compare and says so. If the pair is no longer similar, it closes with a note. |
| Failed | The reason, with everything still filled in. Trying again uses the same mutation ID. |

A pair is left out while one of the two has a queued change on this device, because its state is not settled.

## Offline and shared devices

On a personal device every answer is stored in the outbox and sent when the connection returns. Other open devices then update as they do for any change.

- The overlay voids the other expense, adds the notes and receipts, and leaves the stay alone. If the stay is edited before the merge is sent, that edit is refused and compared, which is the existing safe path.
- A merge counts as writing both expenses, so later queued edits of either wait for review if it is refused.
- Two people entered the dinner while both were offline: both entries are accepted, and the pair appears on every device after the second sync.
- An answer that is refused because something changed is shown under Sync & history with that reason and can only be discarded. It cannot be sent again against versions nobody compared. The pair is under Spend again if it is still open.

On a shared device nothing is queued. An answer needs a connection, as every change does there.

## Assistants

- `add_expense`, and `save_item` for an expense, add `possible_duplicates` to the answer if there are any: id, title, date, amount and payer of each, and a sentence that the user has to decide. Without any, the answer is exactly as today. The expense is saved in either case, so an old client that ignores the field loses nothing.
- Both tools take an optional `not_duplicate_of`, a list of expense IDs, for "keep both". The tool fills in date and total from the trip it has just read.
- "Keep only one" is `delete_item`, which already voids.
- Merging is left to the app. A new tool name would need a change in the deployment.

The [skill](../../../skills/splitfairy/SKILL.md) says to ask the user and never to void one of a pair unasked. Copies installed elsewhere need the same change.

## Old and new together

Checked on 22 December 2026 by running the code of the tags v0.21.0, v0.22.0 and v0.23.0 on a database written by hand in the form above. All three behaved the same.

| Action in the older version | Result |
| --- | --- |
| Edit settings, edit or void an expense, delete a plan | Works, balances correct, `notDuplicates` unchanged |
| Create a backup | Trip data identical |
| Edit or void an expense that took over a receipt | Works |
| Restore the voided one of a merged pair | Refused while the kept one has the receipt, possible after voiding that |
| Receive a queued "keep both" | Saved without a change. The answer is lost, and the question returns after the upgrade. |
| Receive a queued "keep only one" | Voided as confirmed, without checking the other. This is the one case in which two different answers could void both; both can be restored. |
| Receive a queued merge | Refused as a whole with 400, because it does not know the action. Neither expense changes. |
| Show a queued or refused merge in the older app | Shown as an edit, then as a refused change that can be sent again or discarded. No crash. |

This is why `merge` is an action and not one more field on `save`: an older server would drop the field, save the notes and leave the second expense in the balances. A separate entity would crash the older app's Sync & history screen, which has no description for it.

An answer given before the rollback still counts after upgrading again, unless a date or total was changed meanwhile. An older app used with the new server asks nothing, and its entries appear as pairs in newer ones.

## Left out

- Editing title, date, category or plan while merging. The kept expense can be edited afterwards, within the existing limits.
- Merging three expenses at once, similar amounts, and similar receipts still in the inbox.
- A question in the stay form. A stay's cost that matches another expense appears under Spend after saving.
- Repayments entered twice.
- Moving a private [Wise link](014-bank-links.md) from the voided expense. Its owner sees it as before and can link again.
- Notifications and emails about pairs.

## Order of work

1. Domain: the rule, the answer and their tests, with every example above.
2. Store: `notDuplicateOf`, `keeps` and `merge`, with property tests for balances and the rollback test.
3. Overlay, outbox and refused answers.
4. The question before saving, then the card and the sheet.
5. MCP, the skill and the documents.
