# Trip readiness

Each row is a candidate milestone. Stable tags promote an image through Flux by digest; stable
promotion is reserved for the accepted build. Every milestone includes independent code and security
reviews, remediation, a deployment read-back and a retrospective.

See [current state](current-state.md) for where delivery actually is, [dependencies](dependencies.md)
for integration order, and [backlog](backlog.md) for the work queue.

## Delivery

Shipped releases carry the commit and the image digest they ran as, read back from the registry after
deployment. Planned rows carry features only — estimated and actual spend were retired by
[decision 012](../architecture/decisions/012-retire-unmeasured-estimates.md) after three releases
produced three estimates and zero comparisons.

| Version | Lane | Features | State |
|---|---|---|---|
| v0.16.9 | H01–10 | Canonical instructions, milestone register, clean baseline, usage, review runner, security checks, retrospective, protected release evidence gate. | **released** `e386a9eb` · `sha256:4604e02d…` |
| v0.17.0 | A01–08, B01–05, B13 | Explicit membership, role migration and audit. Historical conservation of splits. One EUR **or** USD ledger per trip, with foreign-currency entry: `entryCurrency`/`entryTotal`/`entryRate` record what was typed, conversion happens once at save, and the ledger stays in trip currency. | **released** `17d74956` · `sha256:713002a5…` |
| v0.17.1 | B14 | Receipts are read in the currency printed on them, not the trip's. `readReceiptCurrency` matches a closed list so `CA$` is not `$`; `convertAmounts` distributes a converted total across signed amounts by largest remainder, so a coupon can never be rounded into a charge. | **released** `158622ce` · `sha256:fd8b57b4…` |
| v0.17.2 | K01 | `get_trip` survives a client that truncates: money sections before the itinerary, compact serialisation, a leading `summary` with per-section counts, an optional `sections` filter, the activity log on request. | **in progress** |
| v0.17.3 | J01–06 | iPhone Duo outer display: measure what Safari reports, a regression viewport, the **physically right-hand** rail, reserved camera region, hardware acceptance. | planned |
| v0.17.4 | C15, C16, M01, L01 | Four small frictions, each a handful of lines against machinery that already exists: reopen the last trip, check for a new version at mount, reach your own name and email without entering a trip, and make the e-mail format money the way the screen does. | planned |
| v0.18.0 | A09–12, C01–08, **B21** | Accept, decline or expire invitations in seven days. Isolate accounts, streams, private records, reminders and trusted device caches. **B21: make the trip-settings "Turn off" control actually gate foreign entry** — and note it shares a code path with B23, because the gate at `mcp.ts:169` sits inside one branch and the other never reaches it. | planned |
| v0.19.0 | B06–12, C09–14, **B22** | Edit contributions, preview, history and reconcile. Recover stale edits and queue uploads once. **B22: fetch the EUR/USD rate instead of typing it.** | planned |
| v0.20.0 | D01–06, **D12**, E01–07 | Correct camera scans. **D12: deskew receipt images before the model sees them.** Family detail, authorized CSV and printable statements. Validate unassisted mobile workflows. | planned |
| v0.21.0 | F01–07, **P01** | Complete backup, monitoring, restore and rollback. Demonstrate a 24h recovery point and restoration under one hour. **P01: the crash screen reports that it crashed.** | planned |
| v1.0.0 | G01–02 | Integrated acceptance and production observation for 24 hours. Freeze features. | planned |
| v1.1.0 | L02–L06 | Localization proper: externalise the strings, a language on the account, dates and numbers by locale rather than by a hand-rolled device setting, German first. | planned |
| v1.3.0 | N01–05, Q01–04, R01–04 | **Connect an expense to the Wise transaction that paid for it.** Three lanes so they can run at once: N the durable per-user link store, Q the reconciliation workbench, R the Wise connection and the credential question. Reconciliation, not sync — most rows in a Wise account are nobody's trip expense. Linking never moves money. | planned |
| v1.2.0 | B23, B24, M02–M03 | **B23 first, as a prerequisite: remove the two-currency hard-wire, including a latent bug that would mis-label real money.** Then B24, currencies beyond EUR and USD, with the per-trip rate becoming a per-currency map and a migration to match. M02–M03: a real account screen. | planned |

## Lanes

| Lane | Owns |
|---|---|
| A | Membership, roles, invitations, audit |
| B | Historical splits, currency, the ledger's arithmetic |
| C | Account isolation, offline streams, device caches, conflict recovery |
| D | Receipt capture and correction |
| E | Reports, statements, exports |
| F | Backup, restore, rollback, monitoring |
| G | Integrated acceptance |
| H | Instructions, measurement, release evidence, the test harness |
| J | Device-specific layout. New in v0.17.3; `J` rather than `I`, since `I01` and `101` are hard to tell apart in grep output |
| K | The assistant surface: MCP tools and the shared skill. New in v0.17.2 |
| L | Localization. New in v0.17.4 |
| M | The account surface — everything about *you* rather than about a trip. New in v0.17.4 |
| P | Client-side telemetry: what the browser can tell us that the server cannot. New in v0.21.0. `P` rather than `O`, which reads as zero |
| N | Bank links: the durable, contained record that an expense corresponds to an external transaction. New in v1.3.0 |
| Q | Reconciliation: the act of sitting with a trip and a statement and deciding what matches. New in v1.3.0 |
| R | Third-party financial connections and the credentials they need. New in v1.3.0 |

## Capabilities delivered outside a feature lane

Work that changed how the project is built rather than what it does. None of it is in the image.

| | Release | What |
|---|---|---|
| Receipt reading is measured | v0.17.2 | `npm run receipts:score` renders synthetic fixtures, runs the real pipeline and scores currency, date, total and items against known-correct readings, in a clean tier and a degraded photo tier. It found that the prompt is not the bottleneck: 88% of items on clean renders, 19% at 4.5° of tilt. See [receipt reading](../engineering/receipt-reading.md). |
| Estimates retired | v0.17.2 | Three releases produced three estimates and zero comparisons, against tooling that was a place to put numbers rather than a way to get them. [Decision 012](../architecture/decisions/012-retire-unmeasured-estimates.md). The release gate keeps its `spend` field: that is protected evidence, not a docs convention. |
| Local environment matches CI | v0.17.2 | Four divergences between macOS and `ubuntu-latest`, each of which had presented as a product failure. One had been carried as a product defect for two releases and was a test that could not match its own path. See [local environment](../engineering/local-environment.md). |
| The assistant skill is sourced once | v0.17.2 | `skills/splitfairy/SKILL.md` is the single source copied into any host's skill directory, so a deployment's copy cannot drift from the repository's. |

## Baseline

Retained unchanged, as history. The original envelope was 28 working days, 168 hours and 8.3M tokens
plus 25% contingency; USD was added after estimation, forecasting an extra 1 day, 6 hours and 250k
tokens for B13. **Never rewrite the baseline.** Nothing is measured against it any more — see decision
012 — and the per-milestone estimates it contained are recorded in the git history of this file rather
than maintained here.

Retain the SQLite, React, Dexie and Fastify stack.
