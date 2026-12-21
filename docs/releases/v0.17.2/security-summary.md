# Security review

Independent reviewer: Antigravity CLI 1.6.1, `gemini-4-neon-high`, in an isolated clone with no
network, no cluster access and no push.

## Round 1 — `f7ab93c` (code `b65b07e`) — changes-required, 2 blocking

**No security vulnerability was found in the runtime change.** The reviewer checked and cleared, by
code inspection and live in-memory testing: authorization is preserved when the trip object is
destructured and rebuilt; `summary.counts.gear` reflects the already-filtered `visibleTrip()` the REST
layer returns, so a family-scoped section's size is not disclosed outside that family; omitting the
activity log hides nothing from anyone entitled to it, since the web UI and the permission tests read
it by other paths; `sections` is validated by Zod against a closed list before the handler runs, so
`__proto__`, `constructor` and non-array values never reach `Object.fromEntries`; the `id` alias and
the new error path do not bypass the access check or reveal whether a trip id exists; and no new path
exposes a token, an email address or a session value.

Both blocking findings were **false records, not vulnerabilities** — which is the point of auditing the
evidence chain rather than only the code:

**1. Broken reference in the acceptance record.** The documentation gate pointed at a section that did
not exist, leaving a required gate unrecorded in a file that claims every result was recorded as it
came back. Fixed with the measured output.

**2. Inaccurate container-image scope.** The record claimed the runtime stage copies "only `/app/dist`
and `node_modules`" and that exactly one file reaches the image. `Dockerfile:25` also copies
`/app/package.json`, and PR #93 changed it — `"scripts"` only, no dependency or `"type"` change, and
the distroless image has no `npm` to read it, so the effect is nil but the claim was false. PR #90 was
also missing from the list of what shipped. Both corrected.

A release record that misstates what is in the image is an audit-chain defect whether or not the file
matters, and this one was caught independently by both reviewers.

## Round 2 — pending

Bound to the commit carrying the fixes above.
