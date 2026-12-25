# Acceptance criteria

Met, except that the last fix in the [code review](review-summary.md) has no test that fails without it.

- Each fix has a test that fails without it, and holds the step back instead of waiting for a slow machine.
- 100 network interruptions pass, as in the nightly run.
- Type check, unit suite, build and the full Playwright matrix pass in CI on the tagged commit.
- Independent code and security reviews approve the shipped tree.

Use the [test gates](../../testing/strategy.md).
