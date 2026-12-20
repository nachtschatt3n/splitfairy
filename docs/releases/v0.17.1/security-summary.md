# Security evidence

## Round 1 — f1106ef — Antigravity gemini-4-neon-high — changes-required, 2 blocking

Run in an isolated clone with no network, no dependency installation and no cluster or GitHub
access. Raw report kept outside Git.

| # | Finding | Disposition |
|---|---|---|
| 1 | A zero-total receipt-backed expense deadlocked permanently. Every split amount `0` means `allocateExpense` returns no allocations, and a posted expense with no allocations can afterwards be neither voided, nor edited, nor deleted, by any role including organizer — the expense and its receipt are frozen on the trip for good | Fixed. The server refuses to post an expense whose every share is zero, and the review screen refuses a receipt that comes to nothing |
| 2 | The stated correction path did not work. Voiding released the receipt back to review with the same misread currency, which no endpoint or control could change, and the server accepted a foreign reading against a receipt whose own currency was the trip's | Fixed by the currency selector; the reading can now be corrected or cleared on re-review |

Finding 1 was reachable by accident, not only by attack: a comped meal, a single free line, or two
opposing amounts that both round to zero. It was found by testing the correction path end to end
rather than accepting the argument for it, which is exactly what the brief asked for.

The reviewer confirmed that no answer from the vision model can introduce an unsupported currency,
that the server still performs every check it did before, and that authorisation on the receipt and
void paths is unchanged. Non-blocking finding 1 — an invalid `entryRate` reaching `convertCents`
through Zod's object-level check and surfacing as a 500 rather than a 400 — is pre-existing from
v0.17.0 and is fixed here, since it sits in the code this release touches. It failed closed: no
invalid rate could ever be stored.

No real personal data, merchant, address or itinerary appears in the fixtures this release adds.
