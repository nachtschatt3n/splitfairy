# v1.3.0 candidate — connect an expense to a Wise transaction

Three lanes, deliberately separate so they can be worked at the same time and so one decision cannot
hold the other two hostage.

**N01–05 the link store.** A durable, per-user record that expense X corresponds to Wise transaction Y.
**Q01–04 the reconciliation workbench.** The screen where one person, one trip and one statement window
decide what matches. **R01–04 the Wise connection.** Fetching, the credential question, and deriving a
rate from two amounts.

Gates and evidence in [acceptance](acceptance.md).

## The requirement that shapes everything

Not every Wise transaction becomes an expense. A Wise account holds rent, salary and groceries; only
some of it is trip spending. So this is **reconciliation, not sync**: Wise proposes candidates, the
splitfairy ledger stays authoritative, and the normal outcome for a row is that nothing happens to it.

## Two findings that ruled designs out

**The receipt inbox cannot be reused, though its lifecycle looked like a perfect fit.** `Receipt` has a
`status` that includes `dismissed` and an `expenseId`, which is exactly the shape wanted. But the inbox
is filtered by **status only, never by `authorId`** (`apps/web/src/expenses.tsx:118`), so every trip
member sees every other member's pending receipts, merchant names and thumbnails. And `dismissed` is a
write-only tombstone: three occurrences in the repository, nothing reads it, the row stays in the trip
document forever and `scripts/backup.ts` *requires* its file to still exist. Reusing that pattern would
mean a member's rent and salary rows retained permanently in trip-visible storage behind a status flag.

**Containment has to be structural, not filtered.** `visibleTrip` (`apps/server/src/store.ts:32-36`)
redacts exactly one field of one entity — private gear — and returns the trip object untouched when no
private gear exists. Everything else in the trip document reaches every member. A trip is one JSON
document in one SQLite row, so anything stored *on the trip* is shared by construction.

## The decision the operator made

Links are **durable**. A design where the Wise side never touches the server scored highest on privacy
and won two of three judges, but its only output lives in one browser profile: a reinstall, a second
device or "clear site data" silently erases every connection. A connection that can be lost that way is
not a connection.

So links are server-stored and synced — and the containment problem moves to where it can be solved
structurally rather than wished away.

## What is deliberately not in scope

**Linking never moves money.** A Wise transaction can prove what an expense cost; it can never change
it. The design that let a Wise rate override a posted total was scored `invariants: 0` by one judge and
rejected by all three for the same reason: `sameExpenseSplit` compares `a.total === b.total`
(`packages/domain/src/model.ts:197`), so rewriting a posted total re-runs `allocateExpense` against
today's families and moves a settled balance. See [decision 011](../../architecture/decisions/011-foreign-currency-entry.md).

**No automatic linking.** Bulk actions may only ever *reduce* what gets written — ignoring many rows at
once is fine, because ignoring stores almost nothing. A link is always one row, one person, one click.
