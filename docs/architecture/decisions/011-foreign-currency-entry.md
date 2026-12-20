# 011. Foreign-currency entry on a single-currency ledger

**Status** Implemented.

Amend [002](002-integer-cents.md): an expense may be entered in the trip's other supported currency,
converted once when it is saved. The ledger itself stays single-currency, so mixed-currency ledgers
remain out of scope and no stored balance is ever reinterpreted.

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
cost is edited in Spend once it has been re-stated, because the plan's own form knows only the
trip-currency cost and rebuilding the expense from it would drop the foreign reading.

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

Receipt scanning stays in the trip currency for now; a foreign receipt is entered by hand.
