# v0.17.0 retrospective

Released 2026-12-20. Commit `17d749568efd944ec2e8c45fd6738d708189a131`, image
`sha256:713002a5891d4d59f46c4dc824a09274c2810d007557df49af9ba9592356f072`, promoted by digest
without a rebuild and confirmed live by comparing the running container's digest with the attested
one.

## What shipped

Foreign-currency expense entry and re-statement (B13a). A trip keeps one ledger currency: `total`,
`payers`, `lines` and `allocations` are always trip-currency cents, and `entryCurrency`,
`entryTotal` and `entryRate` record only what was typed. Conversion happens once, at entry or save.

That invariant is what made the rollback rehearsal pass: v0.16.9 reads the same database, computes
byte-identical balances and never needs to know the new fields exist.

## What the independent reviews bought

Three rounds of paired code and security review, each in an isolated clone, each told to treat the
previous round's report as a claim to test.

| Round | Code | Security |
|---|---|---|
| 1 | 5 blocking | 4 blocking |
| 2 | 1 blocking | 1 blocking |
| 3 | approved | approved |

Nine blocking defects, **three of which silently moved money between families**: contributions
converted before being validated against the typed total; `convertParts` flipping a payer's sign so
a family that paid appeared to have been repaid; and `convertCents` using binary64, which stored
€0.57 where €0.58 was due.

None of these three would have shown up as an error. They would have shown up as a wrong balance
weeks later, on a real trip, with no way to tell which expense was wrong. The reviews earned their
cost on the first round.

## What went wrong in how the work was done

Recorded because the pattern matters more than the individual slips.

1. **Exit codes were trusted three separate times when they meant nothing.** `gh run watch
   --exit-status` returned 0 for a run whose real conclusion was `cancelled`; a background task
   reported "exit code 0" that was a trailing `grep`'s status while 16 Playwright tests had failed;
   `${PIPESTATUS[0]}` printed empty after a `cd`. Twice this produced a false "green" report that
   had to be corrected. **Practice adopted:** redirect to a log, read the summary line, and for CI
   read `gh api .../runs/<id> --jq .conclusion` — never a watcher's exit status.
2. **A verification was written that could not fail.** A backup/restore check ended in `|| true`.
   When replaced with a real comparison it emerged the original run had proved nothing — there were
   zero revisions to compare. A check that cannot fail is not evidence. The same trap reappeared
   during this release's own gate testing: six negative controls all "passed" because the override
   environment variables were placed before the fixed ones, so `env` let the later values win. The
   gate was fine; the test was worthless until corrected.
3. **A fix introduced a worse defect than the one it closed.** Folding the entry fields into
   `sameExpenseSplit` closed a void/restore hole but broke historical-allocation preservation —
   the server reads that same answer to decide whether to keep historical allocations. Caught by
   the round-2 code review, not by the author. Separating the two questions
   (`sameExpenseSplit` for the split, `sameExpenseEntry` for the reading) was the real fix.
4. **A whole review's findings were missed.** The approved fix scope covered both reviews'
   blocking lists, but one security blocking finding was skipped entirely. Caught only by the
   round-2 re-review. Fix lists should be enumerated from the source documents, not from memory of
   them.

## Measurement

Estimated 24 hours, 4 working days, 1,200,000 tokens.

Actuals remain **unattributable**, and are recorded as such rather than invented. No per-lane time
or token metering exists in this session, parallel sessions were never attributed to milestones,
and the three review rounds ran as separate Antigravity agents off a different meter. Wall-clock
from the first B13a commit to the candidate merge was ~12.7 h, but that span contains a ~9 h gap
with no work on the lane, so it overstates effort and is not recorded as an actual.

**This is the second release in a row with no usable actuals.** The gap is now the longest-standing
open item in this release process, and no amount of care in a retrospective closes it — it needs
instrumentation, which is assigned in [improvements](improvements.md).

## Carried items from v0.16.9

Membership-migration rehearsal on a restored copy: **not done** — not reachable from this lane and
not part of this candidate. Carried forward.

"Verify US receipt amounts, email and export before travel": **this surfaced a real defect, after
the candidate was frozen.** Receipt scanning reads every receipt in the trip's currency, so a US
dollar receipt on a euro trip loses its sales tax and tip lines, stores dollars as euros, and
cannot parse a month-first date. It is pre-existing, not a regression, and is scheduled for v0.17.1
with its own independent reviews. The retrospective item that predicted it was written before the
trip and was right.

## Deployment evidence

Backup/restore 8/8. Rollback rehearsal against v0.16.9 10/10, with one documented and accepted
cost: editing a foreign expense while rolled back strips the dollar annotation, though the euro
ledger and every balance stay exact. Flux picked the tag up on its own scheduled scan — no manual
reconcile — and the pod became ready in under a minute with zero restarts.
