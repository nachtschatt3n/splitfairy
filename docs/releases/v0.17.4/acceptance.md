# Acceptance

- Reopening works on a personal device and never on a shared one; an explicit `/trips` survives a reload; revoked, missing and other-account trips are never reopened.
- Automatic reloads are bounded, including when two servers disagree and when session storage is unavailable.
- The account control is reachable by keyboard, 44px high and contained at 320px.
- The same amount reads the same on screen and in a reminder email.
- The record-checker suite passes in a tagged, a tagless shallow, a branchless and a main checkout.
- Type check, unit suite, build and the full Playwright matrix pass in CI on the tagged commit.
- Independent code and security reviews approve the shipped tree.

Not covered: a physical phone, an installed home-screen app, and an update between two genuinely different builds. The newer version is simulated in every update test.
