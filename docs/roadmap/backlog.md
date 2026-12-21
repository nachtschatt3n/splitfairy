# Work queue

Use the lane IDs from the [master plan](master-plan.md). Block promotion on unauthorized disclosures,
silent financial changes, lost acknowledged saves, false settlement, missing reviews or an unverified
restore. No mixed-currency conversion is planned. Retain unresolved work through migration.

## Carried, with an owner and a release

| ID | Item | Release |
|---|---|---|
| **B21** | **The trip-settings "Turn off" control does not gate foreign entry.** `mcp.ts` refuses a foreign amount when `trip.foreignRate` is unset; the REST path does not check at all, so the control does not control. Closing it needs both a server guard and the entry UI hiding the currency input, or the server will reject what the UI invites. A money-path guard: it gets its own adversarial review pass, never a ride on an unrelated release. | v0.18.0 |
| **D12** | **Deskew receipt images before the model sees them.** `forModel` already greyscales, normalises and sharpens; detecting the text angle and rotating it flat is the next change. Two prompt rules about tilt already exist and both measurably fail — do not write a third. The photo tier of `npm run receipts:score` is how to tell whether it worked. | v0.20.0 |
| **H17** | **The receipt review screen has no mutation-killing test**, because rendering it needs a DOM the unit harness lacks. Decide deliberately: add a DOM test environment, cover it in Playwright, or accept the gap in writing. | v0.19.0 |
| **H18** | **Close out v0.16.9's release record.** It shipped and was promoted, but its `metrics.json` still said `in-progress`; its digest is now recorded from the registry rather than attested at release time. A release that ships without its record being closed is a gap in the evidence chain, not a formatting problem. | v0.18.0 |
| **K02** | **Verify the deployed `get_trip` against the real trip**, not a fixture, and tell the session operating the assistant when it is live so the original failing question can be re-asked. | v0.17.2 |

## Standing rules this queue exists to enforce

- **A fix to a guard is new code.** It needs its own adversarial pass, not the original's review. A
  money-safety fix introduced a worse defect in two consecutive releases before this was written down.
- **A test that cannot fail is not a test.** Verify by mutating the source one change at a time.
  Comparing against a previous release compares everything in that release: in v0.17.2 an ordering test
  failed against v0.17.1 only because `summary` did not exist there, while the ordering it was meant to
  protect could be reverted with every test still passing.
- **Measure with the real reader.** A rule in a prompt is not a capability until something scores it.
- **Never relax an assertion to obtain green.**

Use the [prioritized review TODO](review-todo.md) for the local fixes, acceptance tests and
outstanding sign-off from the Grok and DeepSeek review of b99af84.
