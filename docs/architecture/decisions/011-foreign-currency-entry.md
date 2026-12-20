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
than at roll-up keeps the existing cent-exactness invariants in `accounting.ts` untouched; several
contributions to one foreign expense convert through `convertParts`, which absorbs the rounding
remainder on the largest part so payers still add up to the total exactly.

Receipt scanning stays in the trip currency for now; a foreign receipt is entered by hand.
