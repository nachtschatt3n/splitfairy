# Work queue

Use IDs in the [master plan](master-plan.md). Block promotion on unauthorized disclosures, silent financial changes, lost acknowledged saves, false settlement, missing reviews or an unverified restore. Retain unresolved work through migration.

## Next: v0.20.0

| ID | Item |
|---|---|
| D13 | Bound the memory a receipt of many large pages needs. The [v0.19.0 security review](../releases/v0.19.0/security-summary.md) found that eight very long pages can need more than a small container has. |
| F10 | Give monitoring a signal for the age and outcome of the last backup. Today a failed backup is only a log line. |
| E10 | Extend the statement and CSV tests. The feature exists. |

## Open, not code

| ID | Item | Target |
|---|---|---|
| G06 | Real-device checks: two physical devices for conflict recovery, account isolation and invitations; a physical phone for the camera, the rate gate and receipt review; an installed app updated between two real builds; real receipt photos, taken with consent and kept outside Git. | v1.0.0 |
| F09 | Recovery drill: restore an off-volume copy under 24 hours old within one hour, then exercise rollback. | v0.21.0 |
| F11 | Monitoring alert on a missing or failed backup, configured with the deployment. Needs F10. | v0.21.0 |
| H18 | Close the v0.16.9 record. Its tag exists, but `metrics.json` still says in-progress and has no commit or digest. Take the digest from the registry. | v0.21.0 |

## Open features

| ID | Item | Target |
|---|---|---|
| B22 | Offer a fetched EUR/USD rate beside the typed one. **Needs operator approval for the outside rate service.** Round to the six decimal places a rate may have. If no rate is available, say so; never fall back to 1:1 or to another day's rate silently. Store which service a rate came from. | Unscheduled |
| L02–06 | Localisation, German first. The catalogue, the language on the account, formats, amounts, errors and emails are in place ([decision 013](../architecture/decisions/013-german-and-message-catalogue.md)). Open: convert the [remaining screens](../../tests/support/i18n-pending.ts). Do not release before that list is empty. | v1.1.0 |
| M02–03 | An account screen. The web app has no account page; v0.17.4 made only the name sheet reachable from the trip list. | v1.2.0 |
| B24 | Currencies beyond EUR and USD. The trip holds a single rate, so this needs one rate per currency and a migration. Receipt reading must then tell `CA$` or `A$` from `$`, and the MCP amounts are named per currency. B23, its prerequisite, shipped in v0.18.0. | v1.2.0 |
| N, Q, R | [Link an expense to a Wise transaction](../releases/v1.3.0/plan.md). | v1.3.0 |
| J01–06 | iPhone Duo layout. Blocked on a Duo simulator or device. | Later number |

## Closed since the original plan

B21, B23 and H17 shipped in v0.18.0. C09–14, D12 and P01 shipped in v0.19.0. A09–12, B06–12, C01–08, D01–06, statements with CSV, and backup with restore were found already built.

C15 and C16 name two things each: app-shell items in v0.17.4, and earlier offline items in the review TODO. Do not reuse them.

## Rules for this queue

- A fix to a guard is new code and needs its own adversarial review.
- Prove that a test can fail: change the source one place at a time and watch it fail.
- Check `git rev-parse HEAD` before trusting a file and line, and check a claim that something is missing against the code before planning on it.

The [prioritized review TODO](review-todo.md) keeps the December review of b99af84 with its outstanding sign-off.
