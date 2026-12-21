# Acceptance — v0.17.2

**What this record is bound to.** Not a commit SHA written by hand: the earlier version of this file
named `b65b07e`, which the review fixes then superseded, and quoted a restoration digest taken from a
scratch copy that a later edit had already invalidated. Both were caught by the independent reviewers,
and both are the same mistake — evidence pinned to something that moves.

It is bound instead to **git object hashes**, which anyone can verify with `git rev-parse`:

| Object | `git rev-parse HEAD:<path>` |
|---|---|
| `apps/server/src/mcp.ts` | `3291876d30377896b4f1fad4e0373e934662aab4` |
| `tests/mcp.test.ts` | `2bf4e82101b0f81a5c389f09a91878395438511a` |
| `package.json` | `a5ba184691fa363a43fb58e4472b36cc83c361b4` |
| `package-lock.json` | `e0257fab6bf4383e9365a2f06c9654d363d6e8f9` (identical to `main`) |

The commit and image digest that actually shipped are recorded in [metrics](metrics.json) after the
tag, which is the only point at which they are knowable.

Every result below was produced by running the command named on the tree carrying those objects. A gate
not yet run says so rather than being left to read as a pass.

## Measured

| Gate | Command | Result |
|---|---|---|
| Types | `npm run typecheck` | **exit 0** |
| Build | `npm run build` | **exit 0** |
| Unit and integration | `npx vitest run` | **354 passed, 1 skipped, 0 failed** (355 across 28 files) |
| Documentation | `npm run docs:check`, `npm run agents:check` | **exit 0**, 151 documents across 10 releases |
| Backup and restore | `npx vitest run tests/backup-consistency tests/restore tests/backup-schedule` | **13 passed** |

Exit codes were read from the command, not from a pipeline — `$?` after `cmd | tail` is `tail`'s
status, and reading it that way reported a failed `npm ci` as a success earlier in this very release.

The single skip is `tests/release-gate.test.ts` → "checks the actual archive digest…", which needs GNU
coreutils `sha256sum`; this machine has the BSD one. It names itself in the output and, per
[local environment](../../engineering/local-environment.md), cannot skip in CI — `requireInCi` throws
there instead.

**CI has not yet run on this exact tree.** The `verify` pass cited in earlier drafts ran on PR #96,
before the review fixes changed `apps/server/src/mcp.ts`, `tests/mcp.test.ts` and `package.json`. The
release gate independently requires a successful `main` push run for the tagged commit, so CI
necessarily runs on the shipped tree before promotion; this record does not claim it already has.

## The defect, reproduced and measured

| what is measured | result |
|---|---|
| pretty-printed, every section — what v0.17.1 serves | **37,528 bytes**, the `trip.expenses` array at byte **18,834 (50.2%)** |
| the same content, compact | 23,669 bytes, array at byte 12,348 — **compactness alone −37%** |
| the activity log inside that | 5,688 bytes, **24%** of the compact payload, now omitted unless asked for |

Those three involve no re-implementation of anything: they serialise one real object two ways and
measure a slice of it. The ordering half cannot be measured that way without re-implementing
`tripView`, and a re-implementation is exactly what produced a wrong number in the first draft of this
table — it replicated the pre-fix section selection, reporting the filtered call's array at byte 766
when the shipped code puts it *later*, not earlier. So ordering is measured through the **real server**
on a fixture trip instead:

| real `get_trip`, fixture trip | bytes | `trip.expenses` array at |
|---|---|---|
| default | 7,341 | byte 896 — 12.2% |
| `sections:["expenses","families","people"]` | 2,375 (−68%) | byte 1,041 — 43.8% |
| every section including the activity log | 10,115 | byte 1,042 — 10.3% |

The filtered row is the counter-intuitive one and worth stating plainly: asking for fewer sections
makes the payload much smaller but puts `expenses` slightly **later** in it, because `summary` grows by
`sectionsIncluded` and a longer `omitted` list. Smaller still wins for a truncating client; "earlier"
is not what the filter buys.

### Measured against the real client, not a assumed limit

The consuming session measured its own client on the stored transcripts: it truncates at about **19,785
escaped characters**, counting the MCP text as it sits inside a JSON string, where every `"` becomes
`\"`. Compact JSON is quote-dense, so escaping inflates it more than pretty-printing does. Measured on
the same trip, in a **separate run** from the byte table above — which is why the v0.17.1 payload appears
there as 37,528 and here as 37,493. The two runs differ by 35 units and this record does not establish
why; the likeliest cause is the placeholder host, which changed length between runs and already produced
one wrong figure in an earlier draft. Nothing in the conclusion rests on it: the cut is decided by the
escaped counts, which come from this run alone.

