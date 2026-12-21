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

## Supply-chain round — the dependency half — changes-required, 3 blocking

A separate review was commissioned once Renovate's non-major batch landed on `main` mid-release,
because neither earlier round had seen it. Verdict: **changes-required**, and all three findings were
about the record or the lockfile, not about malicious content.

**1. Three production dependencies were missing from the count.** The coordinator's 75 / 16 split
compared only lockfile keys present in *both* versions, so `glob`, `minimatch` and `path-scurry` were
invisible: they hoisted out of `node_modules/@fastify/static/node_modules/` to the top level and appear
as removals plus additions rather than in-place updates. Recomputed: **78 package instances changed, 19
reaching runtime.** `csstype` additionally enters the runtime tree unchanged, because `lucide-react`
added an optional peer dependency on `@types/react` and `npm prune --omit=dev` keeps `devOptional`.

**2. "`overrides` untouched" was false.** PR #91 changed `glob` 15.0.3 → 15.0.8 under both
`@fastify/static` and `workbox-build`. The override exists to pin a patched `glob`, which makes an
inaccurate claim about it worse than a formatting slip.

**3. The `workbox-build` half of that override did not take.** `package-lock.json` still pins
`glob@15.0.3` and `minimatch@11.0.13` beneath `workbox-build`; `npm ls glob` exits non-zero with
`invalid: glob@15.0.3`. Reproduced independently here.

Finding 3 is **shipped knowingly and not fixed**, on measured grounds: regenerating the lockfile does
resolve the override, and also bumps 182 packages — 40 of them reaching runtime — including three
majors (`set-cookie-parser` 2.7.2 → 4.1.1, `semver` 6.3.1 → 7.8.6, `real-require` 0.2.0 → 1.0.0) and a
downgrade (`fast-uri` 4.2.4 → 3.1.9). `workbox-build` is build-time only and pruned before the runtime
stage, so the image is unaffected. Carrying a dev-only inconsistency beats pulling forty runtime
package changes into a patch release.

Offline checks that came back clean: every lockfile entry retains an integrity hash, no package newly
gained an install or postinstall script, no resolved URL moved off the public npm registry, and the
installed `@modelcontextprotocol/sdk` still validates `inputSchema` before the tool handler runs, which
is what `get_trip` relies on.
