# v0.17.2 retrospective

## What this release was

One file of runtime code: `get_trip` reordered so money precedes the itinerary, serialised compactly,
with a leading `summary`, an optional `sections` filter and the activity log on request. Plus, by
accident of timing, Renovate's non-major dependency batch.

## How the defect was found

Not by a gate. By a family assistant telling people a trip had no expenses when it had four, reported
by the session operating it. Reviews, acceptance and the release gate had all passed v0.17.1 with
`get_trip` already unreadable to a truncating client, because every gate asked "is the output correct?"
and none asked "does the output arrive?"

That is the durable lesson. A tool result that is technically correct and practically unusable passes
every test we own. The nearest thing to a gate for it is the regression case added here — the money
sections must precede the itinerary inside `trip` — which is narrow, and the honest position is that we
do not have a general one.

## What the reviews cost, and what they were worth

Three rounds, five reviewers, **fifteen blocking findings**. Not one was a defect in the runtime code.
Every single one was a defect in the **evidence**:

| Round | Verdict | Substance |
|---|---|---|
| 1 code | changes-required, 3 | A regression test that could not fail; `draft` counted as `void`; false claims in the record |
| 1 security | changes-required, 2 | No vulnerability. Two false records, including the image's contents |
| 2 code | changes-required, 4 | A byte offset impossible for the committed code; record bound to a superseded commit; a stale digest; stale diffstat |
| 2 security | changes-required, 3 | No vulnerability. Provenance bound to something that moves |
| supply chain | changes-required, 3 | A dependency count missing three production packages; a false claim about `overrides`; an override that silently did not apply |

**The single most valuable finding:** the ordering regression test could not fail. It searched the whole
response body, so `indexOf('"expenses"')` matched `summary.expenses` and `indexOf('"events"')` matched
`summary.counts.events` — the comparison happened entirely inside `summary` and never examined `trip`.
Moving `expenses` to the end of `SECTIONS`, reverting the entire point of the release, left all six
tests green.

I had run a negative control against v0.17.1 and watched the tests fail. **The control was confounded:**
v0.17.1 has no `summary` at all, so the tests failed on its absence, not on ordering. Two things
changed at once and a cross-release comparison cannot separate them. Verification is now eight
single-change mutations of the committed source.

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

## What was decided rather than discovered

The lockfile ships with a known inconsistency: `package.json` pins `glob@15.0.8` under `workbox-build`
and `package-lock.json` still has `15.0.3`, so `npm ls glob` exits non-zero. Fixing it by regenerating
resolves the override and bumps 182 packages, 40 of them runtime, including three majors and one
downgrade. `workbox-build` is build-time only and pruned before the runtime stage. Carrying a dev-only
inconsistency beat pulling forty runtime changes into a patch release, and the decision is recorded with
the measurement that justifies it rather than as a judgement call.

## Verify from v0.17.1, assign in improvements

v0.17.1's follow-ups: the estimate retirement and the receipt scoring harness both landed; the deskew
work is queued as D12; the review-screen test gap as H17. The foreign-entry gate (B21) is still open and
was deliberately not bundled here, because a money-path guard needs its own adversarial pass — the rule
this project wrote down after a guard fix introduced a worse defect twice running.

Follow-ups in [improvements](improvements.md). What shipped is in [metrics](metrics.json).
