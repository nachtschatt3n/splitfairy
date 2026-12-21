# v0.21.0 retrospective pending

Review the code and tests for lane F. Demonstrate independent off-volume recovery within an hour from a backup under 24 hours old. Verify alerts, rollback and compatible application image.

Record what shipped — the commit and image digest — in [metrics](metrics.json). Estimated and actual spend were retired by [decision 012](../../architecture/decisions/012-retire-unmeasured-estimates.md): three releases produced three estimates and zero comparisons. Review harness reliability and documentation with a fresh agent. Verify actions from v0.20.0 and assign follow-ups in [improvements](improvements.md).
