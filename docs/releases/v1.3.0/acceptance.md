# Open acceptance criteria

Lanes N and Q and items R01–R03 ship together when a person can connect an expense to the Wise
transaction that paid for it, that connection survives a reinstall, and no other trip member can tell
that the Wise account exists. The design is
[decision 013](../../architecture/decisions/013-bank-links.md).

N01–05, Q01–04 and R01–03 are built. All gates below pass except **A real header**, which needs a person with a Wise account.

| Gate | Evidence |
|---|---|
| Containment, session only, durability on the server, nothing moves, lifecycle, rollback, really deleted | [`tests/wise-links.test.ts`](../../../tests/wise-links.test.ts) |
| The parser refuses, duplicates in a file, suggestions | [`tests/wise.test.ts`](../../../tests/wise.test.ts) |
| Only linked rows leave the browser, many to many, duplicates on screen, degrades, sign-out in another tab, change of account. 375 px and desktop | [`tests/browser/wise.spec.ts`](../../../tests/browser/wise.spec.ts) |
| A second browser, a second family, and sign-out reaching an offline tab, on the real server | [`tests/e2e/wise.spec.ts`](../../../tests/e2e/wise.spec.ts), run in Chromium only |

Gates:

- **Containment, proved not asserted.** Two families in one trip: family A links an expense. Family B, as
  organizer, fetches the trip, revisions, settlement, trip list, ledger CSV and every MCP tool, before and
  after. All answers are byte-identical and none contains the reference, date, amount or the fact that a
  link exists. B's event stream stays silent. B gets nothing from A's link ID. The same holds on a server
  restored from a backup. The backup file itself contains the links. This gate blocks the others, because
  it is the one that cannot be retrofitted.
- **Session only.** A personal access token and MCP get a 401 on all three routes. A request with another
  account in `X-Splitfairy-Account` gets a 401.
- **Durability.** A link made in one browser is present in another after sign-in, and survives
  `clear site data`, a restore from backup and a trip-document rewrite.
- **Nothing moves.** A property test: linking or unlinking any expense leaves the stored trip document
  byte-identical, and with it `total`, `payers`, `lines`, `allocations` and every family balance.
- **Only linked rows leave the browser.** With a file open, a browser test records every request while rows
  are hidden, searched and linked. Only linked rows appear, with exactly the four transaction fields.
  Nothing from the file is in IndexedDB, `localStorage` or `sessionStorage`. This replaces the earlier gate
  for a stored fingerprint of ignored rows.
- **Many to many.** One transfer covering three expenses, and three transfers covering one expense, both
  work.
- **Duplicates.** Overlapping exports show linked rows as linked. Linking a pair twice, or two requests at
  once, leaves one link. Two bookings under one reference stay separate. Two rows with all four values
  equal say so.
- **Lifecycle.** Deleting a trip clears link rows for **every** user, not just the caller. Removing a
  member clears that user's rows for that trip and no others, and a new invitation does not bring them
  back. Both verified against the real delete path. A void expense keeps its link and frees the row.
- **Rollback.** With links present, v0.19.0 opens the database, deletes a trip, removes a member, and makes
  and restores a backup. The right links are gone and the rest are intact when the new version returns.
- **Really deleted.** After a link is removed, its reference is not in the bytes of the next backup. This holds after many random changes and when the link was deleted without `secure_delete`. In the live file, a simple delete leaves no copy either. Not covered are copies left there when SQLite moved rows, volume snapshots of the live file and backups made by v0.19.0.
- **The parser refuses.** Synthetic files for every refusal in the decision, including the Transactions
  export, a German header, a missing, extra or repeated column, a comma amount, 31 February, a sign that
  contradicts the direction, fee rows, a PDF and an XLSX. No message contains a cell value.
- **Sign-out reaches every tab.** Signing out in one tab removes an open statement from the others at once, also when they are offline or cannot reload. A slow reload still ends at the sign-in screen when the server refuses the old page in the meantime.
- **Degrades.** Offline, after an error and after sign-out, the ledger is unaffected and the screen says
  what is unavailable. Existing links need no file. A failed link can be tried again.
- **A real header.** Someone with a Wise account confirms that the first line of a current English CSV
  statement matches the list in the decision. Only that line is compared, and no file enters the
  repository, a log or a review.

Use the [test gates](../../testing/strategy.md) and [shared evidence](../integration.md).
