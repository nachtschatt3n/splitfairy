# B25 handover

Designed on 22 December 2026 on `release/v0.24.0`, which contains the released v0.23.0. The rule, the server, the assistants, the offline part and the screens are built. The reviews, the check with two people and the CI matrix are open.

Before choosing where to store an answer, the code of v0.21.0, v0.22.0 and v0.23.0 was run from the tags against a trip with the planned data: settings, edits, voiding, deleting a plan, a merged pair with its receipt and stay, a backup, and the first form of the new commands. The results are in [decision 016](../../architecture/decisions/016-expenses-entered-twice.md#old-and-new-together). That was a throwaway script. It did not restore a backup and did not open the web screens apart from the refused change. `tests/duplicate-rollback.test.ts` now does both.

The design was then challenged against the code, and corrected. The answers became one action, `resolve`. It was run against the same three tags: refused as a whole, shown without a crash in English and German. The same run showed that a stay cannot be saved while its cost has a receipt of one item, which a merge would have made common.

Built so far:

| Part | Code | Tests |
|---|---|---|
| Rule and stored answer | `packages/domain/src/duplicates.ts`, `commandSchema` | `tests/duplicates.test.ts` |
| Answers | `resolvePair` and `mutate` in `apps/server/src/store.ts` | `tests/duplicate-answers.test.ts` |
| Rollback to v0.21.0, v0.22.0 and v0.23.0 | none | `tests/duplicate-rollback.test.ts` |
| Assistants | `apps/server/src/mcp.ts`, the skill | `tests/mcp.test.ts` |
| Answers before they are sent, and refused ones | `overlay.ts`, `offline.ts`, `conflicts.tsx` in `apps/web/src` | `tests/duplicate-offline.test.ts`, `tests/browser/twice.spec.ts` |
| The question before saving, the card, the comparison and the line on Today | `apps/web/src/twice.tsx`, its texts in `i18n/twice.tsx`, and the three places that save an expense | `tests/browser/twice.spec.ts` |
| Two people and a real server, one of them offline | all of it | `tests/e2e/twice.spec.ts` |

Finding the pairs among 2,000 expenses of one amount and day took 156 ms on the development Mac when every two had to be compared and none matched, and 1 ms when all matched.

The screens were looked at in English and German, at 375 px and on a desktop, in light mode. Axe also checked them in dark mode. All local runs used Chromium only; WebKit and Firefox are left to CI.

To know when changing it:

- The question before saving belongs to what was asked about. Changing the amount, currency, date, payer, category or plan closes it, and saving asks again. A changed title or note does not.
- An edit only asks about pairs that it brings about. Those that were open before stay on the card under Spend.
- An answer keeps its mutation ID while the same one is tried again, so a lost reply cannot apply it twice.
- Until an answer is synchronized, a stay still names the voided expense as its cost. The server moves stay and Wise links.
- An expense that is only queued has no author in the overlay. The rule and `canChange` treat it as entered by the person using the device.
- `useExpenseSave` and the outbox compare a retry with the first attempt, including `notDuplicateOf`.

Next: the independent code and security reviews, two people who did not build it (one per language), and the full matrix in CI.

Open questions for the operator, none of which blocks the work:

- Whether the questions about pairs already in open trips are welcome right after the update.
- Whether it is acceptable that, only after a rollback, a stay whose cost took over a receipt of one item cannot be saved until that expense is voided.
- Whether repayments entered twice should be checked as well. The request says "all expenses"; this release covers expenses only.
- Whether "one day apart" should also cover one person's own entries without a receipt. It would ask about daily costs such as parking.
