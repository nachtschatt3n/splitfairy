# v1.0.0 candidate

G01–02 integrated acceptance and production observation for 24 hours. Freeze features.

This release also takes the work that needs the operator or the deployment, moved here from v0.21.0:

- **F09** The recovery and rollback drill. Demonstrate a 24h recovery point and restoration under one hour, from an off-volume copy. The backup, restore and rollback tools of F01–07 exist. **The recovery part passed on 22 December 2026** with v0.21.0: a volume backup 13.7 hours old was restored into an isolated volume and the released image was ready after 1 minute 51 seconds. The ledger, the allocations and all attachments were identical to production, and access was granted and refused as it should be. Not shown: the loss of the storage that holds these backups, switching production to a restored volume, and a rollback in production.
- **F11** The monitoring alert on a missing or failed backup, configured with the deployment. **In place since 23 December 2026**, on the signal of [v0.20.0](../v0.20.0/plan.md). What was shown and what was not is in the [acceptance](acceptance.md#recovery-and-alert).
- **L02–06** The German texts, read on a real phone. The operator did; a reader outside the project was [waived](acceptance.md#waived-by-the-operator).
- **H18** Done with v0.23.0: the v0.16.9 record has its commit and digest, taken from the registry.

R04, fetching from Wise directly, is not part of this release. It needs a decision by the operator first.

No feature is added and no code changes: the application is that of v0.24.0. Lane G builds on v0.24.0. Work began from baf4b8f across parallel branches. Record the actual promotion base after prior acceptance. See [dependencies](../../roadmap/dependencies.md) and [acceptance](acceptance.md).
