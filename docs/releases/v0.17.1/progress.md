# B handover

Starting commit 17d7495. Branch feat/b13b-foreign-receipts.

B13b reads a receipt in the currency printed on it. The extraction asks for that currency and uses
one set of rules for every receipt, so printed tax, service charges and automatic gratuity are kept
whenever they are added to the total. The date order follows the receipt. The review screen shows
and checks every amount in the receipt's currency and converts once on confirm, recording what was
actually handed over on the expense.

Changed interfaces: `Receipt` gains an optional `currency`. `convertAmounts` is new in the domain
and handles sets that mix signs; `convertParts` keeps its contract and delegates distribution to it.
`ReceiptDraft` gains `currency` and `rate`, and `restoreDraft` fills both in for drafts saved before
they existed. The server rule on where a foreign reading may be stored now admits receipt-backed
expenses.

Spend is recorded as unavailable; see [metrics](metrics.json). Release SHA and digest pending.
