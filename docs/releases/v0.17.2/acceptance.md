# Acceptance — v0.17.2

Candidate commit `b65b07e29bc9eb9632e1af4d85bbcfdd06d9664a`. Every result below was produced by
running the command named, on this candidate, and is recorded as it came back. A gate not yet run says
so rather than being left to read as a pass.

## Measured

| Gate | Command | Result |
|---|---|---|
| Types | `npm run typecheck` | **exit 0** |
| Build | `npm run build` | **exit 0**, 40 precache entries, 1,037.21 KiB |
| Unit and integration | `npx vitest run` | **345 passed, 1 skipped, 0 failed** (27 files) |
| Documentation | `npm run docs:check`, `npm run agents:check` | **exit 0**, 151 documents checked across 10 releases |

The single skip is `tests/release-gate.test.ts` → "checks the actual archive digest…", which needs GNU
coreutils `sha256sum`; this machine has the BSD one. It names itself in the output and, per
[local environment](../../engineering/local-environment.md), cannot skip in CI — `requireInCi` throws
there instead. CI ran it: `verify` passed on PR #96.

## The defect, reproduced and measured

The regression cases exist because the defect was reproduced first, on the real trip at version 53:

| | bytes | the `trip.expenses` array begins at |
|---|---|---|
| before | 37,528 | byte 18,834 — 50.2% |
| after, default | 18,353 (−51%) | byte 1,845 — 10.1% |
| after, `sections:["expenses","families","people"]` | 6,802 (−82%) | byte 766 — 11.3% |

Six new cases in `tests/mcp.test.ts`. **Verified by mutation, not by comparison with the previous
release**: eight mutations of `apps/server/src/mcp.ts` were applied one at a time and each broke the
suite.

| mutation | suite |
|---|---|
| `expenses` moved to the end of `SECTIONS` | 1 failed |
| status filter removed (`posted = expenses`) | 1 failed |
| `voided` hardcoded to 0 | 1 failed |
| `draft` hardcoded to 0 | 1 failed |
| `role`/`url` moved back after `trip` | 1 failed |
| pretty-printing restored | 2 failed |
| `sections` argument ignored | 2 failed |
| activity included by default | 1 failed |

Source restored byte-identical after each (`1d90aa78cfc337cf`). The first two of those mutations
**passed** against the originally submitted tests, which is why this table exists: showing that a test
fails against the previous release proves only that something changed, and here that something was the
addition of `summary`, not the ordering. The six pre-existing MCP cases pass unchanged throughout.

## Scope

`git diff --stat v0.17.1..v0.17.2 -- apps/ packages/` is one file: `apps/server/src/mcp.ts`; 44 source
files under `apps/` and `packages/` were compared and one differs. The runtime image stage copies
`/app/dist`, `/app/node_modules` and `/app/package.json`, plus `/usr/local/bin/node`, the compiled
`/flock` and `/data`. `dist/server/scripts/` holds `backup.js`, `create-token.js`, `signin-code.js`,
all unchanged; `scripts/engineering/*` is not in the image. `package.json` IS in the image and PR #93
changed its `"scripts"` block — no dependency, `overrides` or `"type"` change, and the distroless
runtime has no `npm` to read it. No schema, API route, authorization rule, money path or migration
changes.

## Gates for the release itself

Recorded in this file as they complete, with their evidence:

- Independent code review bound to the candidate — see [review summary](review-summary.md)
- Independent security review bound to the candidate — see [security summary](security-summary.md)
- Rollback rehearsal against v0.17.1
- Backup and restore round trip
- Release gate validated locally, including tampered negative controls
- Running image digest read back and matched to the attested digest
