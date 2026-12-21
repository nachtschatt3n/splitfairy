# 012. Retire the estimate and actual spend fields

**Status** Accepted. Supersedes the spend-measurement requirement of
[010](010-measurement.md); the rest of 010 — recording completed checks and blockers at handoff —
still stands.

## What happened

Decision 010 required an estimate of time and tokens before implementation and the actuals at
handoff. The estimate half was followed every release. The actuals half was never once delivered.

| Release | Estimated | Actual |
|---|---|---|
| v0.16.9 | 16 h, 3 days, 700,000 tokens | `null` |
| v0.17.0 | 24 h, 4 days, 1,200,000 tokens | `null` |
| v0.17.1 | 4 h, 1 day, 400,000 tokens | `null` |

Each release recorded a `measurementGap` explaining why, each retrospective noted it, and v0.17.0
assigned instrumenting it as the first follow-up. v0.17.1 shipped without it. The follow-up blocked
nothing, which is exactly why it kept slipping.

## The decision

Remove `estimates.json` and the `actualHours` / `actualTokens` / `actualCost` fields. Keep
`metrics.json` for what is genuinely known and verified about a release: its status, when it
shipped, the commit and the image digest.

## Why, rather than trying harder

An estimate that is never compared against anything is not a forecast, it is a decoration. Three
releases produced three estimates and zero comparisons, so no estimate has ever been checked, no
error has ever been learned from, and no decision has ever turned on one. Keeping the field makes
the process *look* measured while measuring nothing, and that is worse than having no field at all:
a reader of these records would reasonably assume the numbers mean something.

The honest alternative was to instrument spend properly. That was assigned and not done, and the
reason is structural rather than negligent — this session has no per-lane time or token meter, and
the independent review rounds run on other providers' meters entirely. A number that cannot be
measured from inside the process should not be a required field of it.

## What this does not remove

Measurements that were actually taken stay. v0.16.9's retrospective records a real bootstrap
window and real token counts from a provider that reported them; those are data and remain in its
`metrics.json`.

The release gate's own `spend` field is untouched. It is part of the protected evidence schema and
a separate control with its own verification; changing it is a security change, not a documentation
one, and it would need its own review.

## If spend is wanted again

It comes from a meter, not from a field filled in optimistically at planning time. The test for
reintroducing it: can the number be produced automatically at handoff, without anyone being asked
to remember? If not, it will be `null` again.
