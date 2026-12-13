# Restore

1. Select the backup and compatible application image. Record their identifiers and preserve the current data directory as a recovery point.
2. Restore `splitfairy.sqlite` and any `receipts/`, `photos/` and `files/` directories from the same backup into a clean, isolated data directory with correct ownership. Stop writers before replacing any active directory. Use a fresh directory to prevent SQLite sidecar files or attachments from an older database mixing into the restore.
3. Run SQLite `PRAGMA integrity_check`, start the compatible image in isolation and verify readiness. Disable external communications for the exercise and use synthetic accounts and fixtures when possible.
4. Check trip counts, membership, ledger totals and representative attachment references. Record elapsed time, backup timestamp, image digest and any discrepancies. Activate a restored volume only after the restore is authorized and those checks pass.
