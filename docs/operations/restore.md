# Restore

## Verify a format 2 backup

Select the backup and compatible application image and record their
identifiers. Use a private, isolated destination on a local volume. Its
parent directory must exist and the destination must be new.

```sh
npm run restore:dev -- /private/backups/SNAPSHOT /private/drills/restore-1
```

The command verifies the inventory, sizes and SHA-256 digests, copies the
archive's database and attachments, then verifies the destination again.
It runs SQLite integrity checks and checks the copied database's receipt
page, photo, thumbnail and stay document references. It rejects existing
destinations and paths within `DATA_DIR` or the selected backup. After an
interruption, use a fresh destination and treat any previous partial copy as
unverified.

Start the compatible application in isolation with external communications
disabled. Check readiness, ledger totals and historical allocations, then
verify access as a member and denial as an unrelated account. The automated
synthetic exercise runs with `npm test -- tests/restore.test.ts`; it checks
those behaviors against restored data and verifies attachment bytes. Record
elapsed time, backup timestamp, image digest and discrepancies. Preserve the
active volume as a recovery point and stop its writers before any separately
authorized activation.

## Legacy format 1 backups

**Warning.** Legacy manifests list expected directory names without file
digests. The verified command rejects them and a manual exercise cannot
establish the same integrity evidence.

1. Copy the database and available `receipts/`, `photos/` and `files/` from
   a single legacy snapshot into a fresh isolated directory so unrelated
   data and SQLite sidecars cannot mix with the restored copy.
2. Run `PRAGMA integrity_check` on the copied database and start the
   compatible image in isolation with external communications disabled.
3. Check trip counts, membership, ledger totals and allocations, and read
   representative attachments. Record discrepancies and the legacy manifest
   limitation alongside the restore outcome.
