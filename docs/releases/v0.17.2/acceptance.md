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
| Documentation | `npm run docs:check`, `npm run agents:check` | see "After the record was written" below |

The single skip is `tests/release-gate.test.ts` → "checks the actual archive digest…", which needs GNU
coreutils `sha256sum`; this machine has the BSD one. It names itself in the output and, per
[local environment](../../engineering/local-environment.md), cannot skip in CI — `requireInCi` throws
there instead. CI ran it: `verify` passed on PR #96.

## The defect, reproduced and measured

The regression cases exist because the defect was reproduced first, on the real trip at version 53:

| | bytes | `"expenses"` at |
|---|---|---|
| before | 37,523 | 50.2% |
| after, default | 18,338 | 0.6% |
| after, `sections:["expenses","families","people"]` | 6,787 | — |

Six new cases in `tests/mcp.test.ts`, **each verified to fail against the previous `apps/server/src/mcp.ts`
and pass against this one**. The ordering case fails there with `expected 8232 to be less than 691` —
the defect, in the units that caused it. The six pre-existing MCP cases pass unchanged against both.

## Scope

`git diff --stat v0.17.1..v0.17.2 -- apps/ packages/` is one file: `apps/server/src/mcp.ts`. The
runtime image stage copies only `/app/dist` and `node_modules`; `dist/server/scripts/` holds
`backup.js`, `create-token.js`, `signin-code.js`, all unchanged; `scripts/engineering/*` is not in the
image. No schema, API route, authorization rule, money path or migration changes.

## Gates for the release itself

Recorded in this file as they complete, with their evidence:

- Independent code review bound to the candidate — see [review summary](review-summary.md)
- Independent security review bound to the candidate — see [security summary](security-summary.md)
- Rollback rehearsal against v0.17.1
- Backup and restore round trip
- Release gate validated locally, including tampered negative controls
- Running image digest read back and matched to the attested digest
