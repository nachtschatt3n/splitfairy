# Backup

The server schedules a backup during the 03:00 hour in `Europe/Berlin`. With a production build, `npm run backup` takes an on-demand copy. The script uses SQLite's backup API for `splitfairy.sqlite`, copies existing `receipts/`, `photos/` and `files/` directories and writes `manifest.json`. Dated directories go to `BACKUP_DIR` or the `backups` folder in `DATA_DIR`. The script retains the seven newest dated directories.

The SQLite copy and attachment copies happen separately. For a migration or rollback checkpoint, quiesce application writes and use an empty backup root to keep the checkpoint distinct from scheduled copies. Confirm completion, keep a protected off-volume copy and verify it through an isolated [restore](restore.md).
