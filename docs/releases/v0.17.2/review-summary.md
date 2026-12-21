# Code review

Independent reviewer: Antigravity CLI 1.6.1, `gemini-4-neon-high`, in an isolated clone with no
network, no cluster access and no push.

## Round 1 — `f7ab93c` (code `b65b07e`) — changes-required, 3 blocking

**1. The ordering regression test could not fail.** The assertion searched the whole response body, so
`body.indexOf('"expenses"')` matched `summary.expenses` and `body.indexOf('"events"')` matched
`summary.counts.events` — the comparison happened entirely inside `summary` and never examined `trip`.
The reviewer proved it by mutation: moving `expenses` to the very end of `SECTIONS`, reverting the
core fix of this release, still passed all six new tests.

This is the finding that mattered. The coordinator's own negative control — running the new tests
against v0.17.1 — failed for the wrong reason: v0.17.1 has no `summary` at all, so the tests failed on
its absence rather than on ordering. **Two things changed at once and the control could not tell them
apart.** Fixed by searching inside `"trip":` for `"expenses": [`, and by re-verifying with eight
single-change mutations instead of a cross-release comparison.

**2. `summary.expenses.voided` counted drafts as voided.** `voided: expenses.length - posted.length`
treats every non-posted expense as void, but `expenseSchema` has three statuses and the store accepts
creating a draft. A trip with one draft and no void expenses reported one voided — a false statement
about money in the one field an agent is told to trust when the payload is cut. Fixed by counting each
status explicitly, never by subtraction, and the test now carries one posted, one void, one draft and
one foreign expense, because with only posted expenses the mutation `posted = expenses` passed.

**3. False and incomplete claims in the release record.** A pointer to a section
("After the record was written") that did not exist, leaving the documentation gate unrecorded; and a
headline metric of `"expenses" at 0.6%` produced by the same `indexOf` error as finding 1. Both fixed;
the offsets were re-measured with a whitespace-tolerant match, because pretty-printed JSON writes
`"expenses": [` with a space and a literal search returns −1.

Nits accepted and fixed in the same pass: `role` and `url` had moved behind `trip`, which would have
quietly removed their truncation survival while fixing it for expenses; `sectionsIncluded` compared by
length rather than membership and echoed duplicates; `sections` was uncapped; `package.json` kept a
`metrics:collect` script pointing at a file PR #93 deleted; `summary.expenses.total` is integer cents
and now says so.

Scope claim verified by the reviewer independently: `apps/server/src/mcp.ts` is the only runtime code
change, all 24 `Trip` fields survive `tripView`, nothing in the repo depends on `get_trip` returning
`activity`, Zod rejects `sections` values outside the list before the handler runs, and compact
serialisation is safe for all ten tools.

## Round 2 — pending

Bound to the commit carrying the fixes above.
