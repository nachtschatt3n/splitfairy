# v1.0.0 candidate

G01–02 integrated acceptance and production observation for 24 hours. Freeze features.

This release also takes the work that needs the operator or the deployment, moved here from v0.21.0:

- **F09** The recovery and rollback drill. Demonstrate a 24h recovery point and restoration under one hour, from an off-volume copy. The backup, restore and rollback tools of F01–07 exist.
- **F11** The monitoring alert on a missing or failed backup, configured with the deployment. [v0.20.0](../v0.20.0/plan.md) adds the signal it needs.
- **L02–06** The German texts, read on a real phone by someone outside the project.
- **H18** Done with v0.23.0: the v0.16.9 record has its commit and digest, taken from the registry.

R04, fetching from Wise directly, is not part of this release. It needs a decision by the operator first.

Lane G builds on v0.23.0. Work began from baf4b8f across parallel branches. Record the actual promotion base after prior acceptance. See [dependencies](../../roadmap/dependencies.md) and [acceptance](acceptance.md).
