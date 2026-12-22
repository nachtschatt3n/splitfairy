# 016. Expenses entered twice

**Status** Proposed for v0.24.0 (B25). Built and reviewed; the understandability gate, the final approval and the CI matrix are open. Extends [002](002-integer-cents.md), [005](005-offline-isolation.md) and [006](006-receipt-review.md), whose rules all still apply.

Two people can enter the same dinner, by hand, from a receipt photo or through an assistant. Both records are valid, so nothing notices, and every family pays its share twice. This is about two **different** expense records. Two edits of the **same** expense are already compared under Sync & history.

## What does not change

- The app asks. It never removes, joins or changes an expense by itself, and the server never refuses one for looking like another.
- Only expenses of the same trip are compared, and only members of that trip see the question.
- A total, a payer, a split or an allocation is never rewritten by an answer. The only thing that moves a balance is voiding the expense the user chose to void.
- Voiding keeps the expense and its history, and it can be restored, as today.
- No stored trip is migrated.

## When two expenses count as similar

One pure function in `packages/domain/src/duplicates.ts` decides, from the current state of the trip. It therefore covers new entries, edits, restored expenses, receipts, offline work and assistants, whichever app version wrote them. Both expenses must be posted, and **all** of this must hold:

1. **Same amount.** If both say what was paid in another currency (`entryOf`), that currency and that amount are equal. Otherwise the ledger totals are equal. The sign counts, so a refund only matches a refund. Zero never matches. Nothing is converted for the comparison.
2. **Same day**, and a paying family or the category in common. **Or one day apart**, a paying family in common, and a sign that two entries describe one payment: they have different authors, or exactly one of them has a receipt. An expense that is only queued on this device has no author yet and counts as the user's own.
3. **Not known to be different.** Not when both are linked to plans and have none in common. Not when they are the costs of two different stays.
4. **Not answered.** Nobody has said "keep both" about them as they are now.

| Example | Asked? |
| --- | --- |
| "Dinner" and "Pizzeria", 87.40, same day, different payers | Yes. The category is the same, and a wrong payer is a common mistake: the form preselects the first family. |
| The dinner typed on Tuesday night by one person, dated Wednesday by another | Yes, if the same family paid. |
| A receipt posted a day after the same person had typed the amount | Yes. |
| 50.00 GBP entered twice at different rates | Yes. |
| 50.00 GBP, and the 58.50 EUR it became typed as euros | Yes. |
| 100.00 CZK and 100.10 CZK, both worth 4.04 EUR | No. Two different amounts were paid. |
| Two coffees for 3.50 on one day | Once, when the second is saved. "Save anyway" is remembered. |
| Parking for 20.00 every day, entered by one person | No. |
| Lunch for 20.00 paid by one family and a taxi for 20.00 by another | No. Nothing in common. |
| Breakfast and lunch, each linked to its plan | No. |
| A charge and its refund | No. |

Titles play no part. Two people rarely choose the same one, and a recurring cost always has the same one. The screen shows them.

**Known misses.** 58.50 EUR typed from the bill and 58.93 EUR typed from the card statement; a tip that only one person included; dates two or more days apart; one person who enters a payment twice on neighbouring days without a receipt; the same amount with neither payer nor category in common. **Known false alarm.** Two people of one family who take turns entering the same daily cost are asked for each pair of days. A looser rule would ask about ordinary days, and people would stop reading the question.

Three equal expenses are three pairs. Expenses are grouped by amount and sorted by date, so only equal amounts at most a day apart are compared. The latest come first, and at most 100 pairs are returned, because equal expenses make far more pairs than expenses. The search also ends after two million comparisons, which about 2,000 expenses of one amount and day reach when no two match. Without that, somebody could enter so many of them that Today and Spend freeze for everyone. The pairs found until then are shown.

## What is stored

One optional field on the trip:

```ts
notDuplicates?: {ids:[string,string]; seen:[string,string]}[]
```

`ids` are the two expenses in sorted order. `seen` holds, for each of them, the date and the ledger total at the time of the answer, such as `2026-03-03 8740`. The answer counts only while both still match. So a new title, note or category does not ask again, but a new date or amount does if the two are still similar. Replacing an answer or adding one removes those whose expenses are both posted and no longer match. An answer about a voided expense stays, so that restoring it does not ask again. At most 2,000 are kept, and the oldest go first.

