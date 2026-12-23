# B25 handover

Released on 22 December 2026, see [metrics](metrics.json). Designed on the same day on `release/v0.24.0`, which contains the released v0.23.0. The rule, the server, the assistants, the offline part and the screens are built. Four reviews are done, their findings are fixed, and the fixes are approved at pre-squash commit `754f902`. Only records changed after it. The check with two people was not done.

Before choosing where to store an answer, the code of v0.21.0, v0.22.0 and v0.23.0 was run from the tags against a trip with the planned data: settings, edits, voiding, deleting a plan, a merged pair with its receipt and stay, a backup, and the first form of the new commands. The results are in [decision 016](../../architecture/decisions/016-expenses-entered-twice.md#old-and-new-together). That was a throwaway script. It did not restore a backup and did not open the web screens apart from the refused change. `tests/duplicate-rollback.test.ts` now does both.

The design was then challenged against the code, and corrected. The answers became one action, `resolve`. It was run against the same three tags: refused as a whole, shown without a crash in English and German. The same run showed that a stay cannot be saved while its cost has a receipt and is still a single line paid by one family, which a merge would have made common.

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

Finding the pairs among 2,000 expenses of one amount and day took 156 ms on the development Mac when every two had to be compared and none matched, and 1 ms when all matched. Beyond two million comparisons the search ends, so more expenses barely take longer.

The screens were looked at in English and German, at 375 px and on a desktop, in light mode. Axe also checked them in dark mode. All local runs used Chromium only. CI ran the full matrix with WebKit and Firefox on pre-squash commit `a0cdcbe`, before the fixes: 511 passed, 36 skipped, and one test passed only when repeated, because its page load was interrupted.

To know when changing it:

- The question before saving belongs to what was asked about. Changing the amount, currency, date, payer, category or plan closes it, and saving asks again. A changed title or note does not.
- An edit only asks about pairs that it brings about. Those that were open before stay on the card under Spend.
- An answer keeps its mutation ID while the same one is tried again, so a lost reply cannot apply it twice.
- Until an answer is synchronized, a stay still names the voided expense as its cost. The server moves stay and Wise links.
- An expense that is only queued has no author in the overlay. The rule and `canChange` treat it as entered by the person using the device.
- `useExpenseSave` and the outbox compare a retry with the first attempt, including `notDuplicateOf`. Once the entry is in the trip, the form repeats the first attempt instead of asking.
- The comparison notices a change by the parsed content, not by the stored text: a queued copy and the server's have their fields in another order.
- The stay form sends its cost only if something it depends on was changed there. `restates` in `split.tsx` decides whether the guests give the split the cost has.

Four independent reviews looked at pre-squash commit `a0cdcbe`: the ledger, the web app, security, and upgrade and rollback with real builds of v0.23.0. The [code review](review-summary.md) and the [security review](security-summary.md) list what they found and how it was fixed.

The full matrix passed in CI on the released commit. Two people who did not build it (one per language) have not tried the wording. The operator is the first to use it, after the release.

Open questions for the operator, none of which blocks the work:

- Whether the questions about pairs already in open trips are welcome right after the update.
- Whether it is acceptable that, only after a rollback, a stay cannot be saved by the author of its cost or an organizer if that cost took over a receipt, with one item or many, and is still a single line paid by one family. It stays so until the expense is voided or the new version is back. This was asked before with "a receipt of one item", which was too narrow.
- Whether repayments entered twice should be checked as well. The request says "all expenses"; this release covers expenses only.
- Whether "one day apart" should also cover one person's own entries without a receipt. It would ask about daily costs such as parking.
