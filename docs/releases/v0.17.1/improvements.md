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
| 1 | **Two misreads survived the prompt fix.** A line printed `$0.00` still comes back as `$1.00`, and a free line still takes the next line's price. The prompt rules written for exactly these cases did not take. Next step is not another prompt rewrite: measure first. Build a small fixture set of real receipt shapes with known correct readings and score the pipeline against it, so a prompt change can be shown to help rather than assumed to. | B | v0.18.0 |
| 2 | **Instrument spend.** Third consecutive release with `null` actuals against an estimate. Assigned at v0.17.0, not done, and it blocked nothing — which is itself the reason it keeps slipping. Either measure it or delete the estimate fields. | release process | v0.18.0 |
| 3 | **The review screen has no mutation-killing test**, because rendering it needs a DOM the unit harness lacks. Decide deliberately: add a DOM test environment, or cover the screen in Playwright, or accept the gap in writing. | B | v0.18.0 |
| 4 | **A fix for a money-safety finding has introduced a worse defect in two consecutive releases.** Treat any fix to a guard as new code needing its own adversarial pass, not as a correction that inherits the original's review. | all lanes | ongoing |
