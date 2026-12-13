# Accounting

The server validates integer EUR cents, matches payer and split totals to the expense, and calculates allocations before writing the expense. A line can have multiple splits. Weighted splitting distributes the leftover cents deterministically using largest remainders. Expense inputs support signed amounts for refunds, fixed person or family amounts and weighted amounts.

Planned currency support treats EUR and USD as distinct trip settings with the same integer-cent representation. Existing trips default to EUR. The setting is locked once financial records exist, and Splitfairy does no currency conversion. See [decision 002](decisions/002-integer-cents.md).

Historical family amounts come from allocations persisted on the expense. Editing an expense saves the prior version in `expense_revisions`; unrelated changes to participants or events leave persisted allocations intact. A voided or draft expense is excluded from settlement. For each family, the balance is amounts paid minus allocated costs plus outgoing repayments minus incoming repayments. Balances sum to zero. Settlement searches for an optimal transfer count for up to 15 nonzero wallets. For larger groups or when the search exhausts its budget, it returns a plan marked heuristic.

Changes to cent handling, validation or revision history should be exercised with exact reconciliation, negative amounts, multiple payers and old persisted expenses. See [accounting logic](../../packages/domain/src/accounting.ts) and [accounting tests](../../tests/accounting.test.ts).
