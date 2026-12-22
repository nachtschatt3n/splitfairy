# 011. Foreign-currency entry on a single-currency ledger

**Status** Implemented.

Amend [002](002-integer-cents.md): an expense may be entered in the trip's other supported currency,
converted once when it is saved. The ledger itself stays single-currency, so mixed-currency ledgers
remain out of scope and no stored balance is ever reinterpreted. [015](015-more-currencies.md) extends
this to more currencies.

An expense keeps `total`, `payers`, `lines` and `allocations` in trip-currency cents. A foreign entry
adds `entryCurrency`, `entryTotal` and `entryRate`, and the server refuses the record unless
`convertCents(entryTotal, entryRate)` equals `total`, so the two can never drift apart. An expense in
the trip's own currency carries none of the three fields, giving every amount exactly one spelling and
leaving legacy records untouched.

The rate is the group's agreed figure, not a market feed: an organizer sets `foreignRate` on the trip
and each expense may override it. Rates are therefore recorded per expense and never recomputed, so
changing the trip rate cannot move a balance that has already been settled. Converting at entry rather
than at roll-up keeps the existing cent-exactness invariants in `accounting.ts` untouched.

Conversion is exact decimal arithmetic, not floating point. A rate carries at most six decimals, so
`convertCents` reads those digits off the fixed-point text and rounds the scaled integer product half
away from zero. Multiplying cents by a binary64 rate is not good enough: `50 * 1.15` evaluates to
57.49999999999999, which rounds down to 57 cents and leaves the stored total a cent short of the
amount that was typed.

Several contributions to one foreign expense convert through `convertParts`, which hands out the
total's cents by largest remainder — the same rule `splitWeighted` uses. Each contribution keeps its
own sign and absorbs only its own rounding: dumping the whole remainder on one part can exceed that
part and flip it negative, turning a family that paid into a family that was repaid. `convertParts`
also requires the parts to add up to the amount the total was converted from, and refuses them
otherwise. That requirement is load-bearing rather than defensive: because the conversion distributes
exactly the total's cents, any set of contributions would be made to add up, so an unchecked set
silently changes what each family is owed instead of being rejected. Callers therefore check the typed
contributions against the typed amount first, before any conversion happens.

The currency of a saved expense is editable. An amount typed in the wrong currency is a reporting
mistake, not a different expense, so re-stating it converts the expense once and moves the ledger
total, rather than requiring the expense to be voided and added again. The previous reading stays in
the revision history, and the same server rule still holds afterwards: the stored total is always what
the recorded foreign amount converts to at the recorded rate. Switching an expense back to the trip
currency removes all three entry fields, so the one-spelling rule survives the round trip. Only an
expense whose amount is editable at all can change currency; one built from a scanned receipt or
several items keeps its split, and is corrected by voiding it and adding it again. The server refuses
a foreign reading on such an expense rather than leaving the rule to the screens: once stored, no
screen could correct or clear it, so every member would see a claim about what was paid that nobody
can edit or undo. A stay's booking
cost is edited in Spend once it has been re-stated, because rebuilding the
expense from the plan's own form would drop the foreign reading. A new cost can be entered there in any
currency with a rate ([015](015-more-currencies.md)).

The foreign reading is part of what an expense claims, so it is covered by the same protections as the
amount: the revision history shows the currency, foreign amount and rate of every version, the offline
conflict review lists them among the changed fields, and void and restore may not rewrite them. Two
readings can convert to the same trip-currency total (7950 USD at 0.92 and 7314 USD at 1 both make
7314), so without that last rule void and restore would be a way to re-state an amount while skipping
the check that re-statement goes through.

That protection is a check of its own, `sameExpenseEntry`, and deliberately not part of
`sameExpenseSplit`. `sameExpenseSplit` answers whether the split changed, and the server reads that
answer to decide whether to KEEP the allocations recorded at the time: folding the reading into it
makes a re-statement that lands on the same total look like a new split, which recomputes historical
shares against today's families — so a correction to the currency could move what someone already owed
if they had since changed family — and rejects a re-statement of an expense linked to a plan whose
participants have moved on. Whether the reading changed and whether the split changed are different
questions, and only the second may reopen a historical allocation.

