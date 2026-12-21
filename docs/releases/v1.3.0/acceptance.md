# Open acceptance criteria

Lane N, Q and R ship together when a person can connect an expense to the Wise transaction that paid
for it, that connection survives a reinstall, and no other trip member can tell that the Wise account
exists.

Gates:

- **Containment, proved not asserted.** A test with two families in one trip: family A links an expense
  to a Wise transaction; family B fetches the trip, the SSE stream, every export and a restored backup,
  and none of them contains the transaction id, the amounts, the merchant or the fact that a link
  exists. This gate blocks the others, because it is the one that cannot be retrofitted.
- **Durability.** A link made in one browser is present in another after sign-in, and survives
  `clear site data`, a restore from backup and a trip-document rewrite.
- **Nothing moves.** A property test: linking or unlinking any expense leaves `total`, `payers`,
  `lines`, `allocations` and every family balance byte-identical. Linking is an annotation.
- **The normal outcome is nothing.** Ignoring a row stores no amount, no date and no merchant — only a
  one-way fingerprint — and a re-fetch does not re-nag about it.
- **Many to many.** One transfer covering three expenses, and three transfers covering one expense, are
  the same mechanism and both work.
- **Lifecycle.** Deleting a trip clears link rows for **every** user, not just the caller. Revoking a
  membership clears that user's rows for that trip. Both verified against the real delete path.
- **Degrades.** With Wise unreachable, an expired token or no credential at all, every existing link
  still renders and the ledger is unaffected; only new matching is unavailable, and it says so.

Use the [test gates](../../testing/strategy.md) and [shared evidence](../integration.md).
