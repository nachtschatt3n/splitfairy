# v0.17.2 retrospective pending

Review the code and tests for H16.

Record what shipped — the commit and image digest — in [metrics](metrics.json). Estimated and actual
spend were retired by [decision 012](../../architecture/decisions/012-retire-unmeasured-estimates.md).

The question worth answering here: this defect was not found by any gate. It was found by a family
assistant stating something false about money, reported by the session operating it. Reviews,
acceptance and the release gate all passed v0.17.1 with `get_trip` already unreadable to a truncating
client. Ask what a gate would have to look like to catch "the output is technically correct and
practically unusable", and whether it is worth having. Verify actions from v0.17.1 and assign
follow-ups in [improvements](improvements.md).
