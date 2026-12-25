# Progress

Released on 24 December 2026, see [metrics](metrics.json). Built and reviewed on 23 and 24 December. Approved at pre-squash commit `c111f03`. See the [code review](review-summary.md) and the [security review](security-summary.md).

To know when changing it:

- `useBackToClose` in `apps/web/src/common.tsx` gives each open window a history entry. While the step of a closed one is on its way, the entry of the next window and new addresses wait for it.
- A waiting address is worked out when it is written, not when it was asked for.
- `tests/browser/sheet-back.spec.ts` holds the step until the test lets it land. Use that for anything that depends on it.
