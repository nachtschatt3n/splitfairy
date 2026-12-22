# Backups

The server schedules a backup from 01:00 in `Europe/Berlin`, ahead of the volume snapshot. A missed run starts on the next minute tick that day. Scheduled jobs have a 30-minute limit. Failures retry after ten minutes. Shutdown stops the active backup and waits for it and the web server to close, with a 15-second deadline and a nonzero exit on timeout. The `.last-backup-day` marker tracks successful publication. The server logs a report when the newest snapshot is over 26 hours old. See the [event names](monitoring.md). Monitor the age of verified snapshots independently as well.

Run `npm run backup` with a production build or `npm run backup:dev` from a development checkout for an on-demand copy. The script uses `DATA_DIR` (default `data`) and a dedicated private `BACKUP_DIR` (default `DATA_DIR/backups`). Use Linux with util-linux `flock` and local filesystems supporting directory locks. The source and destination directories each have a nonblocking lock until the worker exits. The next worker clears abandoned `.incomplete-splitfairy-<UUIDv4>` directories under that lock. Never store other data under those names. Check older `.incomplete-*` directories manually after confirming their writers stopped.

## Snapshot consistency

The worker hashes receipts, photos and stay documents before copying SQLite and again after copying attachments. It compares paths, hashes, sizes and filesystem versions against the staged files and source. A separate SQLite connection reserves the writer slot during database capture and briefly at each boundary. An active writer at those points or a conflicting commit detected by the connection's `data_version` invalidates the run. Other writes can proceed during attachment copying. Schedule backups during quiet periods. Repeated conflicts require investigation and a quiescent retry.

Each completed snapshot has a unique UTC timestamp. The worker verifies SQLite integrity, checks attachment references, records every copied file's size and SHA-256 digest in the format 2 `manifest.json`, then publishes with a directory rename. An interrupted or inconsistent capture cannot replace a completed copy. The manifest detects corruption and offers no independent proof of authenticity.

Retention normally keeps snapshots from the seven newest UTC backup dates, including legacy dated backups. Multiple snapshots on one date preserve each completed copy. A future backup date suspends retention. Monitor the `Backup published, but retention failed` warning separately. Check the system clock, storage capacity and permissions. A retention problem leaves the publication successful and a later run retries pruning.

## Operator checkpoint

Stop application writes, attachment workers and competing migration or maintenance jobs before a migration or rollback checkpoint. Wait for in-flight writes and scheduled backups to finish. Use a separate root, make a protected off-volume copy, and verify an isolated [restore](restore.md) before changing state. Keep writes paused through the migration. Automatic checks detect conflicts during capture. They cannot establish that an earlier interrupted multi-file operation was complete or prevent changes after the checkpoint.
