# v0.23.0 candidate: connect an expense to a Wise transaction

Builds on v0.22.0. It was planned as v1.3.0 first. The design is [decision 014](../../architecture/decisions/014-bank-links.md). Gates and evidence are in
[acceptance](acceptance.md). N01–05, Q01–04 and R01–03 are built and [reviewed](review-summary.md).

| ID | Item |
|---|---|
| N01 | The `wise_links` table, tied to the membership so that SQLite removes links with it. `secure_delete` on. |
| N02 | Read, save and remove one's own links. Browser session only, no change event. |
| N03 | Tests with v0.19.0, v0.21.0 and v0.22.0: open, edit, delete, back up and restore a database with links. |
| N04 | The two-family containment test. |
| N05 | Privacy, permissions and API pages. |
| Q01 | The sheet and its card on the Settle tab, with the links already made. |
| Q02 | Suggestions: exact amounts in every currency an expense can be paid in, close dates, never applied by themselves. |
| Q03 | Link and unlink one at a time, many to many. Hide a row until the screen closes. |
| Q04 | Offline, failed and signed-out states. Keyboard, screen reader and phone checks. |
| R01 | Read a Wise statement CSV in the browser. |
| R02 | Refuse any other file, with a reason that names the missing columns and no cell content. |
| R03 | Show the charged amount beside the amount in the shop's currency. No rate is calculated. |
| R04 | Fetch from Wise. **Not in this plan: it needs the operator's decision on a credential.** |

Every text, refusal, amount and date is in English and German.

Order: N01–N04, then R01–R03 and Q02, which are pure functions, then the screen. N05 goes with the code.

## The requirement that shapes everything

Not every Wise transaction becomes an expense. A Wise account holds rent, salary and groceries; only
some of it is trip spending. So this is **reconciliation, not sync**: Wise proposes candidates, the
splitfairy ledger stays authoritative, and the normal outcome for a row is that nothing happens to it.

## Two findings that ruled designs out

**The receipt inbox cannot be reused, though its lifecycle looked like a perfect fit.** `Receipt` has a
`status` that includes `dismissed` and an `expenseId`, which is exactly the shape wanted. But the inbox
is filtered by **status only, never by `authorId`** (`apps/web/src/expenses.tsx`), so every trip
member sees every other member's pending receipts, merchant names and thumbnails. And `dismissed` is a
write-only tombstone: no code reads it back, the row stays in the trip
document forever and `scripts/backup.ts` *requires* its file to still exist. Reusing that pattern would
mean a member's rent and salary rows retained permanently in trip-visible storage behind a status flag.

**Containment has to be structural, not filtered.** `visibleTrip` (`apps/server/src/store.ts`)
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
(`packages/domain/src/model.ts`), so rewriting a posted total re-runs `allocateExpense` against
today's families and moves a settled balance. See [decision 011](../../architecture/decisions/011-foreign-currency-entry.md).

**No automatic linking.** A link is always one row, one person, one click. No action links several rows.

**No memory of ignored rows.** An earlier version of this plan stored a one-way fingerprint for each. A
hash of a transaction number can be reversed by trying them all, and a key stored in the same database
does not prevent that. Only linked rows leave the browser. The cost is that a hidden row shows again when
the file is picked again.

**No Wise token, login or call.** The person exports a file and picks it.
