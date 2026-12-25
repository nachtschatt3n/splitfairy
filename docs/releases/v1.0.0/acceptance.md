# Acceptance

| Criterion | Status on 25 December 2026 |
|---|---|
| Production observed for 24 hours | Met for [v0.24.2](../v0.24.2/plan.md), from 24 December, 06:04 to 25 December, 06:04 Berlin. No warning or error in the logs, no crash and no alert. The backup of 25 December and the nightly run in that time succeeded. There was one planned restart on 24 December, 18:09, when a deployment setting changed; the image stayed the same. The observation had started again because the nightly run found a fault in v0.24.1 |
| Integrated acceptance: the whole app reviewed across features | Done on v0.24.0. It found 21 faults. Five were in these records and are corrected. The 16 in the app are fixed in v0.24.1, which was [reviewed again as a whole](../v0.24.1/review-summary.md) |
| The [seven-day rehearsal](../../testing/acceptance-rehearsal.md) | Met on 23 December: 17 of 17 steps, 408 amounts equal to a ledger worked out by hand. Separate browser sessions stood in for the two phones of step 4. Run before the last fixes of v0.24.1 and before v0.24.2, which changes only how windows and tabs open. Both were checked on their own |
| The tested image is the one that runs | Met. The digest of the running app was compared with the tested one after the rollout on 25 December, 07:02 Berlin, and is the same. It is in the [metrics](metrics.json) |
| Recovery from an off-volume backup under 24 hours old, within one hour | Met |
| Alert on a missing and on a failed backup | Met by rule tests and a delivery test. No real failure has gone through it |
| Rollback | Met in tests and with real builds. **Not exercised in production** |
| Independent reviews | See the [code review](review-summary.md) and the [security review](security-summary.md) |
| The v0.16.9 record names its commit and digest | Met, see the [record](../v0.16.9/metrics.json) |
| Physical device matrix | **Waived, not met** |
| A German reader outside the project | **Waived, not met** |

## Recovery and alert

- **Recovery.** A volume backup 13.7 hours old was restored into an isolated volume on 22 December, with the released image of v0.21.0. It was ready after 1 minute 51 seconds. The ledger, the allocations and all attachments were identical to production. Access was granted and refused as it should be. Not shown: the loss of the storage that holds these backups, and switching production to a restored volume.
- **Alert.** The deployment looks for the backup event of the app on a schedule. It found the real backup of 23 December, 01:00 Berlin. Rule tests cover a failed backup, a missing one and a check that stops running: 17 of 17 passed, and 5 of 5 rules broken on purpose were caught. One warning and one critical test alert reached the operator and were resolved.
- **Rollback.** v0.21.0, v0.22.0 and v0.23.0 open and edit a database written by v0.24.0, from their tags. One database was opened and edited by v0.23.0, v0.24.0 and the candidate of v0.24.1 in turn, see the [review of v0.24.1](../v0.24.1/review-summary.md). The change between v0.23.0 and v0.24.0 was also rehearsed with real builds in both directions, see the [review of v0.24.0](../v0.24.0/review-summary.md). The first use in production would be in an emergency.

## Waived by the operator

Decided on 22 December 2026. For the devices the operator said that their own checks are enough; reading that as a waiver is ours. They were told and can object. A waived item was **not met**. It is listed so that nobody reads it as passed.

| Criterion | What was done instead | Not shown |
|---|---|---|
| A German reader outside the project | The operator read the German app on their own phone and accepted it. | How it reads to someone who does not know the app. |
| The physical device matrix | The operator used one phone. A photo of a real receipt was read and posted on v0.22.0. | Two physical devices: an offline change that reaches a second phone, and conflicting edits. An iPhone beside an Android phone, account isolation and invitations between them. Restarting the installed app, an update between two real builds, keyboard behaviour and offline use on a phone. Automated browser tests cover most of this on emulated devices. |

Use the [test gates](../../testing/strategy.md) and [shared evidence](../integration.md).