It is on the trip and not on the expense because older versions drop unknown fields of an expense they save, but keep unknown fields of the trip. It holds no name and no text. Reading ignores a damaged entry, which means asking again. `get_trip` leaves the field out, because an assistant can do nothing with it.

Everything else uses what exists: a void expense, its earlier versions in `expense_revisions`, and the links of receipts and stays.

## Commands

No new route, entity or tool. `POST /trips/:tripId/commands` with `entity: 'expense'` learns two things.

**Save anyway.** `save` gets the optional field `notDuplicateOf: [{id, date, total}]` beside `value`, at most 20. The expense is saved as usual. An answer is stored for each listed expense that is still similar and still has that date and total. Any other is skipped without an error, so an entry is never lost over it and the question comes back.

**An answer about two saved expenses** is one new action:

```ts
{entity:'expense', action:'resolve', expectedVersion, value, pair:{answer:'both'|'one'|'merge', id, version}}
```

`value` is the expense to keep, complete, and `expectedVersion` is its version. `pair` names the other one. For `both` it does not matter which is which. All three answers need both expenses posted, at the given versions, similar and not answered. Otherwise the server answers 409 `DUPLICATE_CHANGED` and writes nothing. The one exception is `both` for a pair already answered that way, which succeeds and changes nothing, also at other versions, as long as both are posted and the answer still counts.

| Answer | In one transaction |
| --- | --- |
| `both` | Stores the answer. No expense gets a new version, so nobody's queued edit is refused because of it. |
| `one` | Voids the other through `prepareExpense`, as today: its previous version is recorded and its receipts return to the inbox. The kept one is not touched. |
| `merge` | Voids the other the same way. Then saves the kept one through `prepareExpense`, with the receipts of both and the notes from `value`. Its version always goes up. |

- **From `value` the server uses the ID, and for a merge the notes (without any, the kept expense keeps its own). Everything else comes from its own copy.** So no client can change an amount, a payer or a split with an answer, and nothing needs to be compared.
- A merge adds the server's own list of receipts of the other expense. `RECEIPT_LINK_FIXED` is relaxed for exactly this call. More than ten receipts are refused with `EXPENSE_RECEIPTS_LIMIT`.
- Because the version of the kept expense is checked too, two people who keep different ones cannot void both. The second is refused.
- The same mutation ID again returns the trip and does nothing.
- An answer may use the space kept free for voiding in a full trip. It is no free pass like `delete`: `saveTrip` must not treat every action other than `save` as one.
- The activity log says "keep expense", "void expense" or "merge expense".

`value` is complete although little of it is used, because an older app that finds the command in its outbox lays it over the trip as if it were an edit.

### What follows the payment

For `one` and `merge`, both records described one payment. What points to that payment therefore moves to the kept expense, whichever answer was given:

- **A stay** whose cost was the voided expense gets the kept one, and the stay's version goes up. Otherwise it would show no cost, and someone would enter it a third time.
- **Private [Wise links](014-bank-links.md)** of every member move with one `UPDATE OR IGNORE wise_links SET expense_id=…` inside the transaction. The answer, the activity and the log say nothing about them, not even a count, so nobody learns that a link exists. Its owner finds it on the kept expense. If the owner had linked the same transaction to both, the second link stays at the voided expense, which decision 014 already covers.

### What a merge carries over

| Kept expense | From the other |
| --- | --- |
| Amount, currency, rate, payers, split, title, date, category | Nothing. **Choosing the expense to keep is choosing its amounts and split.** |
| Notes | Added below its own if they differ. The text can be edited before confirming, up to the usual 2,000 characters. |
| Receipts | Added. |
| Plan | Not carried over, because it decides the split. |

An expense with a receipt cannot have its amount edited in the app today. A typed expense that takes over a receipt becomes such an expense, and the screen says so before confirming. For the same reason the one with the receipt is suggested as the one to keep.

**A stay's cost with a receipt.** Today the stay form sends its cost back whole, and the server refuses a cost with a receipt (`BOOKING_LINK`). The number of items on the receipt does not matter: a stay whose cost is a single line paid by one family, as a typed one is, could then not be saved at all after it took over any receipt, not even its address. So the server accepts receipts on a cost that already existed, which also covers apps that were not updated yet. If the split differs, it still refuses such a cost, because an older form rebuilds it from the guests. The new form leaves a cost alone that has a receipt or another category than Stay, as it already does with a cost that was reshaped under Spend.

