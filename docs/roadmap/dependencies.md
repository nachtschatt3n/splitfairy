# Integration order

The coordinator fixes the domain contract before parallel edits. Land H01–10 first. A owns memberships used by C replay and E access controls. B owns historical splits and ISO currency used by D review, E reports and server reminders. F validates restores before any migration. G independently exercises the assembled candidate. H verifies evidence and counts costs from all sessions once. Resolve overlapping edits with the coordinator before merging.

## v0.22.0 and v0.23.0

v0.22.0 does not wait for the operator.

- v0.22.0: B24 and the account page (M02–03), which takes over the language setting from the name sheet. B24 adds optional fields and no migration; its receipt reader must not be released before its web screens.
- v0.23.0: N, Q and R01–03. Released. The operator decided to release it before a real statement could be compared.

## v0.24.0

B25, expenses that were entered twice. Released, before v1.0.0, so that the integrated acceptance covers it. It uses `entryOf` from B24 and adds one optional field to the trip and no migration. The domain rule and the server commands come first; the screens and the assistant tools need both. See [decision 016](../architecture/decisions/016-expenses-entered-twice.md).

## v1.0.0

Released. These needed the operator, a real device or the deployment. F11, the monitoring alert, uses the signal of v0.20.0. The recovery drill (F09) needed an off-volume backup and an isolated target, not new code. Integrated acceptance (G01–02) came last, on the frozen candidate.

## v1.1.0

- **D16, step 1**, the question in the review, needs no model and can ship alone.
- **D16, step 2**, reading and storing credits, needs step 1: without the question, v1.1.0 could not ask who gets a stored credit. Its [measurement](../releases/v1.1.0/plan.md#measuring-the-reader) misses two rules, for receipts that print only the full total. The question to the model stays that of v1.0.0.
- **M06**, **H20** and **H21** wait for nothing and are commits of their own. H20 and step 2 both change the reader, so agree on the order.

No migration. The new fields on the receipt and the trip are optional. See [decision 017](../architecture/decisions/017-rewards-and-credits.md).

## v1.2.0

- **The shared contract** in `packages/domain/src/reports.ts`, with the two tables and the codes of the refusals, comes first. The server, the form with the overview, and the picture then do not wait for each other.
- **P02** comes before P04, because a report names the ID of a failed request. **P05** needs the form of P04.

Two new tables, no migration. See [decision 018](../architecture/decisions/018-feedback-and-monitoring.md).

## v1.3.0

- **P03** uses the error classes and positions of P04. **P06** waits for nothing, and **P07** needs the question of P06. All are shown in the overview of P04.

Four new tables, no migration.

## v1.4.0

**B22** waits for nothing. It adds a route and no table.

## v1.5.0

**R04** needs `WISE_KEY_SECRET` in the environment. Without it nothing changes. It adds a file beside the database and no table.

## v1.6.0

**D17** decides how a split of the whole receipt is stored and comes first. **D18** and **D19** use it and both change the review screen, so they run one after the other. **D20** needs D17 only.

## v1.7.0

**B26** needs D17 and D18 from v1.6.0, which take the first split of a receipt from one place.

## Later

- J01 needs Xcode 27.1 or later with its Duo simulator, or a device, and blocks J02–06.
- R04 for other people waits for an answer from Wise and needs a code to their address first.

## The v0.23.0 split

Released, see the [release plan](../releases/v0.23.0/plan.md).

| Lane | Owns | Waits for |
|---|---|---|
| N bank links | The per-user link table, its routes and its clean-up | Nothing |
| Q reconciliation | The screen where transactions are matched | The shape of a link from N |
| R01–03 Wise statement | Reading a statement file in the browser | Nothing |
| R04 Wise connection | Fetching with a key of each person | Released for the administrator in v1.5.0. Others: Wise's answer |

A link holds no secret, so N and Q do not depend on the credential decision (R04). Only N adds server routes. Q adds one line to the Settle tab and does not touch the router. See [decision 014](../architecture/decisions/014-bank-links.md).
