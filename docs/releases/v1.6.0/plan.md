# v1.6.0 candidate: a receipt is split like any other expense

D17–20, lane D. Builds on v1.5.0. Asked for by the operator on 2 January 2027. Gates are in the [acceptance](acceptance.md).

## What is wrong today

| | Expense typed by hand | Receipt |
|---|---|---|
| Start | Equally between the families | Nothing chosen, or the only meal of that day |
| "Everyone" | Each family pays the same | Each person pays by their share, so a larger family pays more |
| Split options | For the whole amount, one tap away | Only for one item, behind More and a list. "Apply to all" does not offer them |
| By family, exact amounts, adjustments | Always | Refused when the receipt is in another currency |
| Changing the split later | In the edit form | Not possible. Void the expense and review the receipt again |

For a family of four and one of two, 120.00 is split 60.00 and 60.00 by hand, and 80.00 and 40.00 from a receipt. The code of v1.5.0 gives these numbers.

The causes are `sharers` in `receipt-draft.ts`, which takes the weight of each person for "everyone", and `simpleSplit` in `money.tsx`, which excludes every expense with a receipt. The server already accepts a changed split of such an expense.

## D17 The split of the whole receipt

- A receipt has one split for all its items, made with the same editor and the same start as an expense typed by hand: equally between the families.
- **The same total gives the same cents.** The amount is divided once, as for an expense typed by hand, and then spread over the items. Dividing each item on its own would give the first family an extra cent for every odd item.
- The items keep their names and amounts. Each stores its part as fixed amounts, which v1.5.0 already reads.
- How it was entered is stored beside the items, so that the editor can open with it again. It is a new optional field. An older version ignores it and keeps the right amounts.
- Needs a decision record (021) before code, with a trial of the last release on such data.

## D18 The review

- "How is it split?" stands below the total: one line, "Equally between the families", and "Other split options", as in the form for an expense. "For" with the plans stands beside it.
- Every item follows it, so an ordinary receipt needs no answer for each item.
- An item can still differ: one family, one person, a plan, or a split of its own. The item says so, and one tap brings it back.
- Exact amounts and adjustments are for what is left after the items that differ, and the screen shows that amount.
- "Who shares what" shows what each family pays before confirming.
- "Apply to all" goes, because the split of the whole receipt replaces it.
- Credits keep their own question. "Everyone pays less" goes by the new shares.
- A review that was begun in an older version keeps its answers. An item answered "Everyone" there follows the receipt, and the amounts on the screen show it.

## D19 Changing it after confirming

- Edit on an expense from a receipt opens the same split and the same items, without voiding.
- The preview shows what changes for each family and person, and the change is kept in the history.
- Amounts of items and the receipt's total still need the review. Payers, title and date stay as they are today.
- The credit of a payer stays with the payer. A shared credit is divided again.
- Renaming alone never changes a share, also of an expense made before this version.
- An expense from an older version opens with the split it has. Nothing is changed until somebody saves another one.
- Two people editing at once, and an edit made offline, end in the same conflict screen as today.

## D20 Receipts in another currency

- All six options work. The total is converted once, then divided.
- Exact amounts are typed in the currency of the receipt and converted together, so that they add up to the cent.

## Not in this release

Existing expenses are not recalculated. Splitting several receipts at once, and changing items through an assistant, stay as they are.

## Order

D17, then D18, D19 and D20 on one branch. Two independent reviews, code and security, of the whole. The review of the code checks the cents with generated receipts.
