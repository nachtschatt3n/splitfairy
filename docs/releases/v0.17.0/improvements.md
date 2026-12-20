# Follow-up owner

Lane A and B owns the following evidence before sign-off. Rehearse automatic membership migration
on a restored copy. Verify unchanged trip roles, no new grants and an idempotent restart. Record
defects and automate a regression for each reproducible failure. Recheck at the next release.

## Assigned after the v0.17.0 retrospective

| # | Item | Owner | Due |
|---|---|---|---|
| 1 | **Instrument spend.** Two consecutive releases have recorded `null` actuals against a 24 h / 1,200,000 token estimate, so no estimate has ever been checked against reality. Capture per-lane elapsed time and token usage, including work that runs on other providers' meters, or drop the estimate fields as decoration. | release process | v0.18.0 |
| 2 | **Receipt scanning assumes the trip currency.** A US dollar receipt on a euro trip stores dollars as euros, drops the sales tax and tip lines on instruction, and cannot parse a month-first date. Detect the currency from the receipt itself. | B13b / v0.17.1 | v0.17.1 |
| 3 | **A gate that cannot fail is not a gate.** Two checks in this release passed while proving nothing — an unfailable `\|\| true` assertion and a negative-control harness whose overrides were themselves overridden. Every new verification must be demonstrated failing before its pass is trusted. | all lanes | ongoing |
| 4 | **Never read a conclusion from an exit code.** `gh run watch`, piped commands and background tasks all reported success for failed or cancelled work during this release. Read the authoritative status (`gh api .../runs/<id> --jq .conclusion`) or a summary line. | all lanes | ongoing |
| 5 | **Enumerate fix scope from the source documents.** One security review's blocking finding was missed because the fix list was worked from memory rather than from the report. | all lanes | ongoing |
| 6 | **Trip settings "Turn off" does not gate foreign entry** outside MCP `add_expense`. Either add a real server gate or correct the wording. | B13b | v0.17.1 |
| 7 | **Pre-existing: backup retention errors may go unreported** after successful publication (`reports a retention error separately after successful publication` fails on a clean main). | storage | v0.18.0 |
| 8 | **Playwright local worker cap** is still uncommitted and needs its own pull request; it is unrelated to any release. | tooling | v0.17.1 |
