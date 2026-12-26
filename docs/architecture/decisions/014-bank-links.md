# 014. Links between expenses and Wise transactions

**Status** Accepted, released in v0.23.0. It covers the link store (lane N), the matching screen (lane Q) and reading a statement file (lane R without a credential). Fetching from Wise is in [decision 020](020-fetching-from-wise.md).

A link says: my Wise transaction paid for this expense. It is a private note. It never changes an expense, total, rate or balance.

## Where links live

Links get one new table. Nothing about them goes into the trip document, because every member receives that document.

```sql
CREATE TABLE IF NOT EXISTS wise_links(
 id TEXT PRIMARY KEY, trip_id TEXT NOT NULL, email TEXT NOT NULL, expense_id TEXT NOT NULL,
 reference TEXT NOT NULL, date TEXT NOT NULL, amount INTEGER NOT NULL, currency TEXT NOT NULL,
 UNIQUE(email,trip_id,expense_id,reference,date,amount,currency),
 FOREIGN KEY(trip_id,email) REFERENCES memberships(trip_id,email) ON UPDATE CASCADE ON DELETE CASCADE);
```

The foreign key ties a link to its owner's membership. Deleting a trip or removing a member already deletes memberships, so SQLite deletes the links in the same transaction and no deletion code has to remember this table. The rule is stored in the database file, so older versions follow it too after a rollback. `email` is how memberships identify an account, and one address belongs to one account.

A trial with the code of v0.19.0, v0.21.0 and the v0.22.0 candidate on a database holding this table passed: each opened the database, edited expenses, removed a member, deleted a trip, and made and restored a backup. Exactly the right links were gone each time. [`tests/wise-links.test.ts`](../../../tests/wise-links.test.ts) repeats it with the code from the tags. v0.22.0 has no tag yet, so the test names its approved commit until there is one.

### What a link keeps

| Field | Why a second device needs it |
| --- | --- |
| Trip and expense ID | To show the link at the right expense. |
| `reference`, the ID Wise gives the transaction | To find it in Wise and recognize it in another export. |
| `date`, the day in the statement | To find it in Wise. One reference can cover several bookings. |
| `amount` and `currency` | To see what was really charged, and to tell bookings under one reference apart. |

The amount is a signed whole number of hundredths of the statement currency, which can be a currency the trip does not know. It never enters ledger arithmetic.

Not kept: merchant, description, time of day, balance, names, account and card numbers, notes, payment reference, category, fees, the amount in the shop's currency, the file name and the time of linking. The expense already has a title and the amount the group agreed on. Wise has the rest.

## Routes

All three routes are under `/api/v1/me`, because a link belongs to a person and not to a trip.

| Route | Contract |
| --- | --- |
| `GET /me/wise-links` | All links of the caller, in all their trips. |
| `POST /me/wise-links` | Saves one link: `tripId`, `expenseId`, `reference`, `date`, `amount`, `currency`. A repeat returns the existing link. |
| `DELETE /me/wise-links/:id` | Removes the caller's link. The answer is the same whether or not the ID exists. |

- They accept only the browser session. A personal access token gets a 401, so assistants and MCP cannot read or write links. MCP gets no tool for them.
- Any current member may link, including a viewer and on an archived trip, because a link changes nothing the group owns. This is also why the routes are not under `/trips/:tripId`, where every write needs an editing role. A member who becomes a viewer can still remove their links.
- A new link needs membership and a posted expense on that trip, checked in the same transaction as the insert.
- The body is strict: one link, no other fields. `reference` is 1 to 64 letters, digits, `_` or `-`. `date` is a calendar day. `amount` is a nonzero whole number up to 10^12 either way. `currency` is three capital letters. An account can have 2,000 links per trip and 20,000 in all.
- A body is at most 2 KB, with the same limit on its parts as other uploads. Reading the list, and saving a link, which reads the trip, wait for a share of memory like the answers with a trip do.
- A refusal has a code and a German text: `LINK_INVALID`, `LINK_EXPENSE`, `LINKS_LIMIT` and `LINKS_TOTAL`. The codes do not name Wise, so nothing in an answer or a log line of theirs does.
- Saving or removing a link sends no change event and writes no trip version, activity, audit, usage count or log line. Each of those would tell someone else that a link exists.
- The browser sends `X-Splitfairy-Account` with every call, so a request from an old tab cannot land on another account.

## Ignored transactions

The server remembers nothing about them. The browser sends only the rows a person links.

A plain hash can be reversed by trying every transaction number. A random key per user would be stored in the same database and the same backups as the hashes, so whoever holds a copy could still reverse them. A key kept elsewhere would add a secret that a restore can lose. In return the user would save some scrolling: they pick a file by hand a few times per trip, and the screen opens on the trip's dates.