| | raw | escaped | against the 19,785 limit | `trip.expenses` arrives at |
|---|---|---|---|---|
| v0.17.1, pretty, everything | 37,493 | 41,540 | over by 21,755 | escaped 20,798 — **cut before expenses** |
| v0.17.2 default | 18,353 | **20,471** | **still over, by 686** | escaped 2,099 — **survives** |
| v0.17.2 `sections:["expenses","families","people"]` | 6,802 | 7,632 | under by 12,153 | escaped 892 — survives |

**State this precisely, because it is not what the headline suggests: the default v0.17.2 payload is still
truncated.** It exceeds the client's limit by 686 escaped characters. What changed is where the cut lands
— the money now arrives at escaped character 2,099 instead of 20,798, so it survives a cut that previously
removed it. The itinerary tail is what gets lost, which is the trade the ordering was chosen for.

The v0.17.1 row is the defect measured against the real client rather than inferred: expenses arrived
1,013 escaped characters past the point where that client stops reading.

Only the `sections` filter makes the payload genuinely fit. That is why the tool description tells a
caller to use it, and why `summary.counts` exists for the case where it is not used.



## Mutation evidence

Verified by mutating the committed source one change at a time — **not** by comparing against the
previous release, which compares everything in that release at once:

| mutation of `apps/server/src/mcp.ts` | suite |
|---|---|
| `expenses` moved to the end of `SECTIONS` | 1 failed |
| status filter removed (`posted = expenses`) | 1 failed |
| `voided` hardcoded to 0 | 1 failed |
| `draft` hardcoded to 0 | 1 failed |
| `role`/`url` moved back after `trip` | 1 failed |
| `role` removed from the response entirely | 2 failed |
| pretty-printing restored | 2 failed |
| `sections` argument ignored | 3 failed |
| activity included by default | 1 failed |
| `sections` dedupe + membership reverted | 1 failed |
| `.max(SECTIONS.length)` cap removed | 1 failed |

Eleven mutations, each applied alone, **run against `8357d84d…` (source) and the bound `2bf4e821…`
(tests)**, with the source restored byte-identical after each and the blob re-checked. `8357d84d…` is
the **predecessor** of the source blob this record now binds (`3291876d…`): the later commit changed one
line, inside the `ENTITY_GUIDE` template literal, and no mutation targets that string. The two blobs are
byte-identical everywhere else, which is checkable against the blobs themselves rather than against
commits a squash merge will leave behind:
`git cat-file -p 8357d84ddf340a93db6b710dcbb05574723d5f0c | sed '19,29d' | shasum` and
`git cat-file -p 3291876d30377896b4f1fad4e0373e934662aab4 | sed '19,29d' | shasum` both give
`f511b4f207218e8b25b6d88f86d8d24800f1c992`. The mutation results therefore hold for the bound blob; they
were not re-run against it, and this record does not claim they were. An
earlier version of this table was run against `545bb9b2…`, a blob superseded by the round 2 fixes and
no longer reachable from this commit, and reported `sections` ignored as 2 failed when on the committed
tests it is 3. Both reviewers measured the 3 independently. The record now reports what the bound
objects actually do.

The first two of these **passed** against the originally submitted tests: showing that a test fails
against the previous release proves only that something changed, and there the something was the
addition of `summary`, not the ordering it was meant to protect.

### Rollback rehearsal against v0.17.1

Run, not asserted. Three parts:

1. **Persistence identity.** Every `.ts`/`.tsx` file under `apps/` and `packages/` compared between
   `v0.17.1` and the candidate by content hash: 44 compared, **one differs** (`apps/server/src/mcp.ts`).
   `store.ts` (`f8fd22d2ff6ce0bc`) and `model.ts` (`eb430d7b1dc4a280`) are byte-identical at both
   revisions. No schema, migration or write path changed, so a rollback cannot lose or misread anything
   the candidate wrote.
2. **Contract under rollback.** `v0.17.1`'s `apps/server/src/mcp.ts` was swapped into the candidate tree
   and `npx vitest run tests/mcp.test.ts` run against it: the six pre-existing MCP cases pass, the new
   expectations fail. The trip stays fully readable; the v0.17.2 conveniences are gone.
