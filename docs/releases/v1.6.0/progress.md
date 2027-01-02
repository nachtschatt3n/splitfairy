# Progress

Planned, built and released on 2 January 2027 on v1.5.0.

- **D17** One split, divided once and spread over the items, in `spread.ts`. Rules in [decision 021](../../architecture/decisions/021-one-split-for-a-receipt.md). 400 generated receipts compare all six options with a typed expense.
- **D18** The review starts with the split of a typed expense. The suggested meal and "Apply to all" are gone. It shows what each family pays.
- **D19** The split and the items can be changed on a saved expense. Lines from before this version stay as recorded until then.
- **D20** All six options work in another currency.

Older tests that expected a suggested meal, a question for each item, or shares by person for "everyone" now state the new rule.
