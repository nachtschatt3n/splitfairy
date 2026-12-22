# Open acceptance criteria

- No amount is saved that differs from what was typed or shown, in either language, and no text has two values.
- English output is unchanged apart from what the [plan](plan.md) names: screens, emails, API and MCP texts, CSV.
- The list of unconverted screens is empty, and the check fails when an English text is added to a screen.
- Every German screen and dialog fits a phone 375 px wide: nothing is cut off and no button runs out of its card.
- The language follows the account, offline too, and never reaches the next account on the same device.
- Emails arrive in the language the recipient chose, and names and titles in them stay escaped.
- v0.20.0 opens a database with a stored language, and the choice is still there after upgrading again.
- One word per idea, as in the [glossary](../../engineering/translating.md#words). No label for an action reads as a state.
- Someone outside the project who grew up with German has read the texts on a real phone.
- Type check, unit suite, build and the full Playwright matrix pass in CI on the tagged commit.
- Independent code and security reviews approve the shipped tree.

Local results so far are in [progress](progress.md). They do not close a criterion. Use the [test gates](../../testing/strategy.md).
