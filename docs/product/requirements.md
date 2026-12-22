# Product requirements

| Area | Requirement |
| --- | --- |
| Planning | Organize stays, travel legs, meals and activities by date and time. Assign people, shopping and packing work. Present the plan on phones and larger screens. |
| Access | Require an authenticated active trip member for each trip channel. Allow organizers to invite members, viewers and organizers independently of who travels and who shares costs. Require explicit acceptance before granting access. |
| Ledger | Support multiple payers, per-item splits, weighted participation, refunds and recorded repayments in integer cents. Choose EUR or USD at trip creation and keep that currency for the lifetime of the trip. Older trips default to EUR. Accept amounts paid in nine more currencies at a rate the group sets. Preserve historical allocations and make revisions auditable. Provide a trip ledger CSV and printable family statements. |
| Receipts | Show saved images beside extracted items. Allow a person to correct the draft and post only when the expense satisfies server-side validations. |
| Connectivity | Show synchronization status, isolate cached records by account and trip, preserve pending work and give the user a way to resolve conflicts or rejections. |
| Operations | Deploy a tested image by digest. Keep recoverable backups of the database and attachments and verify restoration before risky migrations. |

These are product requirements. See the [current state](../roadmap/current-state.md) for implemented behavior and gaps, and [user journeys](user-journeys.md) for the corresponding flows.
