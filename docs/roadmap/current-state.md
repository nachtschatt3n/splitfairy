# Current state

| | |
|---|---|
<<<<<<< HEAD
| Latest release | [v1.3.1](../releases/v1.3.1/plan.md), 2026-12-26 |
| Next | [v1.4.0](../releases/v1.4.0/plan.md): an exchange rate from Wise |
=======
| Latest release | [v1.3.0](../releases/v1.3.0/plan.md), 2026-12-26 |
| Next | [v1.3.1](../releases/v1.3.1/plan.md): two English texts and a library |
>>>>>>> origin/main
| Blocked | iPhone Duo layout, planned as [v0.17.3](../releases/v0.17.3/plan.md), until a Duo simulator or device is available. It will take a later version number. |

The [master plan](master-plan.md) lists what each release brought and what is planned. The [work queue](backlog.md) holds the open items. Compare git status and HEAD before resuming. Do not infer approval from completed features, tags or passing local tests: each release record says what was reviewed and what was not done.

## What to know before planning

- **Check a feature against the code first.** v0.18.0 was planned around invitations and account isolation that had already shipped. A later audit found the same for B06–12, D01–06, statements and CSV, and backup and restore.
- **Ledger amounts are integer cents in the trip currency.** A foreign amount is recorded beside the total and converted once, when it is saved. Without a trip rate for its currency no new foreign amount is accepted. See decisions [011](../architecture/decisions/011-foreign-currency-entry.md) and [015](../architecture/decisions/015-more-currencies.md). Never reinterpret legacy EUR balances as USD.
- **Not yet shown on real hardware:** two physical devices, an iPhone beside an Android phone, restarting the installed app, an update between two real builds, and offline use on a phone. One phone and a photo of a real receipt were tried on 22 December 2026. Recovery from an off-volume backup was shown on 22 December 2026, see [v1.0.0](../releases/v1.0.0/plan.md).

## Earlier assessment

Kept as history. The original assessment used c57c2ac. At baf4b8f metadata editing already kept multiple payers and reopening the form reset refund mode. The parallel implementation on delivery/trip-ready is described in the [integration results](../releases/integration.md). The [review TODO](review-todo.md) and its [verification record](../testing/review-regressions.md) cover the December review of b99af84.
