# v0.17.2 retrospective

## What this release was

One file of runtime code: `get_trip` reordered so money precedes the itinerary, serialised compactly,
with a leading `summary`, an optional `sections` filter and the activity log on request. Plus, by
accident of timing, Renovate's non-major dependency batch.

## How the defect was found

Not by a gate. By a family assistant that could not confirm a trip's spending, reported by the session
operating it. Reviews, acceptance and the release gate had all passed v0.17.1 with `get_trip` already
unreadable to a truncating client, because every gate asked "is the output correct?" and none asked
"does the output arrive?"

The defect is **path-dependent**, which is worse than a reliable failure. Asked the same question in
natural language, the assistant answered correctly — via the REST fallback, where the payload is not
escaped and its limit is higher. Over MCP it was cut mid-payload. Nothing signals which path a question
took. An earlier version of this section said the assistant "told people a trip had no expenses when it
had four"; the pre-deploy baseline refuted that, and `plan.md` was corrected in the same commit this
sentence was not.

That is the durable lesson. A tool result that is technically correct and practically unusable passes
every test we own. The nearest thing to a gate for it is the regression case added here — the money
sections must precede the itinerary inside `trip` — which is narrow, and the honest position is that we
do not have a general one.

## What the reviews cost, and what they were worth

Three rounds of paired code and security review, a supply-chain pass, and four records-only rounds after
the code was declared clean. **The count of reviews and findings is deliberately not stated here.** Three
separate rounds found arithmetic errors in that tally — a count of reviews, inside a document reviewing
those reviews — and fixing it a fourth time would be the same mistake in a new place. What the number was
meant to convey is in the table below and in the pattern after it. The scoreboard conveyed nothing and
kept breaking.

The split matters, and earlier drafts of this paragraph got it wrong three times — first by claiming none of
the findings touched runtime code, contradicted four lines below by its own table, and then by writing a
total that did not add up. Both are the same failure as everything else on this list: a number written
rather than counted.

- **One runtime code defect**: `voided: expenses.length - posted.length` reported a *draft* expense as
  voided, a false statement about money in the one field an agent is told to trust when the payload is
  cut. Two further runtime changes came out of review rather than from a defect report: `role`/`url` had
  been pushed behind `trip`, losing their truncation survival, and `sections` was neither deduplicated
  nor membership-checked.
- **Two test defects**: the ordering regression test could not fail, and a position assertion passed
  when the key it guarded was removed entirely (`indexOf` returns −1, and −1 is less than anything).
- **One lockfile defect**: the `workbox-build` half of the `glob` override does not apply, so `npm ls
  glob` exits non-zero.
- **Everything else — the large majority — was a defect in the evidence**, not in the product:

| Round | Verdict | Substance |
|---|---|---|
| 1 code | changes-required, 3 | A regression test that could not fail; `draft` counted as `void`; false claims in the record |
| 1 security | changes-required, 2 | No vulnerability. Two false records, including the image's contents |
| 2 code | changes-required, 4 | Three round 1 fixes with no test at all, and a `-1` guard that passed when the key it guarded was removed; a byte offset impossible for the committed code; a stale diffstat; an incomplete `package.json` scope claim |
| 2 security | changes-required, 3 | No vulnerability. A superseded candidate commit, a mutation digest taken from a scratch copy a later edit invalidated, and a CI pass borrowed from an earlier commit |
| supply chain | changes-required, 3 | A dependency count missing three production packages; a false claim about `overrides`; an override that silently did not apply |
| 3 code | **runtime clean, 0** / records 6 | Stale test count; mutation table run against a superseded blob; both review files still "pending"; a false claim about runtime defects; a missing PR; a rollback asserted without its evidence |
| 3 security | **runtime clean, 0** / records 4 | No vulnerability, proved live: no trip-existence oracle through the `id` alias, and a two-family test showing `summary.counts.gear` inherits the per-family filter. The same record defects, found independently |
| 4 records | changes-required, 4 | Two auditors separately, three findings shared: "eight mutations" after the table grew to eleven, a round 2 row listing round 2 *security's* findings, a lane citation wrong on both halves, and a `progress.md` still describing a pre-squash commit |
| 5 records | changes-required, 4 | `record:check` failing on this branch because the fix landed on another one; the commit that fixed the record making it wrong again; round 4 absent from the trail; and a check inside the checker that could not fail |
| 6 records | changes-required, 3 | A **second** unreachable check in the same file; a guarantee-boundary statement that existed only in a commit message; and this table, still missing rounds 4 and 5 |
| 7 records | changes-required, 3 | A **third** check that could not fail, this time inside the test file written to prove every check can fail; the same drift running backwards, with round 6 missing from both summaries; and this tally, wrong again |

**The single most valuable finding:** the ordering regression test could not fail. It searched the whole
response body, so `indexOf('"expenses"')` matched `summary.expenses` and `indexOf('"events"')` matched
`summary.counts.events` — the comparison happened entirely inside `summary` and never examined `trip`.
Moving `expenses` to the end of `SECTIONS`, reverting the entire point of the release, left all six
tests green.

