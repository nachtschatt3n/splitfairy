# v0.20.0 candidate: receipt memory, backup signal, statement tests

Builds on v0.19.0. Gates are in [acceptance](acceptance.md).

- **D13** Preparing a receipt for the model needs a bounded amount of memory, however many large pages it has. The security review of v0.19.0 left this open. What the model receives for ordinary receipts should not change.
- **F10** The server tells monitoring when the last backup succeeded and whether the latest run failed. Today a failure is only a log line. The signal carries no trip, account or path.
- **D14** Every route has a body limit that fits what it carries, and membership is checked before a large body is read. A command refused as too large stays on the device for review.
- **F12** CI measures receipt memory in the image it just built, with the 512 MB and one CPU of production.
- **D15** What one person can make the server hold has a limit: requests that arrive or wait, the parts of a body, data beside a picture, answers that are being read, and the size of a trip. Nobody waits for somebody else's backlog. A limit never loses a queued or saved change. The limits are in [receipt memory](../../engineering/receipt-reading.md#memory).
- **E10** The family statements and the CSV export get more tests: exact cents, agreement with the settlement balances, and what is left out.

**Not in this release.** This version was planned as D01–06 and E01–07. The receipt correction, statements and CSV in it were found already built, so nothing here claims them. The alert itself and the recovery drill are [v0.21.0](../v0.21.0/plan.md). Checks on a physical camera stay open in the [work queue](../../roadmap/backlog.md).
