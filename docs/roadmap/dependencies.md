# Integration order

The coordinator fixes the domain contract before parallel edits. Land H01–10 first. A owns memberships used by C replay and E access controls. B owns historical splits and ISO currency used by D review, E reports and server reminders. F validates restores before any migration. G independently exercises the assembled candidate. H verifies evidence and counts costs from all sessions once. Resolve overlapping edits with the coordinator before merging.

## v0.21.0 to v0.23.0

v0.21.0 and v0.22.0 do not wait for the operator.

- v0.21.0: German (L02–06) touches every screen and stores the language on the account. It goes before the work that adds screens, so that new texts are written in both languages from the start.
- v0.22.0: B24 and the account page (M02–03), which takes over the language setting from the name sheet. B24 adds optional fields and no migration; its receipt reader must not be released before its web screens.
- v0.23.0: N, Q and R01–03, which wait for one fact from the operator. See the lanes below.

## v1.0.0

These need the operator, a real device or the deployment. F11, the monitoring alert, uses the signal of v0.20.0. The recovery drill (F09) needs an off-volume backup and an isolated target, not new code. H18 needs the digest from the registry. Integrated acceptance (G01–02) comes last, on the frozen candidate.

## Later

- B22 waits for the operator's approval of a rate service. Nothing else waits for B22.
- J01 needs a Duo simulator or device and blocks J02–06.
- R04 waits for the operator's decision about a Wise credential. Nothing in v0.23.0 waits for it.

## The v0.23.0 split

Planned as [v1.3.0](../releases/v1.3.0/plan.md).

| Lane | Owns | Waits for |
|---|---|---|
| N bank links | The per-user link and ignore tables and their clean-up | Nothing |
| Q reconciliation | The screen where transactions are matched | The shape of a link from N |
| R01–03 Wise statement | Reading a statement file | Nothing |
| R04 Wise connection | Fetching, and whether a credential is stored at all | The operator's decision |

A link holds no secret, so N and Q do not depend on the credential decision (R04). N and R both add server routes; coordinate those edits. Q changes the web router, which since v0.22.0 also has the account page (M).
