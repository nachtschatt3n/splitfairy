# Backups

The server schedules a backup from 01:00 in `Europe/Berlin`, ahead of the volume snapshot. A missed run starts on the next minute tick that day. Failures retry after ten minutes. The .last-backup-day marker tracks successful execution only. Monitor the age of verified snapshots independently. Run
`npm run backup` with a production build, or `npm run backup:dev` from a
development checkout, for an on-demand copy. The script uses `DATA_DIR`
(default `data`) and `BACKUP_DIR` (default `DATA_DIR/backups`).

Each completed snapshot has a unique UTC timestamp and is published with a
directory rename under the backup root. The script uses SQLite's backup API
to include committed changes in the write-ahead log. It copies receipts,
photos, and stay documents, verifies the copied database and attachment
references, and records the size and SHA-256 digest of every copied file in
its format 2 `manifest.json`. A process interruption can leave a hidden
`.incomplete-*` directory. Remove old incomplete directories after confirming
the corresponding writer has stopped.

Retention keeps snapshots from the seven newest UTC backup dates, including
legacy dated backups. Multiple snapshots on one date preserve each completed
copy. Monitor disk usage, incomplete directories and the age of the last
completed backup. A local copy shares the risks of its host and volume.

SQLite and attachment copies happen separately. A concurrent change can
cause an attachment consistency failure, and reference checks cannot prove
that independently copied bytes represent the exact same instant. Quiesce
application writes before a migration or rollback checkpoint. Use a separate
backup root for the checkpoint, preserve a protected off-volume copy, and
verify it with an isolated [restore](restore.md). Authenticate and protect the
archive through trusted storage. Its manifest verifies consistency and
detects corruption but offers no independent proof of authenticity.
