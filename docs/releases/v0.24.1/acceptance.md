# Acceptance criteria

Met, except that one correction has no such test: the count of refused and waiting work in a trip that has both, see the [code review](review-summary.md).

- Each fix has a test that fails without it.
- No acknowledged save is lost, none is sent twice, and nothing of one account shows in another, with requests that never answer, with lost replies and after signing in again.
- Another person's change is never overwritten by a setting that was changed offline.
- Balances and totals of existing trips do not change with the update.
- v0.21.0 to v0.24.0 open, edit, back up and restore a database written by this version.
- Every new text exists in English and German.
- Type check, unit suite, build and the full Playwright matrix pass in CI on the tagged commit.
- Independent code and security reviews approve the shipped tree.

Use the [test gates](../../testing/strategy.md).
