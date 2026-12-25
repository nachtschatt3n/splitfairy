# Security review

**Approved** at pre-squash commit `99957f5`, with one minor finding: receipt photos follow a redirect of the address in `OLLAMA_URL`. The README says so. Recognising credits was built again after that and **approved** at pre-squash commit `89da6fb`, with two minor findings, both fixed and listed in the [code review](review-summary.md).

Confirmed:

- **H20.** Without `OLLAMA_URL` the server contacts no address, and no built-in private address is left.
- **Text from a receipt.** Labels are data with the same limits as items. The new patterns were run with hostile labels at the enforced limits, without a slow case.
- **The model** gets the same requests as in v1.0.0, at the same address. Nothing new is logged.
- **Trip picture.** The server refuses viewers, outsiders, an archived trip and a photo of another trip.
- **Fixtures** contain invented shops and amounts only.

Known limit, not a protection: a direct API call can still change the payer of an expense with a payer's credit.

Not covered: a model that is itself hostile, beyond the limits on its answer.
