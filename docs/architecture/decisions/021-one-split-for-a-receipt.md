# 021. One split for a receipt

**Status** Accepted for [v1.6.0](../../releases/v1.6.0/plan.md) (D17–20). On 2 January 2027 the operator asked for the normal split options on receipts, in the review and when an expense from a receipt is edited.

## The split

A receipt has one split for all its items, made with the editor of an expense typed by hand. It starts equally between the families. A meal on the day of the receipt is offered and never chosen by itself. An item can differ: one family, one person, a plan or a split of its own.

Before, every item was split alone, and "everyone" meant each person by their share. So the same amount gave a family of four 80.00 from a receipt and 60.00 by hand.

## The cents

The sum of the items that do not differ is divided once, and that result is spread over them (`spread` in `packages/domain/src/spread.ts`):

- The parts of an item add up to the item and have its sign.
- The parts of a person or family add up to what one expense with the same total would give them.
- Items that run against the total, such as discounts, come first. After that no rest can change its sign.

Dividing each item alone would give the first family one cent too many for every odd item.

In another currency the items are converted as before. Exact amounts and adjustments are typed in the currency of the receipt and divided in proportion over the converted sum.

## What is stored

The amounts are where they always were, in the `splits` of each line, here as fixed amounts. An item for a plan also keeps the link to it and its participants.

Three optional fields say how it was entered: `split` on the expense, `whole` on a line that follows it, and `credit` on a credit: `shared`, `payer`, or `own` for somebody in particular. Nothing is calculated from them for a balance. The server keeps `split` and `whole` only if they give everybody the same as the lines do and the parts fit the named option. It drops a `credit` that the line does not bear out. When shares do not change, it takes all three from the stored expense, so an older app or an assistant that leaves them out loses nothing.

v1.5.0 ignores the three fields. It reads, renames, voids and posts such an expense with the same amounts. A test runs its code.

## Changing it later

The edit form offers the same split and items. Names, amounts and the total of a receipt still need the review. The server already took such a change, with a preview in the app and the former version in the history.

An expense from before opens with the split most of its amount has. Until somebody changes something its lines stay as recorded, to the cent. A change to one item leaves the split of the others alone. If somebody has changed families since, every new split counts for the families of today, and the form says so. A change to the split divides the items that follow it again, together.

A credit for the payer stays with the payer. A shared credit is divided again by the new shares. One for somebody in particular stays with them. Before v1.6.0 such a credit was stored like a discount; it is recognised by the credits read from the receipt. If other people join a plan now, its items are divided among them, because the server takes no others.

## Not chosen

- **Recalculating saved expenses.** It would change who owes whom without anybody asking for it.
- **Replacing the items by one line.** The list of what was bought would be lost.
- **A setting for the normal split of a trip.** It follows in v1.7.0 (B26).
