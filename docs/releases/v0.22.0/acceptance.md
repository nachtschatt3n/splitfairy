# Open acceptance criteria

- A trip settles in EUR or USD only, a foreign amount is converted once at its saved rate, and no posted total or balance moves when a rate changes.
- A currency without a rate takes no new amount, in the app, over the API and through an assistant.
- v0.21.0 opens and edits a database with the new fields. No total or balance moves, the rates survive, and an expense edited there keeps what was paid in its history only.
- Everything on the account page works where it worked before, and the old places keep it or lead there.
- The account page works by link, reload, back and forward, from inside a trip and without a connection on a personal device.
- No other account's name, email, tokens or trips appear on the page after signing out, an expired session or a change of account.
- An update never removes a token that is shown once or a name that is not saved.
- Every text is there in English and German. At 375 px and on a desktop nothing is cut off, and every control has a name for a screen reader and can be reached by keyboard.
- Type check, unit suite, build and the full Playwright matrix pass in CI on the tagged commit.
- Independent code and security reviews approve the shipped tree.

Local results so far are in [progress](progress.md). They do not close a criterion. Use the [test gates](../../testing/strategy.md).
