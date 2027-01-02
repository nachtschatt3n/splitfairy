# Trip readiness

Every milestone includes independent code and security reviews, remediation, a deployment read-back and a retrospective. Stable tags automatically promote an image through Flux, so reserve them for the accepted build. See [current state](current-state.md) for where delivery is, [dependencies](dependencies.md) for order and the [work queue](backlog.md) for open items.

## Released

Full commits and digests are in each release's `metrics.json`.

| Version | Features | What it brought | Commit · image |
|---|---|---|---|
| [v0.17.0](../releases/v0.17.0/plan.md) | A01–08, B01–05, B13 | Explicit trip membership and audit. Historical splits are conserved. One EUR or USD ledger per trip, with foreign amounts recorded beside it. | `17d74956` · `sha256:713002a5…` |
| [v0.17.1](../releases/v0.17.1/plan.md) | B14 | Receipts are read in the currency printed on them. | `158622ce` · `sha256:fd8b57b4…` |
| [v0.17.2](../releases/v0.17.2/plan.md) | H16 | `get_trip` survives a client that truncates long results. | `e5f07458` · `sha256:68dda47c…` |
| [v0.17.4](../releases/v0.17.4/plan.md) | C15, C16, M01, L01 | Reopen the last trip, check for a new version at start, reach your own name from the trip list, one money format. | `319bf5c2` · `sha256:a02882da…` |
| [v0.18.0](../releases/v0.18.0/plan.md) | B21, B23, H17 | No trip rate, no foreign entry. The other currency is no longer picked by position. The receipt review screen has browser tests. | `f6a813bd` · `sha256:3a27c5ea…` |
| [v0.19.0](../releases/v0.19.0/plan.md) | C09–14, D12, P01 | Refused offline edits are compared and sent again on purpose. Receipt photos are turned level. The crash screen reports its error class. | `7f45e643` · `sha256:b74df3a4…` |
| [v0.20.0](../releases/v0.20.0/plan.md) | D13–15, E10, F10, F12 | Receipts need bounded memory, measured in the image that ships. Limits on what one person can make the server hold. Backup, receipt and mail failures are log events. CSV and the printed statement are tested. | `09f9bf58` · `sha256:6c7e407f…` |
| [v0.21.0](../releases/v0.21.0/plan.md) | L02–06 | The app, its errors and its emails in German. The language belongs to the account. German amounts can be typed as `1.234,56`. | `99727be2` · `sha256:e4d0ca9d…` |
| [v0.22.0](../releases/v0.22.0/plan.md) | B24, M02–03 | Nine currencies beyond EUR and USD, one rate each per trip ([decision 015](../architecture/decisions/015-more-currencies.md)). An account page. | `428fb3da` · `sha256:2398a468…` |
| [v0.23.0](../releases/v0.23.0/plan.md) | N01–05, Q01–04, R01–03 | Link an expense to the Wise transaction that paid for it, read from a statement file ([decision 014](../architecture/decisions/014-bank-links.md)). Planned as v1.3.0 at first. Released by decision of the operator before a real statement could be compared. | `421beb14` · `sha256:21ea38b1…` |
| [v0.24.0](../releases/v0.24.0/plan.md) | B25 | Notice when one payment was entered twice, and ask what to keep or merge ([decision 016](../architecture/decisions/016-expenses-entered-twice.md)). | `9ea2b598` · `sha256:2d954e65…` |
| [v0.24.1](../releases/v0.24.1/plan.md) | H19 | Fixes from the review of the whole app: a stalled connection, unsent changes, attachments, sign-in and invitations. | `213beeba` · `sha256:7edb2126…` |
| [v0.24.2](../releases/v0.24.2/plan.md) | H22 | Windows and tabs opened in quick succession stay open. | `7ce11e09` · `sha256:f0203ef4…` |
| [v1.0.0](../releases/v1.0.0/plan.md) | G01–02, F09, F11 | The first stable release, with the application of v0.24.2. Integrated acceptance, a recovery drill from an off-volume copy, the monitoring alert, and 24 hours of production observation. | `7d2ff46c` · `sha256:e9a08c0d…` |
| [v1.1.0](../releases/v1.1.0/plan.md) | D16, M06, H20, H21 | Ask who gets a reward or credit on a receipt ([decision 017](../architecture/decisions/017-rewards-and-credits.md)). Choose the picture of a trip. Require `OLLAMA_URL`. A `SECURITY.md`. | `98b60a0c` · `sha256:5fcd8ba6…` |
| [v1.2.0](../releases/v1.2.0/plan.md) | P02, P04, P05 | Feedback with a number and a picture, an overview for the administrator, and request IDs in the log ([decision 018](../architecture/decisions/018-feedback-and-monitoring.md)). | `669510a8` · `sha256:420df942…` |
| [v1.3.0](../releases/v1.3.0/plan.md) | P03, P06, P07 | Crash reports with the line in the source and without an account. How the app is used, after a yes to one question ([decision 018](../architecture/decisions/018-feedback-and-monitoring.md)). | `f2d416a0` · `sha256:9fef32dd…` |
| [v1.3.1](../releases/v1.3.1/plan.md) | L07, L08, H23 | A refused expense and a full device in English words, and an update of the library that serves the files. | `04b3d9e4` · `sha256:39e9aab0…` |
| [v1.4.0](../releases/v1.4.0/plan.md) | B22 | An exchange rate from Wise, offered beside the typed one ([decision 019](../architecture/decisions/019-exchange-rate-from-wise.md)). | `2a2fc32b` · `sha256:605f5d37…` |
| [v1.5.0](../releases/v1.5.0/plan.md) | R04 | The administrator fetches their own Wise transactions with a read-only key ([decision 020](../architecture/decisions/020-fetching-from-wise.md)). | `864dc6f0` · `sha256:6c12e1e9…` |
| [v1.6.0](../releases/v1.6.0/plan.md) | D17–20 | A receipt is split like any other expense, in the review and afterwards ([decision 021](../architecture/decisions/021-one-split-for-a-receipt.md)). | `2eb69bd2` · `sha256:d088fcd4…` |

