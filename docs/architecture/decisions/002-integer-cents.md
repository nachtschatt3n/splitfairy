# 002. Integer cents and one currency per trip

**Status** Implemented.

Store signed integer cents, reconcile all totals on the server and persist allocations. Support EUR and USD with one explicit currency per trip and EUR as the default for existing data. Fix the trip currency at creation. Apply the trip currency to entry, display, receipt review, settlement and interfaces. Mixed-currency ledgers are outside scope. Entering an expense in the other currency, converted once on save, is permitted by [011](011-foreign-currency-entry.md); the ledger stays single-currency.
