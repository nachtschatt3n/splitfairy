# Automatic membership migration

On first startup the upgraded store carries over existing grants in place. Every account retains its exact trip and role. This includes access the old version assigned automatically. Nobody needs to sign in again, accept another invitation, or approve a list. A trip organizer can still remove unwanted access from People.

The migration reads only memberships attached to existing trips. It never grants access from family relationships, participant addresses, contact changes, or old pending invitations. New invitations still require acceptance. No email is sent. The system writes a distinct `migrate` event for each grant without prior acceptance, reconfirmation, migration or revocation evidence. A single SQLite transaction records the audit entries and the `migration.memberships.v1` completion marker. Interrupted transactions roll back and retry on startup. A restart never recreates a revoked grant.

## Deployment verification

Verify a [backup](backup.md) and rehearse the upgrade on an isolated [restore](restore.md) before deployment. Compare per-trip roles and totals before and after the first startup, then restart and verify the counts remain stable. Roll back with the previous image and matching pre-upgrade checkpoint. Use Node 24 in a trusted checkout. Set `DB` to an existing SQLite file. The default command is read-only and prints only counts.

```sh
node scripts/review-memberships.ts --db "$DB"
```

The categories are disjoint. `organizers` includes all organizers. For other roles, `explicit` means accepted or reconfirmed, `migrated` means carried over and `legacy` means unresolved. A clean v0.16.8 upgrade moves the non-organizer count from `legacy` to `migrated` with no change in permissions.

## Optional repair for inconsistent records

Only investigate anomalies such as a membership manually reinserted after revocation. The following commands are not part of a normal upgrade. They exclude migrated grants, organizers and accepted or reconfirmed members. Keep private review files outside Git. Set `REVIEW` to an unused path in a private directory.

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

The inventory considers the latest recorded migration, acceptance, reconfirmation or revocation for each trip and address in audit insertion order. A recreated legacy membership after revocation requires review even when the previous grant was accepted. Role-only updates preserve the evidence for the current grant.
