# Improvement owners

Carried from the v0.17.0 retrospective and still open: gate the trip-settings "Turn off" control for
foreign entry. Three other carried items are now closed — spend (retired, see items 2 and 5 below),
the Playwright worker cap (committed), and the "backup retention reporting defect", which turned out
not to be a defect at all.

New from this release, and now closed. The local macOS test environment diverged from CI in **four**
places, not the two first recorded. Each presented as a product failure rather than as a tooling gap,
and the fourth had been carried as a product defect for two releases. They are documented, and the
tests that need the tools now skip locally with the reason named and can never skip in CI — see
[local environment](../../engineering/local-environment.md).

The fourth is the one worth remembering: `createBackup` canonicalises its directories with
`realpath`, while the test handed it a raw `mkdtemp` path. On macOS `/var` is a symlink to
`/private/var`, so the two never matched and the assertion silently missed; on Linux `tmpdir()` is
`/tmp` and they happen to agree, which is why CI never saw it. The product had been warning on a
retention failure correctly the whole time. **A test that cannot match its own path reports as a
defect in the code it is testing** — and it was believed, twice.

## Assigned after the v0.17.1 retrospective

| # | Item | Owner | Due |
|---|---|---|---|
| 1 | ~~**Two misreads survived the prompt fix.** Build a fixture set and score the pipeline against it.~~ **Done** — `npm run receipts:score`, documented in [receipt reading](../../engineering/receipt-reading.md). It answered the question and changed it: the prompt is not the bottleneck. On clean renders the reader scores 88% on items and reads `$0.00` correctly; tilt the same receipt 4.5° and it falls to 19%, pairing every label with the next line's price. | B | done 2026-12-21 |
| 1b | **Deskew the image before sending it.** This is what the measurement points at. `forModel` already greyscales, normalises and sharpens; detecting the text angle and rotating it flat is the next change, and the photo tier of the score is how to tell whether it worked. Do NOT write a third prompt rule about tilt — two exist and both measurably fail. | B | v0.18.0 |
| 2 | ~~**Instrument spend.** Third consecutive release with `null` actuals against an estimate. Either measure it or delete the estimate fields.~~ **Done** — deleted. Three releases produced three estimates and zero comparisons, and the tooling only ever offered a place to *put* numbers, never a way to get them. See [ADR 012](../../architecture/decisions/012-retire-unmeasured-estimates.md). `release:gate` keeps its `spend` field: that one is a protected evidence schema, not a docs convention. | release process | done 2026-12-21 |
| 3 | **The review screen has no mutation-killing test**, because rendering it needs a DOM the unit harness lacks. Decide deliberately: add a DOM test environment, or cover the screen in Playwright, or accept the gap in writing. | B | v0.18.0 |
| 4 | **A fix for a money-safety finding has introduced a worse defect in two consecutive releases.** Treat any fix to a guard as new code needing its own adversarial pass, not as a correction that inherits the original's review. | all lanes | ongoing |
| 5 | ~~**The local suite diverges from CI and a real failure can hide among environmental ones.**~~ **Done** — four divergences found (two more than recorded), documented in [local environment](../../engineering/local-environment.md). Capability-based skips, never platform-based, and `CI=1` turns a missing tool into a hard failure so a runner image cannot quietly retire a release guard. The macOS suite is green for the first time: 339 passed, 1 skipped for an uninstalled tool that names itself. | B | done 2026-12-21 |
| 6 | **Two release-gate tests were validating the wrong interpreter.** They extract guard scripts from `ci.yml` and ran them under `/bin/bash` 3.2, where `set -e` ignores a failing `[[ ]]` — so a guard that refuses bad input looked like one that accepts it. Fixed by requiring bash ≥ 4 rather than falling back. Worth asking of any other test that runs a shell: *is this the shell that will run it in production?* | all lanes | ongoing |
