# 002. Integer cents and one currency per trip

**Status** Integer EUR cents are implemented. The per-trip currency choice is planned.

Store signed integer cents, reconcile all totals on the server and persist allocations. Support EUR and USD with one explicit currency per trip and EUR as the default for existing data. Lock the trip currency once financial records exist. Apply the trip currency to entry, display, receipt review, settlement and interfaces. Currency conversion and mixed-currency ledgers are outside scope.
