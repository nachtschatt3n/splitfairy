# Code review

Independent reviewer: Antigravity CLI 1.6.1, `gemini-4-neon-high`, in an isolated clone with no
network, no cluster access and no push.

Round labels below name the commit each round actually reviewed. **Rounds 1, 2 and 4 to 7 name branch
commits and are therefore pre-squash**: 1 and 2 were squashed away when PRs #96 and #97 merged, and 4 to
7 go the same way when this release's own PR squash-merges, after which none of them resolves from
`main`. **Two of the anchors are not branch commits at all** — round 3's `e5f9b464` and the second commit
round 1 names, `b65b07e`, are squash merges on `main`, of PR #97 and PR #96, and both stay resolvable,
which is why neither carries a pre-squash label. Round 8 claimed every anchor was a branch commit; round
9 corrected that to all-but-one; round 10 found the second. One sentence corrected twice, too broadly
each time, is the argument for binding evidence to the blob hashes in [acceptance](acceptance.md) rather
than to prose about commits. `npm run record:check` enforces part of that.

**What `record:check` does and does not guarantee**, stated here rather than in a commit message, because
an earlier claim that this paragraph existed was itself false — it had been written only into the commit
text. It checks five mechanical things: that a cited commit is an ancestor of HEAD or marked pre-squash;
that a `| path | hash |` binding matches `git rev-parse HEAD:path`; that a per-review table sums to the
total the prose claims; that a scope table, while the release is still in
flight, names exactly the PRs merged since the previous tag; and that the retrospective and the two
summaries account for the same review rounds — **in both directions**, since round 7 found a round
recorded in the retrospective and missing from both summaries, which the original one-directional check
could not see.

Two of those five are **narrower than they look**, and both are stated here because a check whose limits
are not written down reads as a stronger guarantee than it is:

- `checkFindingTotals` is **dormant, not satisfied**. No record in the tree claims a
  `**N blocking findings**` total any more — the one that did was removed rather than corrected a fourth
  time — so it returns before comparing anything on all 56 files, and only its own test can make it fire.
  The checker now prints `no record claims a findings total` instead of reporting that totals add up.
- The **omissions** half of the scope check does not run once the release is on `main`. The range then
  also holds merges made after the release, so demanding the table list them would be wrong; the checker
  prints that it did not measure it. Round 9 proved both halves of this: that without it every release
  turns `main` red between its merge and its tag, and that the first attempt — anchoring on HEAD's own
  subject — was wrong three ways, including reporting a correctly-listed PR as out of range.

It does **not** verify any measured number, any prose claim, any line number, or the substance of any
narrative. It cannot see a citation that resolves to the wrong line, and it silently ignores a hash it
cannot resolve locally rather than reporting it. Round 6 found three things it could not see — including
a second unreachable check inside the tool itself. `tests/record-check.test.ts` now tampers with one
input per check and asserts the specific message it should produce, because two of these checks shipped
unable to fail.

**What "mutation-verified" means here, exactly**, because the commit messages of this release say it
loosely: each of the five check *calls* was commented out in turn and at least one case failed, and the
named behaviours added during review — the main freeze, both of its ref arms, the skip announced on a
failing run, the freeze preceding the empty-range guard, and comparing every claimed total rather than
the first — were each disabled in turn and each failed its own case. It does **not** mean every branch
inside those five functions is covered; round 10 showed two error paths that can be deleted with the
suite green. The claim is about the calls and the named behaviours, and nothing wider.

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

## Round 4 — pre-squash branch commit `1bb2fee` — records only — changes-required, 4 blocking

Two auditors, working separately, found the same three defects; one found a fourth. Every one was a file
updated without its siblings: the retrospective still said "eight mutations" after the table had grown to
eleven; its round 2 code row listed round 2 *security's* findings; `improvements.md` cited
"(v0.18.0 lane D)" when v0.18.0 carries lanes A and C and lane D is v0.20.0; and `progress.md` still
described a pre-squash commit with the wrong test count.

## Round 5 — pre-squash branch commit `40c11f5` — records only — changes-required, 4 blocking

Four findings, the first two the same mistake made twice over:

1. **`npm run record:check` itself failed on this branch.** The `package.json` binding had been corrected
   on the *roadmap* branch, not here — a split-brain edit. The tool caught what the author's own eyes had
   signed off, which is the entire argument for having it.
2. `plan.md` and `progress.md` described the `package.json` diff as five removals and one addition. It is
   five removals and **two** additions: `record:check` was added by the round 4 fixes themselves.
3. **Round 4 was absent from this audit trail entirely** — the same omission as "Round 2 — pending", one
   round later. Fixed by the section above.
4. **Two checks inside `check-release-record.ts` were broken**, and the claims made for it here overstated
   what it did. `checkFindingTotals` matched nothing on the very table it was written for, because a cell
   reads "changes-required, 3" and the pattern expected a bare integer. A check that cannot fail is the
   defect this release was blocked on four times; writing one into the tool meant to prevent it is worth
   recording rather than quietly fixing. It now takes the last integer in the verdict cell and reports
   when it finds no rows at all.

## Round 6 — pre-squash branch commit `be1b79e` — records only — changes-required, 3 blocking

A **second** unreachable check in `check-release-record.ts`: `checkPullRequests` was gated on the release
being tagged while the release list excludes every tagged release, so it never ran, and it derived the
previous tag from a ref that does not exist for an untagged release. Proved by deleting a PR row from the
scope table and watching the check pass. Also: the guarantee-boundary statement claimed to be in this file
existed only in a commit message, and the retrospective still omitted rounds 4 and 5.

## Round 7 — pre-squash branch commit `ac36497` — records only — changes-required, 3 blocking

The deciding round, and it found a **third** check that could not fail — this time inside
`tests/record-check.test.ts`, the file written to prove every check can fail. The case for `checkCommits`
cited `v0.16.9`, which **is** an ancestor of HEAD, called a helper that returns an empty string on success,
and asserted `not.toContain`. Commenting out `checkCommits` entirely left all six tests green. It now
creates a genuine orphan with `git commit-tree` and asserts the message, with the ancestral half as its own
case using `run()`.

It also found the drift running backwards: rounds 4 and 5 were in the retrospective while **Round 6 was
missing from both summaries**, which still called Round 5 "the last round". `checkRoundsAgree` was
one-directional and could not see it; it is now bidirectional, with a tamper test for the new direction.
