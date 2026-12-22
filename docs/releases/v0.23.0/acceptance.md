# Open acceptance criteria

Lanes N and Q and items R01–R03 ship together when a person can connect an expense to the Wise
transaction that paid for it, that connection survives a reinstall, and no other trip member can tell
that the Wise account exists. The design is
[decision 014](../../architecture/decisions/014-bank-links.md).

N01–05, Q01–04 and R01–03 are built. All gates below pass except **A real header**. It was **not met**: the operator decided on 22 December 2026 to release without it.

| Gate | Evidence |
|---|---|
| Containment, session only, durability on the server, nothing moves, lifecycle, rollback, really deleted, limits | [`tests/wise-links.test.ts`](../../../tests/wise-links.test.ts) |
| The parser refuses, duplicates in a file, suggestions, currencies | [`tests/wise.test.ts`](../../../tests/wise.test.ts) |
| Only linked rows leave the browser, many to many, duplicates on screen, degrades, sign-out in another tab, change of account, late answers, two languages. 375 px and desktop | [`tests/browser/wise.spec.ts`](../../../tests/browser/wise.spec.ts) |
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
- **Rollback.** With links present, v0.19.0, v0.21.0 and v0.22.0 each open the database, edit expenses, among them one paid in pounds, delete a trip, remove a member, and make
  and restore a backup. The right links are gone and the rest are intact when the new version returns.
- **Really deleted.** After a link is removed, its reference is not in the bytes of the next backup. This holds after many random changes and when the link was deleted without `secure_delete`. In the live file, a simple delete leaves no copy either once the write-ahead log is written back, which the running server does not do right after a removal. Not covered are copies left there when SQLite moved rows, volume snapshots of the live file and backups made by a version before v0.23.0.
- **The parser refuses.** Synthetic files for every refusal in the decision, including the Transactions
  export, a German header, a missing, extra or repeated column, a comma amount, 31 February, a sign that
  contradicts the direction, fee rows, a PDF and an XLSX. No message contains a cell value.
- **Sign-out reaches every tab.** Signing out in one tab removes an open statement from the others at once, also when they are offline or cannot reload. A slow reload still ends at the sign-in screen when the server refuses the old page in the meantime.
- **Degrades.** Offline, after an error and after sign-out, the ledger is unaffected and the screen says
  what is unavailable. Existing links need no file. A failed link can be tried again.
- **Limits.** Too large a body, too many parts, and one link too many per trip or account are refused with a code and a German text. Saving waits for its share of memory.
- **Currencies.** A payment in each of the nine currencies of v0.22.0 finds the expense that was paid in it, and no other. The rate of the trip plays no part.
- **Two languages.** Every state of the screen in English and German, at 375 px and on a desktop, with nothing cut off and no axe finding.
- **Late answers.** A refusal or an answer for one person does nothing on the next person’s screen.
- **A real header.** Someone with a Wise account confirms that the first line of a current English CSV
  statement matches the list in the decision. Only that line is compared, and no file enters the
  repository, a log or a review. **Waived by the operator for v0.23.0, not passed.** The first real import is the test.

## What the parser accepts

**No real English export has been compared with this list.** The names come from one public importer. If a real file differs, it is refused and the message names what is missing. It is not read in part.

The first line must have these 23 names, spelled exactly like this, each once, in any order, and no other:

```text
TransferWise ID
Date
Date Time
Amount
Currency
Description
Payment Reference
Running Balance
Exchange From
Exchange To
Exchange Rate
Payer Name
Payee Name
Payee Account Number
Merchant
Card Last Four Digits
Card Holder Full Name
Attachment
Note
Total fees
Exchange To Amount
Transaction Type
Transaction Details Type
```

| Cell | Accepted |
|---|---|
| `Amount` | A minus or nothing, 1 to 11 digits, then nothing or a dot with one or two digits: `-84`, `-84.5`, `-1234.56`. At most 10,000,000,000.00. No comma, thousands separator, plus sign, space or exponent. |
| `Exchange To Amount` | Empty, or the same form. Three digits after the dot are accepted too, and that shop amount is then left out. |
| `Date` | `DD-MM-YYYY`, a real day. |
| `Currency`, `Exchange To` | Three capital letters. `Exchange To` can be empty. |
| `TransferWise ID` | 1 to 64 letters, digits, `_` or `-`. Not starting with `FEE-`. |
| `Transaction Type` | `DEBIT` with a negative amount or `CREDIT` with a positive one. Zero with either; such a row is left out. |
| `Transaction Details Type` | Any text. `CARD`, `TRANSFER`, `DIRECT_DEBIT` and `DEPOSIT` get suggestions. |
| `Description`, `Merchant` | Any text. A description starting with `Wise Charges for:` is a fee row and refuses the file. |
| The other 13 columns | Any text. Not read. |

The file is UTF-8 with commas between cells, at most 5 MB and 20,000 rows.

Use the [test gates](../../testing/strategy.md) and [shared evidence](../integration.md).
