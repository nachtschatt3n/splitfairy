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

## Round 2 — aad42a1 — Antigravity gemini-4-neon-high — changes-required, 1 blocking

Both round-1 findings confirmed fixed. One blocking regression found, **introduced by the fix for
round-1 finding 1** and caught only because the reviewer tested the surrounding behaviour rather
than the reported defect.

The new zero-share guard refused every save that was not a draft, where it only ever needed to
refuse POSTING. A zero-share draft could still be created through the API, and could then no longer
be voided or deleted by any role — the identical trap moved somewhere new. It also rejected
metadata edits on zero-share expenses that v0.17.0 had voided legitimately, so it broke existing
data. Fixed by narrowing the guard to `status === 'posted'`, which still blocks every path into a
deadlocked posted expense while leaving draft, void and legacy records alone.

That is the second time in two releases that a fix for a money-safety finding introduced a worse
defect than the one it closed, and the second time an independent round caught it rather than the
author. It is recorded as a standing risk of this work, not as a one-off.

Non-blocking findings, all fixed: an out-of-range `entryTotal` still reaching `convertCents` and
surfacing as a 500; the review screen refusing legitimate zero-total receipts whose items offset
each other, where the server would accept them — the client rule now matches the server's exactly;
and per-line converted bounds not checked before submitting.

## Round 3 — fb9500e — Antigravity gemini-4-neon-high — changes-required, 2 blocking

Every money-safety, authorisation, vision-input and base-compatibility fix claimed across all three
rounds was executed and verified true. **No money-corruption defect, authorisation bypass or
regression from v0.17.0 was found in the runtime logic.**

Both blocking findings were release-gate failures rather than defects, and match the code review's:
a failing `npm run typecheck` against an `acceptance.md` that claimed it passed, and guards with no
test that could fail when deleted — including `restoreDraft`'s currency whitelist and the display
fixes from round 1. All are fixed and covered.

## Round 4 — b9ef173 — Antigravity gemini-4-neon-high — approved-with-nits, 0 blocking

No blocking security vulnerability, money-corruption bug, authorisation bypass, deadlock, privacy
leak or regression from v0.17.0. Every runtime security and money-safety fix claimed across rounds
1 to 3 was executed and verified true.

No real personal data, merchant, address or itinerary appears in anything this release adds.

## Round 5 — 510186e — Antigravity gemini-4-neon-high — approved-with-nits, 0 blocking

**Safe to release.** No security vulnerability, money-corruption bug, sign or conservation error,
deadlock, authorisation bypass, untrusted-input escape, privacy leak or regression from v0.17.0.

Non-blocking items noted and dispositioned: the client skips its pre-submit bounds check when a
foreign receipt totals zero with offsetting lines — the server fails closed on both shapes, with a
400 and no ledger row written; and the extraction format's `currency` field is not asserted in a
unit test, which cannot affect stored data.
