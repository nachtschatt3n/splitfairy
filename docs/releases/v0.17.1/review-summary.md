# Code review

## Round 1 — f1106ef — Antigravity gemini-4-neon-high — changes-required, 4 blocking

Run in an isolated clone with no network, no dependency installation and no cluster or GitHub
access. Raw report kept outside Git.

| # | Finding | Disposition |
|---|---|---|
| 1 | `readReceiptCurrency` matched any `$`, so `CA$`, `A$`, `NZ$`, `HK$`, `S$`, `MX$` and `R$` were all read as USD and converted at the US rate — about a third wrong for Canadian dollars, roughly twentyfold for Mexican pesos | Fixed. Matched against a closed list; anything else falls back to the trip currency |
| 2 | No control to correct a misread currency, in either direction. This broke the very argument used to widen the server rule: voiding reloaded the same wrong currency | Fixed. A currency selector on the review screen, and `withCurrency` drops the rate when it is switched back to the trip's own |
| 3 | Foreign amounts still shown as trip currency in the running tally, the receipt inbox, the "to check" rows and the split editor; `pendingTotal` added dollar cents to euro cents | Fixed. Each shows the receipt's own currency; the pending figure counts only trip-currency receipts and says how many it left out |
| 4 | Three load-bearing tests could not fail on the defects they claimed to guard | Fixed, and the reviewer's own mutations now break the suite |

Finding 4 is the one worth remembering. The author had already mutation-tested this suite; the
reviewer mutated *different* lines and found three guards with no real cover:

- the sign filter in `convertAmounts` — the existing sign tests all had zero drift, so the
  distribution loop never ran. `convertAmounts([2,-1,-1,-1,-1], 0.4, …)` turns a `+2` charge into a
  `-1` refund without it, and every test passed.
- the `personFixed` half of the custom-split guard — the test used a shape the split editor never
  produces (`fixed` with mode `exact`), so real user-entered amounts would have leaked unconverted.
- the items-versus-total check on foreign receipts — no test used a mismatch that conversion hides,
  such as `$10.00` of items against a `$10.01` total at rate `0.4`, where both convert to `400`.

Non-blocking findings 1, 3, 5, 6, 7 and 8 were also fixed: converted-total bounds are now reported
before submitting, `mergeReceipts` clears the stale currency, the extraction currency field accepts
a verbose answer instead of failing the whole scan, `parseRate` accepts `.92`, the misleading
comment is corrected, and the "By family" case is named in the custom-split message. Finding 4
(`Number` precision on direct API calls) is fixed by summing in BigInt and range-checking outputs.

## Round 2 — aad42a1 — Antigravity gemini-4-neon-high — approved-with-nits, 0 blocking

All five round-1 blocking findings confirmed genuinely fixed, verified by executing the domain,
store, receipt worker, draft helpers and rendered UI components rather than by reading them.

Non-blocking findings, all fixed:

- The **positive-drift half** of the sign filter in `convertAmounts` had no cover. Round 1 exposed
  only the negative direction, and the fix for it added only that case; a filter that let every row
  through for positive drift still passed everything, while turning a `-2` refund into a `+1`
  charge. The mirror case is now a test.
- `convertAmounts` still summed the truncated amounts in binary64, so conservation of money could
  break at the top of the safe range on a direct call. Now summed in BigInt — and the claim made in
  the round-1 entry of this file, that BigInt had already closed this, was wrong. It had not.
- The pre-submit bounds check looked at the converted total but not at individual converted lines.
- `expenseSchema.superRefine` still raised a 500 rather than a 400 for an out-of-range `entryTotal`.
- Wording when only foreign receipts are waiting.
