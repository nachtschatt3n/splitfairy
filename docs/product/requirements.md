# Product requirements

| Area | Requirement |
| --- | --- |
| Planning | Organize stays, travel legs, meals and activities by date and time. Assign people, shopping and packing work. Present the plan on phones and larger screens. |
| Access | Require an authenticated active trip member for each trip channel. Allow organizers to manage trip access independently of who travels and who shares costs. |
| Ledger | Support multiple payers, per-item splits, weighted participation, refunds and recorded repayments in integer cents. The current ledger uses EUR. Planned support allows one currency per trip (EUR or USD), locked once financial records exist. Older trips default to EUR. Preserve historical allocations and make revisions auditable. |
| Receipts | Show saved images beside extracted items. Allow a person to correct the draft and post only when the expense satisfies server-side validations. |
| Connectivity | Show synchronization status, isolate cached records by account and trip, preserve pending work and give the user a way to resolve conflicts or rejections. |
| Operations | Deploy a tested image by digest. Keep recoverable backups of the database and attachments and verify restoration before risky migrations. |

These are product requirements. See the [current state](../roadmap/current-state.md) for implemented behavior and gaps, and [user journeys](user-journeys.md) for the corresponding flows.
