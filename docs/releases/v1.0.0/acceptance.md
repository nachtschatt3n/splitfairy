# Acceptance

| Criterion | Status on 23 December 2026 |
|---|---|
| Production observed for 24 hours on v0.24.0 | Running since 22 December, 19:50 Berlin |
| Recovery from an off-volume backup under 24 hours old, within one hour | Met |
| Alert on a missing and on a failed backup | Met by rule tests and a delivery test. No real failure has gone through it |
| Rollback | Met in tests and with real builds. **Not exercised in production** |
| Independent reviews | See the [code review](review-summary.md) and the [security review](security-summary.md) |
| The v0.16.9 record names its commit and digest | Met, see the [record](../v0.16.9/plan.md) |
| Physical device matrix | **Waived, not met** |
| A German reader outside the project | **Waived, not met** |

## Recovery and alert

- **Recovery.** A volume backup 13.7 hours old was restored into an isolated volume on 22 December, with the released image of v0.21.0. It was ready after 1 minute 51 seconds. The ledger, the allocations and all attachments were identical to production. Access was granted and refused as it should be. Not shown: the loss of the storage that holds these backups, and switching production to a restored volume.
- **Alert.** The deployment looks for the backup event of the app on a schedule. It found the real backup of 23 December, 01:00 Berlin. Rule tests cover a failed backup, a missing one and a check that stops running: 17 of 17 passed, and 5 of 5 rules broken on purpose were caught. One warning and one critical test alert reached the operator and were resolved.
- **Rollback.** v0.21.0, v0.22.0 and v0.23.0 open and edit a database written by v0.24.0, from their tags. The change between v0.23.0 and v0.24.0 was also rehearsed with real builds in both directions, see the [review of v0.24.0](../v0.24.0/review-summary.md). The first use in production would be in an emergency.

## Waived by the operator

Decided on 22 December 2026. A waived item was **not met**. It is listed so that nobody reads it as passed.

| Criterion | What was done instead | Not shown |
|---|---|---|
| A German reader outside the project | The operator read the German app on their own phone and accepted it. | How it reads to someone who does not know the app. |
| The physical device matrix | The operator used one phone. A photo of a real receipt was read and posted on v0.22.0. | Two physical devices: an offline change that reaches a second phone, and conflicting edits. Automated browser tests with two people cover both. |

Use the [test gates](../../testing/strategy.md) and [shared evidence](../integration.md).
