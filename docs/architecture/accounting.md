# Accounting

The server validates integer cents, matches payer and split totals to each expense, and calculates allocations before writing the expense. A line can have multiple splits. Weighted splitting distributes leftover cents using exact decimal remainders, with input order breaking ties. Expenses support signed refunds, fixed person or family amounts and weighted amounts.

Each trip uses EUR or USD, selected at creation and fixed for the life of the trip. Existing trips with no saved currency use EUR. Reports, receipts and repayments use the trip’s currency. See [decision 002](decisions/002-integer-cents.md).

Historical family amounts come from allocations persisted on the expense. Metadata and payer-only edits preserve existing allocations. Changes to a split or total are validated against the new allocation and previewed in the browser. The prior expense version is saved in `expense_revisions` and available from the expense detail view to members with access to the trip.

Balances include posted expenses and recorded repayments. Each family’s balance is amounts paid minus allocated costs plus outgoing repayments minus incoming repayments. Balances sum to zero. Settlement searches for an optimal transfer count for up to 15 nonzero wallets. For larger groups or when the search exhausts its budget, it returns a labelled simplified plan. Invalid balances block settlement. The app identifies provisional balances when it knows about pending work or unreviewed receipts. Other offline devices may still have unsynced changes.

Financial reports become available to trip members after the app reconciles the ledger and clears known pending work. CSV exports and printable family statements include posted expenses and repayments. CSV amounts use integer cents with a separate currency column. See [accounting logic](../../packages/domain/src/accounting.ts) and [financial property tests](../../tests/financial-properties.test.ts).
