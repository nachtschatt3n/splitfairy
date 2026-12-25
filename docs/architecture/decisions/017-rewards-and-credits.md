# 017. Rewards and credits on receipts

**Status** Accepted for v1.1.0 (D16). Not released, see its [progress](../../releases/v1.1.0/progress.md). Reading and storing credits ships only if its measurement passes. Extends [002](002-integer-cents.md), [006](006-receipt-review.md), [015](015-more-currencies.md) and [016](016-expenses-entered-twice.md), whose rules all still apply. The texts, worked cases and criteria are in the [plan](../../releases/v1.1.0/plan.md).

A receipt can be partly paid with a reward, a gift card or store credit. The reader left such a line out, and the review offered the difference as a discount for everyone. But a reward often belongs to the family that paid. Only the people on the trip know that.

## Decision

- **The total stays what was charged.** A credit is a negative line. If it belongs to the payer, it lowers only the payer's share, and the others pay their share of the full price.
- **Nobody guesses who gets a credit.** The review asks, chooses nothing in advance, and cannot be confirmed before the answer. With one family on the trip there is no question, and a credit without an answer that counts is the payer's.
- **An open difference leads to the same question**, because the reader will miss some credits.
- **A family that bought nothing gets nothing**, unless a person chooses that.

## What counts as a credit

| Printed line | Read as |
| --- | --- |
| Redeemed reward, cashback, store credit, gift card, voucher, before or after the total | Credit |
| Product coupon, loyalty price, multibuy saving | Discount, an item |
| Deposit return | Deposit return, an item |
| Advance payment for a room | An item |
| Card payment, cash, change, points earned, a balance, "you saved", a new voucher for the next purchase | Left out |

## The answers

| Answer | Effect |
| --- | --- |
| Everyone pays less | Divided in proportion to what each family bears of the items, after discounts. Not offered if no family bears a positive amount. |
| Only the payer pays less | A fixed amount for the family in "Paid by". It also works for a family without people or with weight 0. |
| More… | Another family, a person, a plan or a custom split, as for any item. |

The first two are stored in the review draft as two special targets. They become amounts only when the expense is built, so they follow a corrected payer and reassigned items. A credit never gets the meal of the day, and "Apply to all" skips it.

**Exact cents.** In another currency the goods are converted first, exactly as without a credit. The credits get what is left to the converted total, one after the other. With a payer's credit, every other family therefore owes to the cent what it owes at the full price.

## After posting

A payer's credit belongs to whoever paid. The edit form and `save_item` refuse a new payer while a receipt expense has a negative line that is a fixed amount for the old payer alone. The way out is to void the expense and review the receipt again. An older app or a direct API call is not stopped.

Both answers are stored as fixed amounts for families, so they do not follow a plan whose people change later. If that happens while the expense waits offline, the conflict screen does not resubmit it. It says to discard the change and review the receipt again, or, for an expense already posted, to make the change again there. A posted expense keeps its shares.

## Reading and storing

- The model may return `credits`, a list of label and amount, beside `items`. The server uses the absolute amount and drops zeros. The rule for the total does not change.
- If the list is missing or malformed, or items and credits exceed 500 lines together, the credits are ignored and the rest of the reading is kept.
- Rules on the server leave out a credit that names only a way of paying or a total. If the receipt adds up without them, they also leave out a voucher for the next purchase and tax that the prices include. One word that the rules for payments, totals and tax do not know keeps the line. A voucher for the next purchase stays only with a word for redeemed that the rule knows. The rules are this narrow because a credit that disappears on a receipt with only the full total is never asked about.
- The self-check compares items minus credits with the total. It is skipped if the items alone equal the total and a credit was found. A second reading is never taken if its credits add up to less than those of the first, not counting what these rules left out, or if it raises the total and has no credit.
- The receipt gets an optional field `credits`, with its lines and the number of pages they were read from. It is valid for every currency and ignored if the number of pages no longer fits. A new reading and a merge clear it. No stored trip is migrated.

## Old and new together

What v1.0.0 does, run from its tag in [`tests/receipt-credits-rollback.test.ts`](../../../tests/receipt-credits-rollback.test.ts):

| Case | Result |
| --- | --- |
| A receipt with `credits` | It does not know the field, sees a difference and stops. |
| A review draft with one of the two special targets | It says that nobody shares the line, and stops. The answer is still there when the new version returns. |
| A review draft with an unanswered credit | It asks who shares the item, and stops. |
| An expense with a credit | An ordinary expense. It can be posted, edited, voided and restored. |
| Two receipts with `credits` that are combined | It leaves the field, which the new version then ignores, because the number of pages no longer fits. |

## Rejected

- **Credits among the items.** In an older app the totals would match, and the credit would be shared silently.
- **An answer chosen in advance.** It would be right for some families and wrong for others, and nobody would notice.
- **Moving the credit when the payer changes after posting.** It would recalculate every other line with today's people and weights.
- **Dividing a shared credit by weight.** A family that bought nothing would get a part.

## Consequences

- An ordinary discount that the reader missed costs one more tap.
- A total misread too low on an ordinary receipt may need a person to correct it.
- If the reader misses a credit and the printed total is the one before it, or if it reads a voucher as a discount, the totals match and nothing asks. A hint under the total says to enter what was actually charged or paid.
- A redeemed voucher that is named after the next purchase, without a word for redeemed that the rule knows, is left out if only the full total is printed. The same happens to a difference that equals a line that names only a tax to the cent, for example because the subtotal was read as the total. Nothing asks then.
- A person who moves to another family while an expense with a shared credit waits offline leaves the credit with the old family.
- Double entries and Wise links compare the total, which is what was charged, so their rules do not change.
