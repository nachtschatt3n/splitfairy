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

Mutation coverage: every guard either reviewer identified across three rounds now breaks the suite
when removed, and sources restore byte-identical. Round 4 remains open. No tag is authorized by
this file.