3. **Probed directly**, both versions, same harness:

   | argument / property | v0.17.1 after rollback | v0.17.2 |
   |---|---|---|
   | `sections:["expenses"]` | **ignored silently**, returns everything including the activity log | honoured |
   | `id` alias | rejected, MCP −32602 "expected string" | accepted |
   | `summary` key | absent | present |
   | serialisation | pretty-printed | compact |

**Verdict: data SAFE, contract DEGRADES QUIETLY.** `sections` stops being honoured *without an error*,
so the full untruncated payload returns and with it the original defect. Recovery is to redeploy
forward; there is no data step. **If this is ever rolled back, whoever runs the assistant must be told**
— the failure is silent on the argument that matters. The `id` alias failing loudly is the better half.

## Scope

Two parts, and the second was not in the original plan for this release.

**Runtime code.** `git diff --stat v0.17.1..HEAD -- apps/ packages/` is one file,
`apps/server/src/mcp.ts`; 44 TypeScript files under `apps/` and `packages/` were compared (45 including `style.css`) and one differs.
`store.ts` and `model.ts` are byte-identical to v0.17.1. No schema, API route, authorization rule,
money path or migration change.

**Dependencies.** Renovate's non-major batch (PR #91) merged to `main` while this release was being
prepared, so the shipped tree carries it. A release cut from `main` cannot exclude what is already on
`main` without reverting it.

**78 package instances changed version; 19 of them reach `node_modules` in the runtime image.** An
earlier count said 75 and 16. It was wrong because it compared only keys present in *both* lockfiles,
which made three production dependencies invisible: `glob` (15.0.3 → 15.0.8), `minimatch`
(11.0.13 → 11.0.18) and `path-scurry` (4.1.1 → 4.1.4) **hoisted** out of
`node_modules/@fastify/static/node_modules/` to the top level, so they appear as three removals plus
three additions rather than in-place updates. All three sit on `@fastify/static`'s file-delivery path,
and `glob` is the package the `overrides` block exists to pin.

The 19: `fastify`, `@fastify/cookie`, `@fastify/rate-limit`, `@fastify/send`, `@fastify/static`,
`@modelcontextprotocol/sdk`, `react`, `react-dom`, `dexie`, `nodemailer`, `lucide-react`,
`@fontsource/dm-sans`, `@fontsource/outfit`, `@isaacs/nonrecursive-glob-match`, `fastify/semver`,
`@types/react`, plus the three hoisted ones. All patch or minor. `csstype` also newly enters the
runtime tree at an unchanged version, because `lucide-react` added an optional peer dependency on
`@types/react` and `npm prune --omit=dev` keeps `devOptional` entries.

`package.json`'s **`overrides` block did change** — `glob` 15.0.3 → 15.0.8 under both `@fastify/static`
and `workbox-build`. An earlier draft of this record said `overrides` was untouched. It was not, and
the override exists for a security reason, which makes the claim worse than a typo.

**A known inconsistency is being shipped, deliberately.** The `workbox-build` half of that override did
not take: `package-lock.json` still pins `glob@15.0.3` and `minimatch@11.0.13` beneath
`workbox-build`, so `npm ls glob` exits non-zero with `invalid: glob@15.0.3`. Verified here, not taken
on trust. It is **not** fixed in this release, and the reason is measured rather than asserted:
regenerating the lockfile resolves the override correctly but also bumps **182 packages, 40 of them
reaching runtime**, including three majors (`set-cookie-parser` 2.7.2 → 4.1.1, `semver` 6.3.1 → 7.8.6,
`real-require` 0.2.0 → 1.0.0) and one **downgrade** (`fast-uri` 4.2.4 → 3.1.9). Trading a dev-only
lockfile inconsistency for forty runtime package changes in a patch release is the worse deal.
`workbox-build` is build-time only and pruned before the runtime stage, so nothing in the image is
affected. Queued as its own change.

**The image also contains `package.json`** (`Dockerfile:25`), alongside `/app/dist`,
`/app/node_modules`, `/usr/local/bin/node`, the compiled `/flock` and `/data`. `dist/server/scripts/`
holds `backup.js`, `create-token.js` and `signin-code.js`, all unchanged.

## Gates for the release itself

- Independent code review bound to the candidate — [review summary](review-summary.md)
- Independent security review bound to the candidate — [security summary](security-summary.md)
- Rollback rehearsal against v0.17.1 — **passed**, data safe, contract degrades quietly
- Backup and restore round trip — **passed**, 13 cases
- Release gate validated locally with tampered negative controls — recorded below when run
- Running image digest read back and matched to the attested digest — recorded after deployment
