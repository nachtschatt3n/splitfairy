# v1.4.0 candidate: an exchange rate from Wise

B22. Builds on v1.3.1. The operator approved Wise as the source on 26 December 2026. The rules are in [decision 019](../../architecture/decisions/019-exchange-rate-from-wise.md), the gates in the [acceptance](acceptance.md).

- Beside each rate field, in the trip settings, on a new expense and on the cost of a stay, a button gets today's rate from Wise.
- The app shows the rate and its time. The field changes only when somebody takes it.
- When Wise gives none, the app says so and the typed rate stays.
- No key, no account, no table and no migration. Nothing about the trip or the person goes out.

**Not in this release:** fetching transactions (R04), the rate of a past day, and a rate for a receipt or an expense that is being edited.