**A stay's cost that others share.** A stay can now point to an expense that was typed under Spend and is shared by people who are not staying. The form used to rebuild every simple cost from the guests, so a new address would have moved balances. It now leaves a cost alone if the guests do not give the same split. It sends any other cost only when the amount, the payer, the split, the guests, the first night or the name changed, and keeps the title, date and split that were not touched. An older app still rebuilds a cost without a receipt. That weakness is older than this feature; it lasts until the device has the new version.

**Undoing.** After "keep only one": restore the voided expense. That works only until its receipt, if it had one, is discarded or entered again, and the screen says so before confirming. After that the expense has to be typed again. After a merge: void the kept expense, which frees the receipts, then restore the other. The kept one cannot be restored as well while the other holds the receipt. That is the existing protection against posting one receipt twice. The stay and Wise links do not move back. The stay shows no cost after a merge is undone.

## Who may answer

The same rule as for editing and voiding: the author or an organizer, on a trip that is not archived.

| Answer | Needs the right to edit |
| --- | --- |
| Keep both | One of the two |
| Keep only one | The one that is voided |
| Merge | Both |

Someone who may do none of these is not asked. An organizer always can, so no pair is without anyone to answer it. A button that is missing for lack of rights is explained in one line. Viewers and archived trips show no question; reopening a trip shows it again.

Moving a stay's link needs no further right, because every member may edit stays.

## Screens

Every text is in both catalogues. The screens never say "duplicate", "pair" or "resolve". They ask whether this is **one payment or two**.

**Before saving**, in the expense form, the edit form, the receipt review and when restoring a voided expense. After pressing Save, a panel above the button shows each similar expense with title, date, amount, payer and whether it has a receipt.

| Button | Effect |
| --- | --- |
| **Two payments: save** | Saves, and counts as "keep both" for all that are shown. At most 20 are sent. |
| **One payment: save and compare** | Saves without an answer, closes the form and opens the comparison below with the first one shown. |
| **Show the other one** | Closes the form without saving, which the panel says. A receipt stays in the inbox. |

The middle button is needed for the most common case, a receipt scanned for a dinner that was already typed. Without it the only ways were to throw the entry away or to state that there were two payments, after which nobody is ever asked again.

- Changing the amount, currency, date, payer, category or plan closes the panel, and Save checks again.
- If the reply to a save is lost, the same form saves again with the same mutation ID and the first answer. It never asks about its own entry. An expense that has come in since is then a question under Spend.
- The three buttons check the form as Save does.
- An edit asks only about pairs it creates. One that is already waiting under Spend does not stop every correction of a title.
- The check runs on what the device knows, queued changes included, so it also works offline.

**Under Spend**, above the list, a card "Entered twice?" with one row for each open pair. Today shows one line that leads there. A row opens a sheet:

| State | What it shows |
| --- | --- |
| Compare | Both side by side, also at 375 px: title, date, amount, amount paid, payers, share of each family, plan, notes, receipt, stay, who entered it (you or someone else). Differences are marked in words, not only by colour. |
| Choose | **Two payments: keep both.** **One payment: keep only the left one**, or **only the right one**, each named by title and amount. **One payment: merge**, with the explanation "Keep one and add the receipt and notes of the other", offered if either has notes or a receipt that the other lacks. |
| Merge | Which one to keep. If amount, currency, payers or shares differ, nothing is preselected. Otherwise the one with the receipt is, or the older one. Then the notes. |
| Confirm | Which expense is voided, that it can be restored, and the balance of each family before and after. If the voided one has a receipt and this is not a merge: that the receipt returns to the inbox and has to be discarded there, that the expense cannot be restored after that, and that merging keeps the receipt. Who may not merge reads that an organizer can. |
| Changed meanwhile | If the content or version of either changes while the sheet is open, it returns to Compare and says so. If the pair is no longer similar, it closes with a note. |
| Failed | The reason, with everything still filled in. Trying the same answer again uses the same mutation ID. |

## Offline and shared devices

On a personal device every answer is stored in the outbox and sent when the connection returns. Other open devices then update as they do for any change.

- The overlay does what the server does, except for the stay and Wise links. If the stay is edited before the answer is sent, that edit is refused and compared, which is the existing safe path.
- A pair may contain an expense that is itself only queued. The answer is then made on top of that change, like an edit of an edit. If that change was or is refused, the answer waits for review too.
- An answer counts as writing both expenses, so later queued edits of either wait for review if it is refused.
- Two people entered the dinner while both were offline: both entries are accepted, and the pair appears on every device after the second sync.
- An answer given offline arrives late: it is applied if both expenses are as they were shown. If not, it is refused as a whole. The first answer that arrives wins.
- A refused answer is shown under Sync & history with what was answered, about which two expenses, and the reason. After a 409 it can only be discarded, because it cannot be compared there. The pair is under Spend again if it is still open. A later edit of the kept expense can be compared and sent again; it never carries receipts of a merge that was refused. After any other refusal **Retry unchanged** stays, as for every change. That is safe, because the server checks both versions again.

