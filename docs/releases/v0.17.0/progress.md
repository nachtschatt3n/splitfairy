# A and B handover

1d7d873, a73945b, 84fbb86, 0806ba7 and 0b2f6ba cover explicit membership, historical splits, decimal weights and USD.

No release SHA or digest has been selected. Shared implementation usage appears in the [integration record](../integration.md).

## B13a foreign-currency entry and re-statement

Release v0.17.0, feature B13a, lane B, owner builder, agent model Claude Opus 5. Start `e386a9e`, end `547d1aa` on `feat/b13a-foreign-currency-expenses`, proposed in pull request 86 against `main`.

**Objective.** A trip's currency is fixed at creation and the server refuses to change it, so amounts paid abroad were being typed into a trip in the wrong currency and silently stored as the trip's own. Let an expense carry what was actually handed over, without turning the ledger into a mixed-currency one.

**Decisions.** Convert once at entry rather than at roll-up, so every cent-exactness invariant in `accounting.ts` is untouched and no stored balance is reinterpreted; recorded as [decision 011](../../architecture/decisions/011-foreign-currency-entry.md), amending 002. The rate is the group's agreed figure, set per trip and overridable per expense, and is recorded on the expense so correcting it later cannot move a settled balance. The currency of a saved expense is editable, because an amount entered in the wrong currency is a reporting mistake rather than a different expense; the previous reading stays in the revision history. A foreign currency without a usable rate is an error, never a fallback to the trip currency.

**Changed interfaces.** `Expense` gains optional `entryCurrency`, `entryTotal` and `entryRate`, validated together and against `total`; `Trip` gains optional `foreignRate`. The domain exports `rate`, `RATE_PLACES`, `convertCents`, `convertParts` and `isoDate`; `expenseSchema` is now refined, so `.shape` is no longer available on it. MCP `add_expense` accepts `amount_usd` as well as `amount_eur`, and `update_trip` accepts `foreign_rate`. Documentation updated: decision 011 and its index, `architecture/accounting.md`, `architecture/domain-model.md`, the Splitfairy skill and the README.

**Commands and results.** `npm run typecheck` pass. `npx vitest run tests/foreign-currency.test.ts` 23 pass. Focused suites mcp, api, store, accounting, financial-properties and offline-queue 106 pass. `npm test` 249 pass with 15 failures confined to analytics, backup-consistency, metrics, release-gate and restore; the same 15 fail identically on clean `main`, so they are local environment gaps (`flock` and GNU `sha256sum` absent on macOS), not regressions. `npm run build` pass. `npm run docs:check` and `npm run agents:check` pass across 129 documents. Acceptance ran over HTTP against the built server: 79.50 re-stated from the trip currency to 79.50 USD at 0.92 stored 7314 cents recorded as 7950 USD, allocations 3657 and 3657 summing to 7314, balances 3657 and -3657 summing to zero with one optimal transfer, switching back restored 7950 and dropped the entry fields, and both the converted-amount and same-currency refusals fired without storing anything.

**Outstanding failures.** `npm run test:e2e` did not run locally: the cached Playwright browsers are build 1243 while the lockfile requires 1248, so Chromium is absent. Continuous integration runs the suite on pull request 86. `npm run engineering:preflight` reports `docker unavailable` and `flock unavailable`, which gates image build and release rather than code work. No browser was available to exercise the forms visually, so the React state for the currency picker is covered only through the extracted `readEntry` rule and the server-side acceptance run.

**Follow-up dependencies.** Receipt scanning still reads amounts as the trip currency, so "B13 including US receipts" remains open. The unmerged localization line on `test` touches all seven code files this branch touches, so whichever merges second needs a real conflict resolution. Release still needs a selected SHA and digest, independent code and security reviews, and the protected release record.

**Spend.** No original estimate was recorded for B13a before implementation, so there is no revised comparison; `estimates.json` carries B13 as one day, six hours and 250,000 tokens on top of the lane baseline. Elapsed and measured tokens unavailable: this work ran in an interactive session without per-feature token accounting, and the figure is not reconstructable after the fact.

**Next owner and first step.** Coordinator, for integration and release. First reproduction step: on a trip whose currency is EUR, set a rate under trip settings, add an expense with "Paid in" set to USD, then open it, press Edit and switch "Paid in" back to EUR; the ledger total must follow each switch and the expense history must keep both readings.
