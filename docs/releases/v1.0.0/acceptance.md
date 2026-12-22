# Open acceptance criteria

Freeze the candidate. Verify the physical device matrix, independent reviews and tested artifact digest before a monitored rollout. Observe production for 24 hours.

Demonstrate independent off-volume recovery within an hour from a backup under 24 hours old. Verify alerts, rollback and compatible application image. The alert fires for a missing and for a failed backup.

Someone outside the project who grew up with German has read the German texts of [v0.21.0](../v0.21.0/plan.md) on a real phone.

The [v0.16.9 record](../v0.16.9/plan.md) names the commit and digest that shipped.

Use the [test gates](../../testing/strategy.md) and [shared evidence](../integration.md). Capture reruns against the exact release, review dispositions, restore evidence and deployment read-back.

## Waived by the operator

Decided on 22 December 2026. A waived item was **not met**. It is listed so that nobody reads it as passed.

| Criterion | What was done instead | Not shown |
|---|---|---|
| A German reader outside the project | The operator read the German app on their own phone and accepted it. | How it reads to someone who does not know the app. |
| The physical device matrix | The operator used one phone. A photo of a real receipt was read and posted on v0.22.0. | Two physical devices: an offline change that reaches a second phone, and conflicting edits. Automated browser tests with two people cover both. |