On a shared device nothing is queued. An answer needs a connection, as every change does there.

## Assistants

- `add_expense`, and `save_item` for an expense, add `possible_duplicates` to the answer if the saved expense is in an open pair: id, title, date, amount and payer of at most five. `possible_duplicates_note` beside it says that the user has to decide. Amounts are in whole currency units, as in the answer of `add_expense`. Without any, the answer is exactly as today. The expense is saved in either case, so an old client that ignores the field loses nothing.
- Both tools take an optional `not_duplicate_of`, a list of expense IDs, for "keep both". The tool fills in date and total from the trip it has just read and ignores unknown IDs. `save_item` takes it beside `item` and refuses it for anything but an expense.
- "Keep only one" is `delete_item`, which already voids. It does not check the other expense, so the assistant reads the trip again first. The stay and Wise links stay with the voided one.
- Merging is left to the app. A new tool name would need a change in the deployment.

The [skill](../../../skills/splitfairy/SKILL.md) says to ask the user and never to void one of a pair unasked. Copies installed elsewhere need the same change.

## Old and new together

Checked on 22 December 2026 by running the code of the tags v0.21.0, v0.22.0 and v0.23.0 on a database written by hand in the form above. All three behaved the same.

| Action in the older version | Result |
| --- | --- |
| Edit settings, edit or void an expense, delete a plan | Works, balances correct, `notDuplicates` unchanged |
| Create a backup | Trip data identical. A merge moves no receipt file and removes no receipt, so the backup finds every file it asks for. |
| Edit or void an expense that took over a receipt | Works |
| Restore the voided one of a merged pair | Refused while the kept one has the receipt, possible after voiding that |
| Save a stay whose cost has a receipt and is still a single line paid by one family, such as a typed cost that took over any receipt in a merge | **Refused** with "Invalid booking cost link". Nothing is lost. The expense itself can still be edited and voided, and voiding it unlocks the stay. |
| Receive a queued "Save anyway" | Saved. The answer is lost, and the question returns after the upgrade. |
| Receive a queued answer about two saved expenses | Refused as a whole with 400, because it does not know the action. Neither expense changes. It can be sent again after the upgrade. The older app shows the list of issues of the validation as the reason, in English. This version says that the server cannot take the answer right now. |
| Send an answer again whose reply was lost before the rollback | Refused with 400, before the server looks at the mutation ID. The app then says that nothing was changed although the answer counts. No data is lost, and the trip shows the result. |
| Show a queued or refused answer in the older app | Shown as an edit, then as a refused change that can be sent again or discarded, in both languages. No crash. |
| Show the new entries of the activity log | "merge an expense" in English, the stored words in German |

The refused stay is the one limit of a rollback. It affects whoever could otherwise edit the cost: its author and the organizers. The older code already has it for any stay whose cost was linked to a receipt through the API. The alternative was to cut the stay from its cost in every merge with a receipt, which would lose something for everyone instead of locking one form after a rollback.

This is why an answer is an action and not a field on `save`. An older server drops a field it does not know. It would then void one expense without checking the other, so two different answers could void both, or save the notes of a merge and leave the second expense in the balances. A separate entity would crash the older app's Sync & history screen, which has no description for it.

An answer given before the rollback still counts after upgrading again, unless a date or total was changed meanwhile. An older app used with the new server asks nothing, and its entries appear as pairs in newer ones. When an older app voids an expense by hand, a queued answer about it is refused.

## Left out

- Editing title, date, category or plan while merging. The kept expense can be edited afterwards, within the existing limits.
- Merging three expenses at once, similar amounts, and similar receipts still in the inbox.
- A question in the stay form. A stay's cost that matches another expense appears under Spend after saving.
- Repayments entered twice.
- Notifications and emails about pairs.

## Order of work

1. Domain: the rule, the answer and their tests, with every example above.
2. Store: `notDuplicateOf` and `resolve`, with property tests for balances and the rollback test.
3. Overlay, outbox and refused answers.
4. The question before saving, then the card and the sheet.
5. MCP, the skill and the documents.
