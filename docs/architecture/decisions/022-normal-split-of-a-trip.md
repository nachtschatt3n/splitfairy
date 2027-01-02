# 022. The normal split of a trip

**Status** Accepted for [v1.7.0](../../releases/v1.7.0/plan.md) (B26). Approved by the operator on 2 January 2027.

Every new expense started equally between the families. Some groups always share by person, and had to change each expense.

- A trip has an optional `normalSplit`: `families`, `equal` (each person the same) or `shares` (by trip share, a child usually half). Without it, `families` counts, so older trips behave as before.
- The other three options need amounts or percentages for one expense, so a trip cannot start with them.
- Organizers set it in the trip settings or with `update_trip`.
- It only decides where the editor starts, and what `add_expense` uses when no split is named. Each expense stores its own split as before. No saved expense is calculated again.
- A change stands in the history of the trip, and `add_expense` says when it used the setting.
- A review of a receipt notes the normal split it was begun with. Changing the setting does not change an open review. A review from v1.6.0 has no such note and keeps the split between the families.
- v1.6.0 ignores the setting and starts equally between the families. It leaves the setting in the trip when it saves one.
