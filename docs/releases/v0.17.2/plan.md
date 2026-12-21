# v0.17.2 — get_trip survives a truncating client

H16: make `get_trip` legible to an MCP client that truncates long tool results.

One defect, reported from production use rather than found in review. An assistant asked for a trip
twice, both times received a result its client had cut short, saw no `expenses` key, and told the
family the trip had no expenses. It had four. A missing key reads as an answer, so the agent did not
report an error — it reported a falsehood about money.

Two causes, both ours, measured on that trip at version 53:

| | bytes | the `trip.expenses` array begins at |
|---|---|---|
| before — pretty-printed, every section | 37,528 | byte 18,834 — **50.2%** |
| after — compact, activity omitted | 18,353 (−51%) | byte 1,845 — 10.1% |
| after — `sections:["expenses","families","people"]` | 6,802 (−82%) | byte 766 — 11.3% |

Measured on trip version 53 with a fixed-length placeholder for the host, so the three rows are
comparable. The offset is of the **`"expenses": [` array inside `"trip"`**, found with a
whitespace-tolerant match: a literal `indexOf('"expenses":[')` finds nothing in pretty-printed output
(which writes `"expenses": [`) and returns −1, and an earlier draft of both this table and the
regression test reported a plausible small offset from exactly that mistake. The honest headline is
that the array moves from byte 18,834 to byte 1,845 — a tenth of the way in, in a payload less than
half the size — not that it moves to the front; `summary` (373 bytes), `role` and `url` are what
occupy the front.

1. **Key order.** A truncating client loses the end of a result, so key order decides what reaches the
   model. `expenses` sat behind events, shopping, gear, transport and stays — 7.5 KB after `events`.
   Money now comes first; the itinerary is what gets cut.
2. **Pretty-printing.** `JSON.stringify(value,null,2)` spent 59% on indentation no one reads, out of
   the budget that decides whether the caller reaches the end of the answer.

Added with them: a 373-byte `summary` leading every result (per-section counts, posted expense total,
`omitted`); an optional `sections` argument; the activity log omitted unless asked for; `id` accepted
as an alias for `trip_id`.

## What this release actually contains

Two parts, and the second arrived after this plan was written: Renovate's non-major batch (PR #91)
merged to `main` while the release was being prepared, so the shipped tree carries it. A release cut
from `main` cannot exclude what is already on `main` without reverting it, and the alternative —
holding the fix back — leaves an assistant stating something false about money. The scope is therefore
widened deliberately and reviewed as widened, rather than described as narrow.

**One file of runtime code** reaches the running image, plus `package.json` and a refreshed
`node_modules`:

```
git diff --stat v0.17.1..v0.17.2 -- apps/ packages/
 apps/server/src/mcp.ts | 58 ++++++++++++++++++---------
 1 file changed, 52 insertions(+), 6 deletions(-)
```

The rest is tests, release records, developer tooling and the assistant skill. The Dockerfile's runtime
stage copies `/app/dist`, `/app/node_modules` and **`/app/package.json`**, plus `/usr/local/bin/node`,
the compiled `/flock` and `/data`. `dist/server/scripts/` holds just `backup.js`, `create-token.js` and
`signin-code.js` — all unchanged — and `scripts/engineering/*` never ships.

`package.json` is in the image and PR #93 did change it, so "one file" needed qualifying: the change is
four `release:*` entries removed and `receipts:score` added under `"scripts"`, with `dependencies`,
`overrides` and `"type"` untouched. The distroless runtime has no `npm`, so nothing reads those
entries; it is a real file in the image with no reachable effect.

| PR | Lands in the image? |
|---|---|
| #90 record what v0.17.1 did to the receipt that caused it | no — docs |
| #93 retire unmeasured estimates, score receipt reading | `package.json` `"scripts"` only; no runtime effect |
| #94 local suite matches CI, Playwright worker cap | no — tests and tooling |
| #95 v0.17.3 iPhone Duo plan | no — docs |
| #96 get_trip truncation, skill update | **yes** — `apps/server/src/mcp.ts` |
| #91 non-major dependency batch | **yes** — 75 packages changed version, **16 of them production** |

The dependency half is the larger surface by far. The production packages that move are `fastify`,
`@fastify/cookie`, `@fastify/rate-limit`, `@fastify/send`, `@fastify/static`,
`@modelcontextprotocol/sdk`, `react`, `react-dom`, `dexie`, `nodemailer`, `lucide-react`,
`@fontsource/dm-sans`, `@fontsource/outfit`, `@isaacs/nonrecursive-glob-match`, `fastify/semver` and
`@types/react`, all patch or minor. Three of them matter more than their version numbers suggest:
`@fastify/cookie` and `@fastify/rate-limit` sit on the session and abuse-control paths, and
`@modelcontextprotocol/sdk` is the library the change in this release runs on. They are reviewed as a
supply-chain change, not waved through as "a lockfile bump".

No schema, no API routes, no authorization, no money path, no migration. The ledger, the split editor
and every currency calculation are untouched. The one behaviour change visible to an existing caller
is that `trip.activity` is absent from `get_trip` unless requested.

**No new tool name.** `sections` is a parameter on the existing `get_trip` rather than a
`list_expenses` tool, because the consuming agent's allowlist names each tool individually: a new name
needs a manifest change and a restart before it reaches the agent that needs it, while an optional
argument works as soon as the image runs.

Gates and evidence in [acceptance](acceptance.md). Shipping before
[v0.17.3](../v0.17.3/plan.md) (iPhone Duo), which was renumbered from v0.17.2 to let this go first.
