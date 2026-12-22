# N, Q and R handover

Built to [decision 014](../../architecture/decisions/014-bank-links.md). Pre-squash commit `9f3b072` was merged onto the approved v0.22.0 candidate, pre-squash commit `87cf367`. Two reviews of the first build found no leak and no way to move a balance; all their findings are fixed, each with a regression test. The [code review](review-summary.md), the [security review](security-summary.md) and a rollback rehearsal with real builds approved pre-squash commit `4e81462`, with low findings only. After it, one test and these documents changed.

What the merge added:

- Refusals have codes and German texts, and the screen has a catalogue in both languages.
- Suggestions compare what was paid in all currencies of v0.22.0, without converting. That was an open point of v0.22.0.
- A refused header names the missing and repeated columns.
- The routes follow the limits of v0.20.0, with a new limit of 20,000 links per account.
- A late answer for the previous account does nothing, as in v0.22.0.
- v0.21.0 and v0.22.0 are run against a database with links, beside v0.19.0.

R04, fetching from Wise, waits for the operator.

Locally, type check, unit tests and build pass, and so do the mocked browser suite and the real-server suite at phone and desktop size, with one cached Chromium. Every state of the screen was looked at in both languages at 375 px and on a desktop, in light mode only. No real phone and no real statement was used.

Still open. The operator decided on 22 December 2026 to release without the first four, which need a real statement:

- Compare the first line of a real English CSV statement with the [accepted columns](acceptance.md#what-the-parser-accepts).
  On 22 December 2026 no real export was found to compare. Several public importers use the same 23 names, and an older export with 19 columns also exists, which is refused.
- Whether `Amount` includes the fee. Three public projects say so for an export without separate fees. The app shows `Amount` as what was charged and ignores `Total fees`. If that is wrong, the charge shown is too low by the fee. No ledger amount is affected.
- The names of the types that are left out, such as cashback and card orders, were not checked against Wise's list. A wrong name means such a row is listed without a suggestion.
- One importer strips commas from amounts. If real statements use them as thousands separators, files with amounts from 1,000 are refused. The public samples with amounts of that size in `Amount` have no comma. For `Exchange To Amount` none was found.
- Run the browser tests in WebKit and Firefox. In Safari, also check that going back to a page after signing out does not show an old screen.
- Run one backup in the real container. `VACUUM INTO` was measured on macOS with only the data and backup folders writable, not under a 512 MB container limit.

The design came from four independent proposals judged on privacy, money invariants and
maintainability. The ranking is recorded in [review summary](review-summary.md); what matters for
whoever picks this up is that two designs were rejected outright — one for moving a posted total, one
for storing a replayable bank token in `localStorage` — and the winner on privacy was rejected by the
operator for durability.

Shared implementation usage appears in the [integration record](../integration.md).