I had run a negative control against v0.17.1 and watched the tests fail. **The control was confounded:**
v0.17.1 has no `summary` at all, so the tests failed on its absence, not on ordering. Two things
changed at once and a cross-release comparison cannot separate them. Verification is now eleven
single-change mutations of the committed source — eight after round 1, and three more once round 2
found that the `sections` dedupe, the membership check and the `.max` cap had no test at all.

## The pattern worth carrying forward

Three measurements in the drafts of this record were produced by **re-implementing production logic in
a throwaway script**, and all three were wrong:

- the byte offset — the script replicated the *pre-fix* section selection, reporting the filtered call's
  expense array at byte 766 when the shipped code puts it later, not earlier;
- the dependency count — the script compared only lockfile keys present in both versions, so three
  production packages that *hoisted* out of a subtree were invisible;
- the serialisation figure — quoted from a measurement taken with a different placeholder host.

Each looked plausible. None was checkable without redoing it. **Measure by calling the real code, or by
serialising the real object, and say in the record which of the two a number came from.** Where neither
is possible before deployment, defer the number and say so.

## The gate ran, then the file changed

`npm run record:check` was reported clean for the pre-squash branch commit `886417a` — not in that
commit's own message, which discusses the checker at length but never claims it passed, but to the
operator in the session that made it. It was not clean. That commit also changed `apps/server/src/mcp.ts`, and `acceptance.md` still bound the
file to its previous blob. The check had been run **before** the last edit and never re-run, so a
verification was quoted for a tree that no longer existed. CI caught it, which is the only reason it is
not in the shipped record.

The first version of this section, and the commit message of the fix, both said the stale claim was made
*in that commit's own message*. It was said in chat; the message names `tests/record-check.test.ts`,
`checkCommits` and `checkRoundsAgree`, so a first correction saying it "never mentions the checker" was
wrong in the other direction and is itself corrected here. That is already pushed and is not
being rewritten, so it is corrected here instead: a section about quoting a verification of the wrong
tree opened by misquoting where the claim was made.

Two things follow, both fixed here rather than noted:

- **The checker was not a CI step.** `npm run check` is typecheck, vitest and build; `record:check` ran
  only in a developer's shell, and reached CI purely as the baseline case of
  `tests/record-check.test.ts`. A gate that blocks as a side effect of someone else's fixture is not a
  gate. It is now its own step in `verify`.
- **The suite assumed a developer's machine, again.** `actions/checkout` fetches depth 1 with no tags,
  so the fixture's clone inherited neither: `git describe` could not find the previous tag and
  `commit-tree` had no identity to sign with — git on macOS falls back to the OS account name, a CI
  runner has none. Three of the four CI failures were that, not the product. `fetch-depth: 0` gives the
  ancestry and scope checks something real to measure, and the fixture now sets its own identity and
  says plainly what is missing instead of failing with `fatal: Needed a single revision`.

The record no longer numbers these. Six have been found in this release — `flock`, `sha256sum`,
`/bin/bash` 3.2, `/private/var`, the fixture's git identity and its tags — and a seventh came after this
section was first written: the fixture assumed `refs/remotes/origin/main` existed, which is true of a
developer's clone and false of a clone of CI's branchless checkout. An earlier version of this sentence
numbered them and got the arithmetic wrong, which is the only reason the numbering is gone.

The three fixture divergences share one cause worth naming, since the environment list keeps growing and
the lesson does not: **a test that drives git inherits the developer's git**, and every assumption it
makes about identity, refs or history is invisible until a machine that lacks them runs it. The
reproductions are in the commit messages, each done by removing the thing locally rather than by reading
CI's log and guessing. The lesson is not "check the environment" — it is that **a local green is
evidence about one machine**, and every gate quoted in a record has to name which machine produced it.

## What was decided rather than discovered

The lockfile ships with a known inconsistency: `package.json` pins `glob@15.0.8` under `workbox-build`
and `package-lock.json` still has `15.0.3`, so `npm ls glob` exits non-zero. Fixing it by regenerating
resolves the override and bumps 182 packages, 40 of them runtime, including three majors and one
downgrade. `workbox-build` is build-time only and pruned before the runtime stage. Carrying a dev-only
inconsistency beat pulling forty runtime changes into a patch release, and the decision is recorded with
the measurement that justifies it rather than as a judgement call.

## Verify from v0.17.1, assign in improvements

v0.17.1's follow-ups: the estimate retirement and the receipt scoring harness both landed. Still open
and carried in [improvements](improvements.md) — deskewing receipt images before the model sees them,
the receipt review screen's missing mutation-killing test, and the trip-settings "Turn off" control that
does not gate foreign entry outside MCP `add_expense`. The last was deliberately not bundled here,
because a money-path guard needs its own adversarial pass — the rule this project wrote down after a
guard fix introduced a worse defect twice running. (Lane IDs for these are being introduced in a
separate roadmap change and are deliberately not cited here: citing an identifier that exists only on an
unmerged branch is the same class of error as the rest of this list.)

Follow-ups in [improvements](improvements.md). What shipped is in [metrics](metrics.json).
