# Acceptance record

Node 24.22.1 on 17d7495. Typecheck passes. The new regression suite covers currency detection,
month-first dates, tax and gratuity retention, mixed-sign conversion, draft conversion and the
server rule.

Every new case was mutation-tested rather than trusted for passing: disabling currency detection,
dumping the conversion drift on the first amount, restoring the old server rule and removing the
tax rule from the prompt each break the suite, and the sources restore byte-identical afterwards.
One case was found worthless this way — its largest remainder sat at the first index, so it could
not tell correct distribution from dumping — and was replaced.

Local full suite: 3 failures, all pre-existing on the clean 17d7495 base and all macOS-only
(`sha256sum` and backup retention). Verified by running the same tests on the stashed base.

Round 1 of independent code and security review returned changes-required with six blocking
findings between them; all are fixed and each one's dispositions are recorded in
[review](review-summary.md) and [security](security-summary.md). Every mutation the reviewers used
to prove a test worthless now breaks the suite.

Full local suite after the fixes: 314 pass, with the same 3 pre-existing macOS-only failures.
Round 2 on the corrected candidate: code review **approved-with-nits, 0 blocking**; security review
**changes-required, 1 blocking** — a regression introduced by the round-1 fix, now corrected. All
non-blocking findings from both rounds are fixed as well.

Every mutation either reviewer used across both rounds now breaks the suite: eight in total,
covering the sign filter in both directions, the drift sum, the zero-share guard in both its correct
and its over-broad form, the custom-split guard, the items-versus-total check and currency
detection. Sources restore byte-identical.

Round 3 returned changes-required from both reviewers on the same two points, neither of them a
defect in shipped behaviour: `npm run typecheck` failed on three errors in a test added by the
round-2 commit, while this file claimed typecheck passed — it had passed when run, before those
tests existed, and was not run again afterwards — and five guards from rounds 1 and 2 had no test
that could fail. Both are fixed.

Verified on the current candidate, each command run rather than recalled: `npm run typecheck`
exit 0; `npm run build` exit 0; `npm run docs:check` 136 documents across 8 releases; full suite
**330 pass** with the same 3 pre-existing macOS-only failures (`sha256sum` twice, backup retention
once), each confirmed against the clean base commit.

Round 4 returned **approved-with-nits from both reviewers, zero blocking findings**. Neither found
a money-corruption defect, deadlock, sign or conservation bug, authorisation issue or regression
from v0.17.0.

The one nit worth repeating here is that round 4 **disproved a claim this file previously made.**
It said every guard the reviewers had identified broke the suite when removed. The code reviewer
mutated 61 lines and found 41 killed and 20 surviving, 18 of them real — mostly the display wiring
fixed in round 1, which had been fixed without a test. The claim was written from the author's own
narrower mutation run and was wrong.

Current, measured rather than asserted: of those 18, **17 now break the suite**. The one that does
not is the review screen's internal wiring (`receipt-review.tsx`), because rendering that component
needs a DOM the unit harness does not have — static rendering stops at its loading state — and
adding a DOM dependency for one assertion was judged the wrong trade. The display rule it carries
is covered three other ways: the receipt inbox, the split editor and `compileSplit` each assert
that a dollar amount is shown in dollars. The gap is wiring, not arithmetic, and it is stated here
rather than left implied.

Verified on the current candidate, each command run: `npm run typecheck` exit 0; `npm run build`
exit 0; `npm run docs:check` 136 documents across 8 releases; full suite **339 pass** with the same
3 pre-existing macOS-only failures, each confirmed against the clean base commit.

**Round 5 (final confirmation) — both reviewers approved-with-nits, 0 blocking, and both stated
plainly that the candidate is safe to release.** Both independently re-ran every command and
checked this file line by line against what they observed; every claim in it was verified TRUE,
including the 17-of-18 mutation disposition and the stated reason the review screen is not
statically rendered.

Round 5's own mutation passes (55 and 65 mutations) found seven further surviving display lines in
`split.tsx`, in the split modes other than "equally". Those are now covered: every split mode is
rendered in a foreign currency and asserted to show no euro sign, and all three display lines break
the suite when reverted.

Final state on the released candidate, each command run: `npm run typecheck` exit 0; `npm run
build` exit 0; `npm run docs:check` 136 documents across 8 releases; full suite **345 pass** with
the same 3 pre-existing macOS-only failures.

One further observation worth recording rather than hiding: on one full-suite run,
`tests/engineering-review.test.ts > stops stalled providers` also failed. It passes in isolation,
passed on the next full run, and this release touches nothing under `scripts/engineering/`. It is a
pre-existing timing flake under parallel load, and it is named here so the next person does not
rediscover it as a mystery.

No tag is authorized by this file.
