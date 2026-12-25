# 017. Rewards and credits on receipts

**Status** Accepted for v1.1.0 (D16). Not released, see its [progress](../../releases/v1.1.0/progress.md). Extends [002](002-integer-cents.md), [006](006-receipt-review.md), [015](015-more-currencies.md) and [016](016-expenses-entered-twice.md), whose rules all still apply. The texts, worked cases and criteria are in the [plan](../../releases/v1.1.0/plan.md).

A receipt can be partly paid with a reward, a gift card or store credit. The reader listed such a line as an item with a minus, or left it out, and the review shared it or the difference among everyone. But a reward often belongs to the family that paid. Only the people on the trip know that.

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
| Card payment, cash, change, points earned, a balance, "you saved", a new voucher for the next purchase | Not a credit. If the reader lists it, it stays an item, the totals differ and the review stops |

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

- The question to the model does not change. It lists a redeemed reward as an item with a minus, as it did before.
- The server moves an item with a minus into `credits` if its label names a reward, gift card, voucher or store credit. A deposit return and a voucher for the next purchase stay items, and so does such a line with nothing beside it, which is a refund. No line is dropped or changed.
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
- **Asking the model for credits.** It found every one, but it added included tax to a total, once with items that matched the wrong total. It also needed rules that removed lines, and those lost real vouchers.

## Consequences

- An ordinary discount that the reader missed costs one more tap.
- A credit with a label the server does not know stays an ordinary line, which is shared like a discount.
- If the receipt prints only the full total, the reader leaves the credit out, the totals match and nothing asks. A hint under the total says to enter what was actually charged or paid.
- A person who moves to another family while an expense with a shared credit waits offline leaves the credit with the old family.
- Double entries and Wise links compare the total, which is what was charged, so their rules do not change.
