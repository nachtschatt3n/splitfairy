# Security review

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
summaries account for the same review rounds, **in both directions**, since round 7 found a round
recorded in the retrospective and missing from both summaries.

Two of those five are **narrower than they look**. `checkFindingTotals` is dormant: no record in the tree
claims a `**N blocking findings**` total any more, so it returns before comparing anything on all 56
files, and the checker now says so in its output instead of reporting that totals add up. And the
omissions half of the scope check does not run once the release is on `main`, because the range then also
contains merges made after the release; the checker prints that it did not measure it. Round 9 proved
both the need for that and the wrongness of the first attempt at it.

It does **not** verify any measured number, any prose claim, any line number, or the substance of any
narrative. It cannot see a citation that resolves to the wrong line, and it silently ignores a hash it
cannot resolve locally rather than reporting it. Round 6 found three things it could not see — including
a second unreachable check inside the tool itself. `tests/record-check.test.ts` now tampers with one
input per check and asserts the specific message it should produce, because two of these checks shipped
unable to fail.

## Round 1 — pre-squash branch commit `f7ab93c`, code `b65b07e` — changes-required, 2 blocking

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

## Round 2 — pre-squash branch commit `9a3b5f7` — changes-required, 3 blocking

**No runtime security vulnerability**, again. All three findings were provenance: the record named
`b65b07e` as the candidate when the round 1 fixes had superseded it, and the results demonstrably could
not have come from that tree; the mutation restoration digest came from a scratch copy a later edit had
invalidated and matched no committed file; and the CI citation borrowed a `verify` pass from a commit
predating the fixes.

Fixed by binding the record to git object hashes anyone can check with `git rev-parse`, leaving the
shipped commit and digest to `metrics.json`, and stating plainly that CI had not yet run on the tree.

## Round 3 — `e5f9b464` — **runtime clean, 0 defects**; records changes-required, 4 blocking

**"Runtime security status: Clean — 0 runtime security defects."** Verified by live in-memory testing,
not inspection alone:

- **Authorization preserved.** The `id` alias introduces no trip-existence oracle: nonexistent ids,
  unauthorized ids, path traversal (`../me/tokens`) and query/fragment suffixes all encode cleanly
  through `encodeURIComponent` and return `Access denied`. `{trip_id:"", id:<valid>}` fails closed on the
  missing-id prompt rather than bypassing the check.
- **No family-scoped disclosure through `summary.counts`.** Proved with a two-family trip: Alice in one
  family with one shared and two private gear items sees `counts.gear === 3`; Bob in the other, with one
  shared and one private, sees `2` — on the default call and when `gear` is omitted entirely. `get_trip`
  reads the already-filtered `visibleTrip()`, so the counts inherit the filter. The activity log was
  checked too: Bob's contains none of Alice's private item text.
- **Injection and prototype pollution closed at the schema.** `__proto__`, `constructor`, `toString`, a
  non-array, and a 15-element array are all rejected with MCP −32602 before `tripView` runs.
- **No secret exposure.** Neither caller nor organizer tokens appear anywhere in the serialised output.

The four blocking findings were the same record defects the code reviewer found independently, which is
the useful signal: two reviewers converging on the same false claims, none of them in the code.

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
