# Improvement owners

Carried from the v0.17.0 retrospective and still open: instrument spend; gate the trip-settings
"Turn off" control for foreign entry; the pre-existing backup retention reporting defect; and the
uncommitted Playwright worker cap.

New from this release. The local macOS test environment now diverges from CI in two known places —
`flock` and `sha256sum` — and each divergence first presented as a mysterious failure. Someone owns
either documenting the required GNU tools or making those tests skip explicitly on macOS, so a real
failure is never lost among environmental ones.

## Assigned after the v0.17.1 retrospective

| # | Item | Owner | Due |
|---|---|---|---|
| 1 | ~~**Two misreads survived the prompt fix.** Build a fixture set and score the pipeline against it.~~ **Done** — `npm run receipts:score`, documented in [receipt reading](../../engineering/receipt-reading.md). It answered the question and changed it: the prompt is not the bottleneck. On clean renders the reader scores 88% on items and reads `$0.00` correctly; tilt the same receipt 4.5° and it falls to 19%, pairing every label with the next line's price. | B | done 2026-12-21 |
| 1b | **Deskew the image before sending it.** This is what the measurement points at. `forModel` already greyscales, normalises and sharpens; detecting the text angle and rotating it flat is the next change, and the photo tier of the score is how to tell whether it worked. Do NOT write a third prompt rule about tilt — two exist and both measurably fail. | B | v0.18.0 |
| 2 | **Instrument spend.** Third consecutive release with `null` actuals against an estimate. Assigned at v0.17.0, not done, and it blocked nothing — which is itself the reason it keeps slipping. Either measure it or delete the estimate fields. | release process | v0.18.0 |
| 3 | **The review screen has no mutation-killing test**, because rendering it needs a DOM the unit harness lacks. Decide deliberately: add a DOM test environment, or cover the screen in Playwright, or accept the gap in writing. | B | v0.18.0 |
| 4 | **A fix for a money-safety finding has introduced a worse defect in two consecutive releases.** Treat any fix to a guard as new code needing its own adversarial pass, not as a correction that inherits the original's review. | all lanes | ongoing |