## No trip rate means no new foreign reading (v0.18.0)

`foreignRate` is also the switch. While a trip has none, the server takes no new or changed foreign
reading on any path: expense form, a stay's booking cost, receipt confirmation, both MCP write tools
and offline replay. Every write path ends in the same check in the store. The rate an expense carries
does not open the gate, because it is the caller's claim and not the organizer's decision.

A reading already recorded stays valid. The expense can still be edited, voided, restored or put into
the trip currency. Its foreign amount and rate cannot change until a rate is set, even to a pair that
converts to the same total. A posted foreign receipt can be voided too, but it cannot be confirmed
again in its own currency before then, so the screen asks for the rate first.

The screens stop offering the other currency. One already chosen or printed stays visible and blocks
saving, because falling back to the trip currency would relabel dollars as euros.

An expense queued offline before the rate was cleared is refused with a 400 when it is replayed. It
stays on the device under Sync & history with the reason. It is neither dropped nor converted again,
and goes through unchanged, at the rate it was entered with, when it is retried after a rate is set.
One the server had already saved is acknowledged as usual.

## Receipts are read in the currency printed on them (v0.17.1)

Scanning used to take its currency from the trip, and that one assumption produced four separate
faults on the first real dollar receipt scanned on a euro trip. The amounts were stored as euros.
The extraction prompt branched on the same value, and the euro branch said to omit tax summaries, so
a US restaurant's sales tax and its automatic gratuity — together a fifth of the bill — were dropped
on instruction. The date `12/20/26` was read day-first, became an impossible twentieth month and so
came back empty. And because the omitted tax and gratuity could never be recovered, the items could
never reach the printed total, so the self-check retry fired every time and told the model its items
did not add up — pressure to close a gap that was not a misread, which is the likeliest explanation
for a line printed as `0.00` coming back as `1.00`.

The currency is now read off the receipt itself. The model is asked to copy the printed symbol or
code, and `readReceiptCurrency` matches that against the two currencies this app knows, falling back
to the trip's own when the answer is missing, unrecognised or contradictory — the previous behaviour,
and the right guess for a receipt from the country the trip is in. One set of extraction rules now
covers every receipt: printed tax, service charges and gratuity are kept whenever they are added to
the total, which is correct for a German receipt too, where the VAT summary is already inside the
item prices and is therefore still omitted.

The review screen works entirely in the receipt's currency — items, total, running tallies and the
difference — and converts exactly once on confirm. The order matters and is the same lesson as the
multi-payer defect in v0.17.0: the items are checked against the printed total FIRST, because
conversion hands out exactly the converted total's cents and would make an unchecked set add up on
its own, silently changing what each family owes.

Receipt items can run both ways, since a coupon is negative while the goods are positive, so they
cannot use `convertParts`, which refuses a mixed set on purpose: contributions towards one expense
all run the same way, and a mixed set there is a mistake rather than a refund. `convertAmounts` is
the general primitive — largest remainder over signed exact products, where a cent is only ever
added to an amount whose own remainder points that way, so a charge can never be rounded into a
refund. `convertParts` keeps its own contract and its own checks, and delegates distribution to it.

An exact amount inside a custom split is refused on a foreign receipt rather than converted. Such an
amount is only part of its item, so it falls outside the single conversion that makes the items add
up; converting it separately would let the rounding land where nobody can see it. The screen says so
and points at percent or shares instead.

Finally, the rule on where a reading may be stored is widened to admit a scanned receipt of any
shape. The original rule existed so that no reading could be stored where no screen could correct
it. A receipt-backed expense has such a screen: voiding it releases the receipt back to review,
where it is read and posted again at the right rate. A hand-made expense with several items still
has none, so it still cannot carry one.
