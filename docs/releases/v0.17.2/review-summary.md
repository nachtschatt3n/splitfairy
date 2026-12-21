# Code review

Independent reviewer: Antigravity CLI 1.6.1, `gemini-4-neon-high`, in an isolated clone with no
network, no cluster access and no push.

Round labels below name the branch commit each round actually reviewed. Those commits were squashed
away when PRs #96 and #97 merged, so they are **pre-squash** and no longer resolvable from `main`; the
durable binding is the blob hashes in [acceptance](acceptance.md). `npm run record:check` enforces that
distinction so a later reader is never sent to check something unreachable.

## Round 1 — pre-squash branch commit `f7ab93c`, code `b65b07e` — changes-required, 3 blocking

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

## Round 2 — pre-squash branch commit `9a3b5f7` — changes-required, 4 blocking

The round 1 fixes were verified and then found to be **untested**. Reverting the `sections`
deduplication and the membership-based `isDefault`, or removing the `.max` cap, left every test
passing: a fix that nothing tests is a fix waiting to be undone. The round also found a `-1` bug in my
own guard — `expect(body.indexOf('"role"')).toBeLessThan(tripAt)` passes when `role` is **removed**,
because `indexOf` returns −1 — so the assertion that `role` survives truncation was satisfied by `role`
not existing.

The other three were record defects, and all the same mistake: evidence pinned to something that moves.
The filtered byte offset (`byte 766`) was **mathematically impossible** for the committed code, because
the measuring script replicated the *pre-fix* section selection; the record named a superseded candidate
commit; the diffstat and the `package.json` script count were stale.

Fixed, each verified by mutation: dedupe and membership reverted → 1 failed; `.max` removed → 1 failed;
`role` removed entirely → 2 failed. Lower bounds added to every position assertion.

## Round 3 — `e5f9b464` — **runtime code clean, 0 blocking**; records changes-required, 6 blocking

**"Runtime code & test verdict: Clean (0 blocking findings)."** Every code and test fix verified by
inspection, live server runs and fifteen single-change mutations on an isolated copy.

All six remaining findings were in `docs/releases/v0.17.2/`: a stale unit-test count (345 against the
measured 346, because a seventh truncation test had been added and the count not re-read); a mutation
table run against a superseded, now-unreachable blob with one wrong failure count; both review files
still marked "Round 2 — pending"; the retrospective's claim that no finding touched runtime code,
contradicted by its own table; PR #98 missing from the scope table; and a rollback rehearsal asserted as
passed with its evidence sitting outside the record. All corrected, with the numbers re-measured rather
than re-copied.
