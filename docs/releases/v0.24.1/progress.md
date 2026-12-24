# Progress

Released on 23 December 2026, see [metrics](metrics.json). Three lanes were built on the same day: server, offline sync, and forms. Each was reviewed independently, sent back and corrected. They were joined on `release/v0.24.1`, reviewed again as one, corrected, and approved at pre-squash commit `fc431a8`. See the [code review](review-summary.md) and the [security review](security-summary.md).

To know when changing it:

- A form that adds something keeps the ID of its change until the server has answered. The form for repayments keeps one for each account, trip and pair of families, only in memory.
- The server answers a repeated change with the trip as it is and does nothing. That is no proof that the item is still there.
- Closing a dialog steps back in history. Browser tests wait for it with `tests/browser/support/settled.ts` before they load a page.
