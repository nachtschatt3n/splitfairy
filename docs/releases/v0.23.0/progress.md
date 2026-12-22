# N, Q and R handover

Built to [decision 013](../../architecture/decisions/013-bank-links.md). There is no candidate. Two reviews of the first build found no leak and no way to move a balance; all their findings are fixed, each with a regression test. The reviews bound to the candidate are still open.
R04, fetching from Wise, waits for the operator.

Open before release:

- Compare the first line of a real English CSV statement with the column list in the decision.
- The names of the types that are left out, such as cashback and card orders, were not checked against Wise's list. A wrong name means such a row is listed without a suggestion.
- One importer strips commas from amounts. If real statements use them as thousands separators, files with amounts from 1,000 are refused.
- Run the browser tests in WebKit and Firefox. In Safari, also check that going back to a page after signing out does not show an old screen.
- Run one backup in the real container. `VACUUM INTO` was measured on macOS with only the data and backup folders writable, not under a 512 MB container limit.

The design came from four independent proposals judged on privacy, money invariants and
maintainability. The ranking is recorded in [review summary](review-summary.md); what matters for
whoever picks this up is that two designs were rejected outright — one for moving a posted total, one
for storing a replayable bank token in `localStorage` — and the winner on privacy was rejected by the
operator for durability.

Shared implementation usage appears in the [integration record](../integration.md).
