# Reconfirm legacy access

Use Node 24 with installed dependencies in a trusted checkout. Rehearse on an isolated copy with external communications disabled. Migration requires separate authorization. Restrict access to all review material, keep it outside Git and avoid shared logs.

## Inventory

Set `DB` to an existing SQLite file and `REVIEW` to an unused path in a private directory. The default opens SQLite read-only and prints only organizer, explicitly accepted or reconfirmed, and remaining legacy membership counts. Before the access audit schema exists, every non-organizer is classified as legacy. Applying requires the upgraded schema.

```sh
node scripts/review-memberships.ts --db "$DB"
```

Organizers and grants with acceptance or reconfirmation evidence are excluded. Pending invitations, legacy invitations, trip contents, payments and queued work stay untouched. Participant records never enter the decision process.

## Review a checkpoint

1. Stop all writers, including scheduled workers. Make a separate [checkpoint](backup.md) including attachments and verify a complete isolated [restore](restore.md). Keep a protected copy. Record the SHA-256 digest of the original standalone SQLite backup with the verification evidence. Use the original backup file as `CHECKPOINT` and the recorded lowercase digest as `VERIFIED_SHA256`. Keep the source quiescent through review and application.
2. Generate a fresh private inventory. The file contains trip IDs and email addresses. Creation uses exclusive mode and owner-only permissions.

```sh
node scripts/review-memberships.ts --db "$DB" --inventory "$REVIEW"
```

3. Review each trip separately with its authenticated organizer. Never disclose another trip's rows. Record the verified organizer's user ID in `organizerId` for each decision and retain their authorization privately. Set `decision` to `keep` to confirm the existing role, `revoke` to remove access, or leave `skip` for unresolved entries. Skipped memberships **remain active** and require follow-up before release. Leave the snapshot, row order and other fields unchanged. The CLI checks that the specified organizer currently holds that role on that trip. The operator must independently verify consent.
4. Preview counts and reconcile them with the approvals.

```sh
node scripts/review-memberships.ts --db "$DB" --review "$REVIEW"
```

## Apply and verify

Only after explicit authorization and successful restore verification, run the reviewed migration. The CLI checks the separate backup file's digest, SQLite integrity and logical schema and data against the locked source. Full attachment verification remains an operator responsibility.

```sh
node scripts/review-memberships.ts --db "$DB" --review "$REVIEW" \
  --checkpoint "$CHECKPOINT" --verified-sha256 "$VERIFIED_SHA256" --apply
node scripts/review-memberships.ts --db "$DB"
```

Audit entries and revocations commit together. Any change to the database can invalidate the inventory. On failure check counts and audit records, resolve the cause and restart with a fresh checkpoint and review. Before reopening writes verify organizers, accepted grants, revocations and ledger totals in isolation. If verification fails, keep writers stopped and follow [rollback](rollback.md) with the matching database and attachments. Account for work after the checkpoint before any restore.

The inventory considers the latest recorded acceptance, reconfirmation or revocation for each trip and address in audit insertion order. A recreated legacy membership after revocation requires review even when the previous grant was accepted. Role-only updates preserve the evidence for the current grant.
