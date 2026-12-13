# Trip readiness

Start at baf4b8f following v0.16.8. Each row is a candidate milestone. Stable tags automatically promote an image through Flux. Reserve stable promotion for the accepted build. Every milestone includes independent code and security reviews, remediation, a spend check, a deployment read-back and a retrospective. Track elapsed time separately from parallel effort.

| Version | Features and acceptance | Days | Hours | Tokens | Code / security |
|---|---|---:|---:|---:|---|
| v0.16.9 | H01–10 instructions, tested measurement and release evidence gate. Verify onboarding with fresh agents. | 3 | 16 | 700000 | Claude / Grok |
| v0.17.0 | A01–08 explicit membership, role migration and audit. B01–05 historical conservation. B13 USD trip currency including US receipts and reminders. | 4 | 24 | 1200000 | Grok / Claude |
| v0.18.0 | A09–12 accept, decline or expire invitations in seven days. C01–08 isolate accounts, streams, private records, reminders and trusted device caches. | 5 | 32 | 1600000 | Antigravity / Grok |
| v0.19.0 | B06–12 edit contributions, preview, history and reconcile. C09–14 recover stale edits and queue uploads once. Two devices converge. | 5 | 32 | 1600000 | Claude / Antigravity |
| v0.20.0 | D01–06 correct camera scans. E01–07 family detail, authorized CSV and printable statements. Validate unassisted mobile workflows. | 4 | 24 | 1200000 | Grok / Claude |
| v0.21.0 | F01–07 complete backup, monitoring, restore and rollback. Demonstrate 24h recovery point and restoration under one hour. | 4 | 24 | 1000000 | Antigravity / Claude |
| v1.0.0 | G01–02 integrated acceptance and production observation for 24 hours. Freeze features. | 3 | 16 | 1000000 | Claude + Grok / Antigravity |

Original envelope 28 working days, 168 hours, 8.3M tokens plus 25% contingency. USD was added after estimation. Forecast an extra 1 day, 6 hours and 250k tokens for B13, subject to reconciliation. Never rewrite the baseline. Retain the SQLite, React, Dexie and Fastify stack. See [dependencies](dependencies.md) and [backlog](backlog.md).

## After the v1.0 freeze

The proposed [European localization plan](localization.md) starts with shared language infrastructure and a German pilot. It keeps existing milestones intact. Confirm version reservations before starting each wave.
