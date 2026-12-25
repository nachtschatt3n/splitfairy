# Progress

Planned on 24 and 25 December 2026 and approved by the operator. The base is the released v1.0.0, commit `7d2ff46`. The code is built and tested on the release branch. The measurement of the reader, the reviews of the finished code and the release are open, see the [acceptance](acceptance.md).

| Part | Scope | Status |
|---|---|---|
| D16, step 1 | The review asks who gets a credit. The payer is protected after posting. | Built |
| D16, step 2 | The reader returns credits, and the receipt stores them. | Built, not measured. Ships only if its measurement passes |
| M06 | A member picks the picture of a trip. | Built |
| H20 | `OLLAMA_URL` is required for reading receipts. | Built |
| H21 | A `SECURITY.md` that names GitHub's private reporting. | Built |
| Records | [Decision 017](../../architecture/decisions/017-rewards-and-credits.md), the chosen words in [translating](../../engineering/translating.md), [receipt processing](../../architecture/receipt-processing.md) and the README | Written. The decision, the API, the domain model and the acceptance were compared with the code on 25 December |
| Measurement, reviews, release | The [measurement](plan.md#measuring-the-reader), the [code](review-summary.md) and [security](security-summary.md) reviews, CI and the rollout | Open |

Step 1, M06, H20 and H21 do not wait for each other. Step 2 needs step 1. See the [order](../../roadmap/dependencies.md#v110).

If step 2 does not ship, change the parts about reading and storing in decision 017 and in receipt processing.

**For whoever runs the app:** set `OLLAMA_URL` before the upgrade. There is no built-in address any more, and without the variable no receipt is read.
