# Acceptance

- With no trip rate, a new or changed foreign amount is refused over REST, as a stay's booking cost, on receipt confirmation, through both MCP write tools and on offline replay.
- A recorded foreign expense keeps its amount, rate, total and shares through an unrelated edit, a void and a restore.
- Returning to the recorded currency without a rate restores the recorded amount, the trip's own currency included.
- An offline expense refused for want of a rate stays on the device with the reason, and goes through unchanged after a rate is set.
- A receipt draft saved without a rate takes the one set later.
- A dollar receipt on a euro trip is prefilled, shown converted and posted to the cent, and its currency can be corrected both ways.
- Type check, unit suite, build and the full Playwright matrix pass in CI on the tagged commit.
- Independent code and security reviews approve the shipped tree.

**Not done: acceptance on two real devices.** Family visibility after contact changes, shared-browser sign-out and revoked offline clients have not been exercised on two physical devices. That gap belongs to A09–12 and C01–08 and stays open.