v0.16.9 (H01–10) precedes v0.17.0. Its record was closed later, with H18.

## Already built

A code audit in December 2026 found that these planned features already existed. They shipped without a milestone of their own and are not to be planned again: A09–12 invitations, C01–08 account isolation, B06–12 contribution editing, preview and history, D01–06 receipt correction, the statements and CSV export of lane E, and the backup and restore tools of lane F. Built does not mean accepted: the recovery drill passed on 22 December 2026, and most checks on real devices are still open.

## Planned

Work that can be finished without the operator comes first. The recovery drill and the alert needed the operator, so they are together in v1.0.0. So were the real devices, whose checks were [waived](../releases/v1.0.0/acceptance.md#waived-by-the-operator) for it and stay open. German moved from v1.1.0 to v0.21.0, currencies and the account screen from v1.2.0 to v0.22.0. Neither number was released: v1.1.0 is now used for D16, and v1.2.0 for [feedback](../releases/v1.2.0/plan.md). The Wise links were in v0.22.0 and moved to v0.23.0, because they waited for one fact from the operator.

| Version | Features | Scope |
|---|---|---|
| [v1.7.0](../releases/v1.7.0/plan.md) | B26 | **Next.** Each trip has a normal split that new expenses and receipts start with. |
| Waits for Wise | R04 | Fetching with a key for people other than the administrator. |
| Waits for a tool | J01–06 | iPhone Duo layout, planned as [v0.17.3](../releases/v0.17.3/plan.md). A Duo simulator exists since Xcode 27.1; it has to be installed for the first step. Later versions have shipped, so it takes a later number. |

## Lanes

| Lane | Owns |
|---|---|
| A | Membership, roles, invitations, audit |
| B | Splits, currency, ledger arithmetic |
| C | Account isolation, offline work, conflict recovery |
| D | Receipt capture and correction |
| E | Reports, statements, exports |
| F | Backup, restore, rollback, monitoring |
| G | Integrated acceptance |
| H | Instructions, release evidence, test harness, assistant tools |
| J | Device-specific layout |
| L | Localisation and formatting |
| M | The account surface and the picture of a trip |
| N, Q, R | Bank links, reconciliation, the Wise connection |
| P | What the browser reports, and feedback |

## Original baseline

Kept unchanged as history. It is not the current plan: scope moved between versions, and estimates were retired by [decision 012](../architecture/decisions/012-retire-unmeasured-estimates.md).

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