**Hide** therefore lasts until the screen closes. A hidden row appears again when the file is picked again. If transactions are ever fetched automatically, this question has to be decided again.

## Reading the file

The file is read in the browser and never uploaded or stored on the device. Only these columns are read: ID, date, amount, currency, description, merchant, exchange target and its amount, and the two type columns. The parser does not return any other column. Rows are dropped when the screen closes.

### What is known about the format

| Fact | Basis |
| --- | --- |
| Statements can be CSV, for at most 365 days, in a chosen currency and language. | [Wise help](https://wise.com/help/articles/2736049) |
| The Transactions page has a separate CSV export of the filtered list. | [Wise help](https://wise.com/help/articles/2489458) |
| In the API, a transaction has a reference such as `CARD-249281`. Debits are negative. Fees can be separate lines. The transaction types are listed. | [Wise API](https://docs.wise.com/api-reference/balance-statement/balancestatementget.md) |
| **Wise does not document the CSV columns.** | Both help pages and the API page |
| The 23 columns below | Seen in one [importer](https://github.com/Xm798/bean-sieve/blob/master/src/bean_sieve/providers/banks/debit/wise.py). Others read some of the same names. |
| Dates are `DD-MM-YYYY`. | Several importers |
| Fee rows have `FEE-` before the ID. | The same importer. An [older one](https://sources.debian.org/src/ledger-autosync/1.2.0-1/examples/plugins/wise.py) finds them by the text `Wise Charges for:`. |
| One ID can appear on several rows, such as a payment charged in parts. | [One importer](https://github.com/jpechaves/tally/pull/38) |

```text
TransferWise ID, Date, Date Time, Amount, Currency, Description, Payment Reference, Running Balance,
Exchange From, Exchange To, Exchange Rate, Payer Name, Payee Name, Payee Account Number, Merchant,
Card Last Four Digits, Card Holder Full Name, Attachment, Note, Total fees, Exchange To Amount,
Transaction Type, Transaction Details Type
```

Assumed, not confirmed:

- a personal account gets these columns today, with English names when the statement language is English
- the CSV ID is the reference in the API, and the type values are the ones the API lists
- ID, date, amount and currency stay the same when the same period is exported again
- without separate fee lines, `Amount` includes the fee
- `Exchange To Amount` on a card payment is the amount in the shop's currency

**Before release, someone with a Wise account must compare the first line of a real export with this list.** That line contains no bank data. The operator waived this for v0.23.0 on 22 December 2026. No real file has been used for this design. Wrong assumptions about the exchange amount cost a suggestion, and unstable values cost duplicate detection. Neither can move money.

### What is refused

The whole file is refused, with a reason and a line number but never the content of a cell, when:

- it is over 5 MB or 20,000 rows, or is not UTF-8 text (PDF, XLSX and ZIP get their own message)
- the column names are not exactly these 23, each once, in any order. The message names the columns that are missing or repeated and counts the unknown ones, but does not repeat a name from the file. The Transactions export and other languages get a message on how to export the right file: Statements, CSV, English, fees not shown separately.
- a row has a different number of cells, or a quote is never closed
- a date is not a real `DD-MM-YYYY` day, or an amount is not plain digits with a dot and at most two decimals. A comma is refused, because it can mean two things. One exception: an `Exchange To Amount` with exactly three decimals, as a currency such as KWD could have, does not refuse the file. That row is read without a shop amount and gets no suggestion from it.
- a currency or ID does not fit the rules of the route
- the direction is not `DEBIT` or `CREDIT`, or contradicts the sign
- it contains separate fee rows. The same payment would then have another amount than in a normal export and would not be recognized.

Rows about the user's own money are counted but not listed: conversions, money added, movements between balances, interest, adjustments, account charges, investments, cashback and card orders. So are rows of zero. Suggestions are only made for the types `CARD`, `TRANSFER`, `DIRECT_DEBIT` and `DEPOSIT`. Any other type is shown without one.

## The matching screen

The screen is one new file, `apps/web/src/wise.tsx`, with its text in English and German in `i18n/wise.tsx`. Amounts and dates follow the language. A card on the Settle tab opens it as a sheet, so that tab changes by one import and one line and the router does not change. The card also shows while the trip is offline or has unsent changes.

1. **Linked** lists the user's links in this trip, with **Unlink**. It needs no file, so a second device shows it after sign-in. A void or missing expense is marked.
2. **Choose a file** explains the export and says that the file stays on the device.
3. **To match** lists rows from 14 days before the trip to 14 days after, with a switch for all dates. A row offers a suggested expense or a list to pick from. Each link takes one click. There is no button that links several rows. Rows with a suggestion are listed. The others wait behind **Show other transactions**, so ignoring them takes no action and rent or salary is not on screen by default.

A suggestion needs the same amount, currency and direction, and dates at most five days apart. The row's charged amount and shop-currency amount are compared with the expense total, the amount that was paid in any [currency](015-more-currencies.md), and the part the user's own family paid. Each is compared in the currency it is stated in. The rate of the trip plays no part. If a participant has the user's email, only expenses that family paid are suggested. Expenses the user already linked are not suggested again. All other posted expenses can still be picked. Nothing is linked by choosing an expense, only by **Link**. Both amounts are shown when the file has them. The amount paid stands in brackets after the ledger amount. No rate is calculated, offered or saved.

An open expense shows its owner's links: "Linked to your Wise transaction", the amount and the date. It asks for the caller's own links when the expense opens, so nobody else's answer contains one. Nothing is shown when the links cannot be loaded.

Matching and parsing are pure functions in `packages/domain/src/wise.ts`.

### Duplicates

Reference, date, amount and currency together identify a transaction.

- **Overlapping exports, or the same file again:** the row appears as already linked.
- **Linking the same pair twice, or a retry after a timeout:** one link.
- **Several expenses for one transaction, or the reverse:** separate links. A linked row can be linked to another expense.
- **Already linked in another trip:** the row says so and can still be linked.
- **Same reference with another date or amount:** a separate row with a note that another booking of this payment is linked. Rows are never added up.
- **Two rows with all four values equal:** one row that says how often it appears in the file.

## What happens when

| Event | Result |
| --- | --- |
| Trip deleted | Links of every member are deleted. Trips with money in them can only be archived. |
| Trip archived | Links stay and can still be changed. |
| Member removed | That person's links in that trip are deleted. They do not return with a new invitation. The organizer is not told that there were any. |
| Role changed | Nothing. |
| Expense edited | The link stays. The screen shows the current amount beside the charged one. |
| Expense voided | The link stays, marked. It no longer counts as matched, so the row is offered for the replacement. Restoring the expense makes it count again. |
| Two expenses answered as one payment | From v0.24.0 the link moves to the expense that is kept, in the same transaction ([decision 016](016-expenses-entered-twice.md)). Nobody is told. |
| Expense deleted | Not possible in the app. If one is missing, the link stays visible to its owner and can be removed. |
| Offline | Links are not cached on the device. The screen says it needs a connection. Linking is not queued. A failed link leaves the row as it was, and trying again is safe. |
| Session ended | The screen closes and drops the file's rows. Signing out in one tab clears the other tabs of that browser at once, also when they are offline. |
| Another account signs in | Both the screen and the note on an expense start over, and a late answer for the previous account is dropped. |
| Ledger CSV, printed statement | Contain no links. |
| Account export | There is none today. The account page of v0.22.0 did not add one. When something does, it must include `GET /me/wise-links`. |
| Account deletion | There is none today. Deleting the memberships deletes the links. |

### Backup and restore

Links are in the database, so every backup has them and a restore brings them back with the memberships. A link removed after the backup returns too, and one made after it is lost.

Someone who runs the server or holds a backup can read the links. The app cannot prevent that. The [privacy page](../../security/privacy.md) says so. Other members see nothing, also not on a restored server.

SQLite leaves deleted rows in the file. Two measures deal with that:

- **The live file:** the store sets `PRAGMA secure_delete=ON`, and so does the script that revokes old memberships. This is not complete. When SQLite moves rows between pages, a copy of a row can stay in unused space and is no longer found when the row is deleted. In a randomized trial, about one in twenty databases kept a few deleted references. The removed row also stays in the write-ahead log beside the database file until SQLite writes over it, which can take long on a quiet server.
- **The backup:** it is written with `VACUUM INTO`, which writes the current rows into a new file. Free space is not copied, so nothing deleted gets into a new backup, whatever the live file still holds. `VACUUM` on a finished copy would also work, but it needs a temporary file as large as the database outside the backup folder, which fails on a read-only root, and it can renumber row IDs, which the membership review compares.

Someone with access to the live file, or to a volume snapshot of it, can still find such leftovers. Older backups keep deleted links until they expire. Versions before v0.23.0 have neither measure: what is deleted during a rollback can stay in the live file and in the backups they make. The first backup by the new version is clean again.

## Rejected

- **A field on the expense, or the receipt inbox.** Every member would receive it.
- **Links only in the browser.** They would be lost with the browser data. The operator decided that links are durable.
- **Clean-up code in each deletion path.** An older version would not run it, and a later path could forget it.
- **Uploading the file for the server to read.** The server would receive rent and salary to keep a few rows.
- **Guessing unknown columns.** A wrong guess looks like a correct match.
