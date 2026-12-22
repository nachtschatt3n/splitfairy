# N, Q and R handover

Designed in [decision 013](../../architecture/decisions/013-bank-links.md). No code and no candidate.
R04, fetching from Wise, waits for the operator.

The design came from four independent proposals judged on privacy, money invariants and
maintainability. The ranking is recorded in [review summary](review-summary.md); what matters for
whoever picks this up is that two designs were rejected outright — one for moving a posted total, one
for storing a replayable bank token in `localStorage` — and the winner on privacy was rejected by the
operator for durability.

Shared implementation usage appears in the [integration record](../integration.md).
