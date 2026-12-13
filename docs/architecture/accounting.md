# Accounting

The server validates integer cents, matches payer and split totals to each expense, and calculates allocations before writing the expense. A line can have multiple splits. Weighted splitting distributes leftover cents using exact decimal remainders, with input order breaking ties. Expenses support signed refunds, fixed person or family amounts and weighted amounts.

Each trip uses EUR or USD, selected at creation and fixed for the life of the trip. Existing trips with no saved currency use EUR. Reports, receipts and repayments use the trip’s currency. See [decision 002](decisions/002-integer-cents.md).

Historical family amounts come from allocations persisted on the expense. Metadata and payer-only edits preserve existing allocations. Changes to a split or total are validated against the new allocation and previewed in the browser. The prior expense version is saved in `expense_revisions` and available from the expense detail view to members with access to the trip.

A missing posted allocation blocks statements, repayment and archiving. An organizer can save unchanged amounts, payers and split to recover missing shares from the immediately preceding matching posted revision. Inspect the history and retain a backup first. If verification fails, stop and compare a known-good backup. Never reconstruct old shares from current family membership.

A stay and its booking cost use one command and one database transaction. The server checks both versions and the author's permission. Clearing a linked cost voids the expense and unlinks it. Unchanged retries reuse the mutation ID. Posted and void expenses cannot return to draft. Repayment mutation evidence survives normal retry-history pruning.

Balances include posted expenses and recorded repayments. Each family’s balance is amounts paid minus allocated costs plus outgoing repayments minus incoming repayments. Balances sum to zero. Settlement searches for an optimal transfer count for up to 15 nonzero wallets. For larger groups, aggregate balances above the per-entry limit or when the search exhausts its budget, it returns a labelled simplified plan. Aggregate balances may exceed the single-entry limit. Each suggested payment fits within 100,000,000 cents. Invalid balances block settlement. The app identifies provisional balances when it knows about pending work or unreviewed receipts. Other offline devices may still have unsynced changes.

Financial reports become available to trip members after the app reconciles the ledger and clears known pending work. CSV exports and printable family statements include posted expenses and repayments. CSV amounts use integer cents with a separate currency column. See [accounting logic](../../packages/domain/src/accounting.ts) and [financial property tests](../../tests/financial-properties.test.ts).
