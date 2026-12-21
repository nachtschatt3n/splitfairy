# v0.17.2 — get_trip survives a truncating client

H16: make `get_trip` legible to an MCP client that truncates long tool results.

One defect, reported from production use rather than found in review. An assistant asked for a trip over
MCP, received a result its client had cut short, saw no `expenses` key, and could not confirm the trip's
spending. It had four expenses. A missing key reads as an answer, so the agent did not report an error.

**A pre-deploy baseline corrected this story, and it is worth stating accurately.** Asked the same
question in natural language on v0.17.1, the assistant answered *correctly* — because it took the REST
fallback instead of MCP, where the payload is not escaped and its client's limit is higher. On 21
December at 11:41 it took MCP and failed. So the defect is **path-dependent**: the same question produces
a right answer or no answer depending on which interface the agent happens to choose. That is worse than a
reliable failure, not better, because nothing signals which happened.

Two causes, both ours, measured on that trip at version 53:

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

Production rows are trip version 53, with a fixed-length placeholder for the host. Offsets are of the
`"expenses": [` array **inside** `"trip"`, matched tolerant of whitespace — a literal
`indexOf('"expenses":[')` finds nothing in pretty-printed output and returns −1, which an earlier draft
turned into a plausible-looking small number. `summary` is 365–373 bytes depending on the trip, and it,
`role` and `url` are what occupy the front.

1. **Key order.** A truncating client loses the end of a result, so key order decides what reaches the
   model. `expenses` sat behind events, shopping, gear, transport and stays — 7.5 KB after `events`.
   Money now comes first; the itinerary is what gets cut.
2. **Pretty-printing.** `JSON.stringify(value,null,2)` added 59% on top of the compact size — 37% of what
   was actually sent — in indentation no one reads, out of the budget that decides whether the caller
   reaches the end of the answer.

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
 apps/server/src/mcp.ts | 71 +++++++++++++++++++++++++++++++++++++++++++++-----
 1 file changed, 65 insertions(+), 6 deletions(-)
```

The rest is tests, release records, developer tooling and the assistant skill. The Dockerfile's runtime
stage copies `/app/dist`, `/app/node_modules` and **`/app/package.json`**, plus `/usr/local/bin/node`,
the compiled `/flock` and `/data`. `dist/server/scripts/` holds just `backup.js`, `create-token.js` and
`signin-code.js` — all unchanged — and `scripts/engineering/*` never ships.

`package.json` is in the image and PR #93 did change it, so "one file" needed qualifying: the change is
**five** `"scripts"` entries removed and **two** added. Removed: the four `release:*` entries in PR #93,
and `metrics:collect` in the review fixes, which had pointed at a file PR #93 deleted. Added:
`receipts:score` in PR #93 and `record:check` in the round 4 fixes. `dependencies` and `"type"` are
untouched; `overrides` changed only by the glob bump below. Verify with
`git diff v0.17.1..HEAD -- package.json`. The distroless runtime has no `npm`, so nothing reads those
entries; it is a real file in the image with no reachable effect.

| PR | Lands in the image? |
|---|---|
| #90 record what v0.17.1 did to the receipt that caused it | no — docs |
| #93 retire unmeasured estimates, score receipt reading | `package.json` `"scripts"` only; no runtime effect |
| #94 local suite matches CI, Playwright worker cap | no — tests and tooling |
| #95 v0.17.3 iPhone Duo plan | no — docs |
| #96 get_trip truncation, skill update | **yes** — `apps/server/src/mcp.ts` |
| #91 non-major dependency batch | **yes** — 78 package instances changed version, **19 reaching runtime**, and `package.json`'s `overrides` |
| #98 stop naming a deployment in a public repository | no — `docs/` and `skills/` |
| #97 this release record, and the review fixes on its branch | **yes** — `apps/server/src/mcp.ts` and `package.json` |
| #101 the review fixes from rounds 8 to 10, and the release-record checker as a CI gate | **yes** — `apps/server/src/mcp.ts`, tool-description text only (`entryTotal` is integer cents); `package.json` `"scripts"`; otherwise records, tests and CI |

The dependency half is the larger surface by far, and the count above is a correction: an earlier
draft said 75 and 16, having compared only keys present in both lockfiles and so missed `glob`,
`minimatch` and `path-scurry`, which hoisted out of `@fastify/static`'s subtree and appear as removals
plus additions. The production packages that move are `fastify`,
`@fastify/cookie`, `@fastify/rate-limit`, `@fastify/send`, `@fastify/static`,
`@modelcontextprotocol/sdk`, `react`, `react-dom`, `dexie`, `nodemailer`, `lucide-react`,
`@fontsource/dm-sans`, `@fontsource/outfit`, `@isaacs/nonrecursive-glob-match`, `fastify/semver` and
`@types/react`, plus the three hoisted ones, all patch or minor. Three of them matter more than their version numbers suggest:
`@fastify/cookie` and `@fastify/rate-limit` sit on the session and abuse-control paths, and
`@modelcontextprotocol/sdk` is the library the change in this release runs on. They are reviewed as a
supply-chain change, not waved through as "a lockfile bump" — see [acceptance](acceptance.md), which
also records one inconsistency this release ships knowingly and why fixing it here would have been
worse than carrying it.

No schema, no API routes, no authorization, no money path, no migration. The ledger, the split editor
and every currency calculation are untouched. The one behaviour change visible to an existing caller
is that `trip.activity` is absent from `get_trip` unless requested.

**No new tool name.** `sections` is a parameter on the existing `get_trip` rather than a
`list_expenses` tool, because the consuming agent's allowlist names each tool individually: a new name
needs a manifest change and a restart before it reaches the agent that needs it, while an optional
argument works as soon as the image runs.

Gates and evidence in [acceptance](acceptance.md). Shipping before
[v0.17.3](../v0.17.3/plan.md) (iPhone Duo), which was renumbered from v0.17.2 to let this go first.
