# Rollback

Use the previous verified image digest when the current data remains compatible. Confirm the GitOps controller will keep the chosen version during recovery. For migrations, record compatibility, verified backup and rollback points before release.

If the older image cannot read the current database, stop writes and preserve the current volume, then restore the compatible database and attachments together. Document the checkpoint time and any changes that would be lost or need reconciliation. Verify readiness, access and ledger totals after rollback and record the result. See [deployment and release](../deployment.md) and [restore](restore.md).
