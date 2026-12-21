# Acceptance — v0.17.2

**What this record is bound to.** Not a commit SHA written by hand: the earlier version of this file
named `b65b07e`, which the review fixes then superseded, and quoted a restoration digest taken from a
scratch copy that a later edit had already invalidated. Both were caught by the independent reviewers,
and both are the same mistake — evidence pinned to something that moves.

It is bound instead to **git object hashes**, which anyone can verify with `git rev-parse`:

| Object | `git rev-parse HEAD:<path>` |
|---|---|
| `apps/server/src/mcp.ts` | `545bb9b210445201d840bb18e979370fcb052716` |
| `tests/mcp.test.ts` | `40d49a49ab6022debe3cbd6a667c1fc920269a1d` |

The commit and image digest that actually shipped are recorded in [metrics](metrics.json) after the
tag, which is the only point at which they are knowable.

Every result below was produced by running the command named on the tree carrying those objects. A gate
not yet run says so rather than being left to read as a pass.

## Measured

| Gate | Command | Result |
|---|---|---|
| Types | `npm run typecheck` | **exit 0** |
| Build | `npm run build` | **exit 0** |
| Unit and integration | `npx vitest run` | **345 passed, 1 skipped, 0 failed** (27 files) |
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

| | bytes | the `trip.expenses` array begins at |
|---|---|---|
| before | 37,528 | byte 18,834 — 50.2% |
| after, default | 18,353 (−51%) | byte 1,845 — 10.1% |
| after, `sections:["expenses","families","people"]` | 6,802 (−82%) | byte 766 — 11.3% |

Offsets are of the `"expenses": [` array **inside** `"trip"`, matched tolerant of whitespace: a literal
`indexOf('"expenses":[')` finds nothing in pretty-printed output and returns −1, which an earlier draft
of both this table and the regression test turned into a plausible-looking small number.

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
| pretty-printing restored | 2 failed |
| `sections` argument ignored | 2 failed |
| activity included by default | 1 failed |

Run against blob `545bb9b2…`, restored after each, with the blob re-checked afterwards and the working
tree confirmed clean. The first two of these **passed** against the originally submitted tests: showing
that a test fails against the previous release proves only that something changed, and there the
something was the addition of `summary`, not the ordering it was meant to protect.

## Scope

Two parts, and the second was not in the original plan for this release.

**Runtime code.** `git diff --stat v0.17.1..HEAD -- apps/ packages/` is one file,
`apps/server/src/mcp.ts`; 44 source files under `apps/` and `packages/` were compared and one differs.
`store.ts` and `model.ts` are byte-identical to v0.17.1. No schema, API route, authorization rule,
money path or migration change.

**Dependencies.** Renovate's non-major batch (PR #91) merged to `main` while this release was being
prepared, so the shipped tree carries it. **75 packages changed version; 16 of them are production
dependencies that reach `node_modules` in the image** — `fastify`, `@fastify/cookie`,
`@fastify/rate-limit`, `@fastify/send`, `@fastify/static`, `@modelcontextprotocol/sdk`, `react`,
`react-dom`, `dexie`, `nodemailer`, `lucide-react`, `@fontsource/dm-sans`, `@fontsource/outfit`,
`@isaacs/nonrecursive-glob-match`, `fastify/semver` and `@types/react`. All are patch or minor. This is
a supply-chain change and is reviewed as one; see [security summary](security-summary.md).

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
