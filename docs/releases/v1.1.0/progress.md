# Progress

Planned on 24 and 25 December 2026 and approved by the operator. The base is the released v1.0.0, commit `7d2ff46`. Nothing is recorded as built, tested or measured yet.

| Part | Scope | Status |
|---|---|---|
| D16, step 1 | The review asks who gets a credit. The payer is protected after posting. | Open |
| D16, step 2 | The reader returns credits, and the receipt stores them. | Open. Ships only if its measurement passes |
| M06 | A member picks the picture of a trip. | Open |
| H20 | `OLLAMA_URL` is required for reading receipts. | Open |
| H21 | A `SECURITY.md` that names GitHub's private reporting. Documents only, and not described in the [plan](plan.md). | Open |
| Records | [Decision 017](../../architecture/decisions/017-rewards-and-credits.md), the chosen words in [translating](../../engineering/translating.md), [receipt processing](../../architecture/receipt-processing.md) and the README | Written from the plan. To be compared with the code before the release |

Step 1, M06, H20 and H21 do not wait for each other. Step 2 needs step 1. See the [order](../../roadmap/dependencies.md#v110).

If step 2 does not ship, change the parts about reading and storing in decision 017 and in receipt processing.
