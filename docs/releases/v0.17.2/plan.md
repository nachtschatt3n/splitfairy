# v0.17.2 — get_trip survives a truncating client

H16: make `get_trip` legible to an MCP client that truncates long tool results.

One defect, reported from production use rather than found in review. An assistant asked for a trip
twice, both times received a result its client had cut short, saw no `expenses` key, and told the
family the trip had no expenses. It had four. A missing key reads as an answer, so the agent did not
report an error — it reported a falsehood about money.

Two causes, both ours, measured on that trip at version 53:

| | bytes | `"expenses"` at |
|---|---|---|
| before — pretty-printed, every section | 37,523 | 50.2% |
| after — compact, activity omitted | 18,338 | 0.6% |
| after — `sections:["expenses","families","people"]` | 6,787 | — |

1. **Key order.** A truncating client loses the end of a result, so key order decides what reaches the
   model. `expenses` sat behind events, shopping, gear, transport and stays — 7.5 KB after `events`.
   Money now comes first; the itinerary is what gets cut.
2. **Pretty-printing.** `JSON.stringify(value,null,2)` spent 59% on indentation no one reads, out of
   the budget that decides whether the caller reaches the end of the answer.

Added with them: a 363-byte `summary` leading every result (per-section counts, posted expense total,
`omitted`); an optional `sections` argument; the activity log omitted unless asked for; `id` accepted
as an alias for `trip_id`.

## What this release actually contains

Everything merged since v0.17.1, which is more than the defect above — but **exactly one file of it
reaches the running image**:

```
git diff --stat v0.17.1..v0.17.2 -- apps/ packages/
 apps/server/src/mcp.ts | 58 ++++++++++++++++++---------
 1 file changed, 52 insertions(+), 6 deletions(-)
```

The rest is tests, release records, developer tooling and the assistant skill, none of which is in the
image. The Dockerfile's runtime stage copies only `/app/dist` and `node_modules`, and
`dist/server/scripts/` holds just `backup.js`, `create-token.js` and `signin-code.js` — all unchanged.
`scripts/engineering/*` never ships, so retiring the estimate tooling (PR #93) and the local-vs-CI test
work (PR #94) change nothing a user or a pod can reach.

| PR | Lands in the image? |
|---|---|
| #93 retire unmeasured estimates, score receipt reading | no — `scripts/engineering/`, docs, fixtures |
| #94 local suite matches CI, Playwright worker cap | no — tests and tooling |
| #95 v0.17.3 iPhone Duo plan | no — docs |
| #96 get_trip truncation, skill update | **yes** — `apps/server/src/mcp.ts` only |

No schema, no API routes, no authorization, no money path, no migration. The ledger, the split editor
and every currency calculation are untouched. The one behaviour change visible to an existing caller
is that `trip.activity` is absent from `get_trip` unless requested.

**No new tool name.** `sections` is a parameter on the existing `get_trip` rather than a
`list_expenses` tool, because the consuming agent's allowlist names each tool individually: a new name
needs a manifest change and a restart before it reaches the agent that needs it, while an optional
argument works as soon as the image runs.

Gates and evidence in [acceptance](acceptance.md). Shipping before
[v0.17.3](../v0.17.3/plan.md) (iPhone Duo), which was renumbered from v0.17.2 to let this go first.
