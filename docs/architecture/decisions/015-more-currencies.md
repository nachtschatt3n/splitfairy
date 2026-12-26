# 015. Currencies beyond EUR and USD

**Status** Accepted for v0.22.0 (B24). Built. Extends [011](011-foreign-currency-entry.md), whose rules all still apply. Worked amounts and the test list are in [currency cases](../../testing/currency-cases.md).

Number 014 is the [bank links](014-bank-links.md).

## What does not change

- A trip has one ledger currency, **EUR or USD**, fixed at creation. Totals, payers, splits, balances and repayments are integer cents of it.
- A foreign amount is converted once, when it is saved, with the existing `convertCents`, `convertParts` and `convertAmounts`.
- A later rate change touches no saved expense. No outside service was asked for a rate. Since v1.4.0 the app can [offer one from Wise](019-exchange-rate-from-wise.md) beside the typed one.
- No rate for a currency means no new amount in that currency. Nothing is ever taken as 1:1.
- No stored trip is migrated.

The ledger stays EUR or USD because v0.19.0 refuses to open a trip in any other currency (`readTrip` in the store). Repayments, reminders and statements would also need a third format. A family that thinks in francs can enter every expense in CHF and settle in EUR.

## Which currencies

An amount can be paid in EUR, USD, **GBP, CHF, CAD, AUD, SEK, NOK, DKK, PLN or CZK**. All have two decimals, so "cents" keeps its meaning everywhere.

`CURRENCIES` and `Currency` keep meaning the ledger choice. A second list, `PAID_CURRENCIES`, holds all eleven. The compiler then shows every place that must handle the wider list.

**JPY, HUF and ISK are left out for now.** They are written without decimals, and three things would go wrong:

- `12.500 Ft` can come back from the reader as 12.5, a thousandth of the price, with nothing to show the mistake.
- The entry limit is 100,000,000 hundredths. In yen or forint that is one million, a few thousand euros, which a holiday home can exceed.
- An assistant that divides or multiplies by 100 out of habit is wrong by a factor of 100.

They need a larger limit for the paid amount, whole-unit input and a reader rule for thousands separators. That is a separate item. Until then the person converts by hand and enters the trip currency, as today.

## What is stored

Three optional fields. EUR and USD keep the fields they have, so each amount still has exactly one spelling.

| Where | Field | Meaning |
| --- | --- | --- |
| Trip | `rates?: {GBP?: number, …}` | One rate per new currency, in ledger units for one foreign unit. Same limits as `foreignRate`: above 0, at most 1000, six decimals. |
| Expense | `paid?: {currency, total, rate}` | What was handed over, in hundredths of a new currency, and the rate used. |
| Receipt | `reading?: {printed, currency?, total, items, pages}` | A scan in a new currency, or in one that could not be determined. |

`foreignRate`, `entryCurrency`, `entryTotal` and `entryRate` remain the EUR/USD pair. The server refuses EUR or USD in `rates` and `paid`, and refuses `paid` together with an entry field. `convertCents(paid.total, paid.rate)` must equal `total`, with the same sign.

Two helpers hide the two spellings: `tripRate(trip, currency)` and `entryOf(expense)`, which returns `{currency, total, rate}` or nothing. Code outside the domain package uses only these. `tripRate` checks the stored value against the rate limits and reports a damaged one as no rate. `sameExpenseEntry` compares `entryOf`, so void and restore cannot rewrite the new field either.

### Why not simply allow GBP in `entryCurrency`

This was tried with the v0.19.0 code. The Spend screen crashes, because its formatter has no entry for GBP. The server refuses every edit of that expense, even voiding it. The same crash follows from `currency: 'GBP'` on a receipt. A rollback would therefore lock the trip's money away. With `paid`, v0.19.0 sees an ordinary expense in the ledger currency.

## Rates

`tripRate` is also the switch for its currency, as `foreignRate` is today: no rate, no new or changed amount in it. Recorded ones can still be edited, voided, restored or put into the ledger currency. An organizer sets a rate, and each expense may override it.

A trip command sends only the rates it changes, `rates: {CHF: 0.94, SEK: null}`. `null` removes one, and the others stay. The offline overlay must merge the same way: today's `Object.assign` would show every unsent currency as closed.

A rate has one direction in storage. People often know the other one ("one euro is 24.75 crowns"), so the settings screen accepts both and stores `0.040404`. Rounding to six decimals costs less than one cent on 10,000 CZK. Before saving, the screen shows an example such as `100 CZK = €4.04`, which makes a rate typed the wrong way round visible.

## An expense that does not mention `paid`

A client that does not know the field may leave it out. The server must not read that as "this was paid in the ledger currency".

| The command carries | The server |
| --- | --- |
| `paid: {…}` | Checks and stores it. |
| `paid: null` | Removes it. This is how a new client says "in the ledger currency". It is never stored. |
| Entry fields for EUR or USD | Replaces `paid`, if the trip has that rate. |
| Nothing, and the total is unchanged | Keeps the stored `paid`. |
| Nothing, and the total differs | Refuses with 400 (`PAID_NOT_STATED`): the expense was paid in another currency, update the app. |

A new expense from a receipt with a `reading` must state its currency in one of the first three ways, or it is refused the same way. This stops an old screen from posting pounds as euros.

A stay's booking cost goes through the same check. The value has to be passed on unparsed or with `null` preserved, because the booking path parses the expense twice.

## Old and new together

Checked by running the code of v0.19.0 and of v0.21.0 on a database with all three fields. Both behave as described here for v0.19.0.

### v0.19.0 after a rollback

| Action | Result |
| --- | --- |
| Open the trip, show Spend, balances, statements | Works. The expense shows its ledger amount only. |
| Edit trip settings | `rates` survives. |
| Edit, void or restore the expense | Works, balances correct. The stored expense loses `paid`, because v0.19.0 drops unknown fields. The version before the first edit keeps it in `expense_revisions`. |
| Change the amount | Works. No outdated `paid` can stay behind, for the same reason. |
| Open a receipt with a `reading` | An empty review next to the photo. No foreign number is offered as euros. |
| Back up and restore | Works, trip data identical to the byte. |

After upgrading again, an expense that lost `paid` is an ordinary ledger expense with the right total. The history shows what was paid. The app does not put it back by itself, because the amount may have been changed on purpose.

v0.19.0 keeps its own fault, and v0.21.0 has it too: when it scans a pound receipt itself, it fills in the numbers as the trip currency. £7.00 becomes €7.00 and stays so after upgrading again. A receipt still waiting in the queue at the rollback is read that way as well. This version cannot tell such receipts apart, so **every receipt scanned while rolled back needs checking**.

### An old app against the new server

| Action | Result |
| --- | --- |
| Show the trip | Works, ledger amounts only. |
| Queued offline edit of title, date, notes, payers or split | Accepted, `paid` is kept. |
| Queued edit of the amount, or of a stay's cost | Refused with 400 and kept under Sync & history with the reason. |
| Restate the expense in USD | Refused if `paid` is still in the command, which is the normal case. |
| Queued USD or EUR expense | As before. |
| Post a receipt that has a `reading` | Refused, the app has to be updated. The receipt stays in the inbox. |
| Change `foreignRate` | Works, `rates` is untouched. |

### A new app's queue against v0.19.0

After a rollback, a queued expense with `paid` is accepted. Its total was converted on the device and is right, and v0.19.0 drops `paid`. This is the one case in which what was paid is lost without a trace in the history. A queued rate change is accepted without effect and has to be repeated after the upgrade. Neither moves money, so no counter-measure is built.

A review draft kept on the device is the dangerous one: v0.19.0 replaces a currency it does not know with the trip's and keeps the amounts, so £40.00 becomes €40.00. A draft in a new or undetermined currency is therefore stored next to an empty ordinary draft, `{draft: <empty>, foreign: <the real one>}`. v0.19.0 opens the empty one. `restoreDraft` takes the allowed currencies as a parameter; without it, it behaves as today.

## Reading a receipt

The reader copies what is printed, as today. The prompt asks for any letters next to the sign too, and for a printed cash rounding line as an item, which CHF, SEK, NOK, DKK and CZK receipts often have. Without that line the items miss the total.

A new function, `receiptCurrency`, decides the currency from a closed list. Spaces, digits and punctuation are ignored, and several forms may stand together if they agree (`CAD $`, `kr DKK`). `readReceiptCurrency` and its tests stay.

| Printed | Read as |
| --- | --- |
| `€`, `EUR`, `Euro` | EUR |
| `US$`, `USD` | USD |
| `CA$`, `C$`, `CAD` | CAD |
| `A$`, `AU$`, `AUD` | AUD |
| `£`, `GBP` | GBP |
| `CHF`, `SFr.`, `Fr.` | CHF |
| `zł`, `PLN` | PLN |
| `Kč`, `CZK` | CZK |
| `SEK`, `NOK`, `DKK` | that one |
| `$` alone | One of USD, CAD, AUD, see below |
| `kr` alone | One of SEK, NOK, DKK, see below |
| A plain word: `Euros`, `Pounds`, `Franken`, `Zloty`, `US Dollars`; `Zl`, `Kc` without accents | That currency. `Dollars` alone is read like `$` |
| Two different currencies, or anything else such as `¥`, `NZ$`, `R$` | Not determined |
| Nothing, or a word for it such as `none` | The trip currency, as today. Not determined if the trip has any of the new rates. |

For `$` and `kr` the trip answers. A currency is in use if it is the ledger currency or has a rate.

- Exactly one candidate in use: that one. The organizer has said which dollars this trip takes.
- Several in use: not determined.
- None in use: `$` is USD, as today. `kr` is not determined.

When it is not determined, `reading` has no `currency`, and the review asks one question before anything can be confirmed: **"The receipt shows `$`. Which currency is this?"** It offers the candidates in use, then the rest, and preselects none. The answer applies to the total and all items together. Choosing the ledger currency is allowed, because the scan may be wrong, but it takes a tap and is never the default. For a currency the app does not have, the screen says that the amounts must be converted by hand.

A currency that was read but has no rate stays visible and blocks confirming, as USD does today. This also closes a gap: a pound receipt used to be filled in as euros.

`reading` leaves the old fields `total: null`, `items: []` and no `currency`. It counts only while `reading.pages` equals the receipt's page count, because v0.19.0 can combine photos without knowing the field. Retrying, combining and a new scan remove it. A EUR or USD scan is stored as before.

A date such as `03/04/26` is month first for USD and day first for the others. Canada uses both, so for CAD and an undetermined currency it is left empty when both readings are valid dates and differ.

## MCP

Existing names and values stay. The ledger is still EUR or USD, so `total_eur`, `owes_usd`, `balances_eur` and `amount_eur` in transfers gain no new variants.

| Tool | Addition |
| --- | --- |
| `add_expense` | `amount_gbp`, `amount_chf` and so on, one parameter per currency. The answer adds `paid_gbp` and `rate`, as `paid_usd` today. An unknown parameter starting with `amount_` or `paid_` is refused; others are ignored, as before. |
| `update_trip` | `rates`, an object by currency, `null` to remove. `foreign_rate` stays the EUR/USD rate. The answer returns both. |
| `get_trip` | An expense in a new currency is shown with `entryCurrency`, `entryTotal` and `entryRate` instead of `paid`. `inOtherCurrency` counts it. |
| `save_item` | Accepts these three names for every currency, also in a stay's `bookingExpense`, and stores the right field. A new `entryCurrency` needs its own amount and rate; sending the stored ones again is refused. `paid` itself is refused in both places, because it would go past that check. |
| `create_trip` | Still EUR or USD. |

One parameter per currency follows B23: the name states the currency, so an amount cannot arrive without one. A pair `amount` and `currency` would let an agent leave out the second half. Two amounts in one call are refused. The errors for a missing amount and a closed currency list the currencies the trip takes, and are unchanged for a trip without new rates. The answer of `update_trip` names `rates` only if the trip has some or the call sent some.

The translation of names happens in `mcp.ts` only. REST returns `paid`. The [skill](../../../skills/splitfairy/SKILL.md) has to be updated in the same release, also where a copy is installed.

## Wise, CSV and statements

- **Wise suggestions** compare a transaction with the ledger total, the payer's share and the paid amount. The third comes from `entryOf`, so a payment of 102.50 GBP finds the expense entered as 102.50 GBP. A suggestion or link never changes a rate, `paid` or a total.
- **The settlement and any repayment** stay in the ledger currency.
- **CSV** keeps its columns, their order and its meaning: integer cents of the ledger currency. Amounts paid in USD are not in it today either. If they are wanted, all currencies get the same new columns at the end, as a separate item.
- **The printed statement** and reminder emails are unchanged.

## Web screens

[more-currencies.spec.ts](../../../tests/browser/more-currencies.spec.ts) runs them against the server code, in both languages, on a phone and a desktop width.

| Screen | What it does |
| --- | --- |
| Trip settings, `people.tsx` | One field per currency with a rate: type it in either direction, see an example, turn it off. A trip without rates shows the EUR/USD field only, and the other currencies behind "Add another currency". Turning the direction round keeps the number typed. |
| Add expense, `expenses.tsx` | "Paid in" offers the currencies with a rate. Changing it loads that currency's rate, never the previous one's. |
| Expense detail, edit and history, `money.tsx` | Show, restate and clear through `entryOf`. Send `paid: null` when going back to the ledger currency. |
| Receipt review, `receipt-review.tsx`, `receipt-draft.ts` | The question for an undetermined currency, changing the rate with the currency, the draft format. |
| Spend list and receipt inbox, `expenses.tsx` | The paid amount in its currency. A receipt with a `reading` shows that total and is not added to the euros to check. |
| Stay cost, `journey.tsx` | A new cost can be entered in a currency with a rate. A recorded one is shown and is edited in Spend. |
| Offline comparison, `compare.ts`, `conflicts.tsx`, `overlay.ts` | Compare `paid` and each rate; merge `rates`. |
| Split editor, `split.tsx` | Take the paid currencies. The symbols are in `currency.ts`. |
| Wise transactions, `wise.tsx` | Added in v0.23.0. Shows the ledger amount with the paid amount in brackets, and statement amounts in any currency. |

A review draft written by an older app for a receipt with a `reading` keeps what was typed. That screen called every amount the trip's currency, so the person may have copied £40.00 off the paper or converted it to €46.80 first. If a total or an item was entered, the review opens without a currency or a rate and asks the question above, with nothing preselected; confirming is blocked until it is answered. A draft without amounts takes what was read. An earlier form of this decision took the currency that was read in both cases, which relabelled converted amounts.

A review follows the trip's rate until somebody types one. Only a typed rate is stored in the draft.

An offline change that leaves `paid` out and has another total cannot be sent again from the comparison, which says why. This holds for an expense and for the cost of a stay.

Create trip, the Settle amounts, statements and emails stay as they are.

## Order of work

1. Domain: lists, fields, helpers, tests.
2. Store: the rules for `rates`, `paid` and receipts, with the v0.19.0 test.
3. MCP and the skill.
4. Reader, with synthetic receipts in the evaluation.
5. Web screens.

Steps 4 and 5 belong in one release: without the screens a pound receipt opens as an empty review that the server refuses to post.

## Consequences

- Two spellings of a foreign amount remain, one for EUR/USD and one for the rest. The helpers contain this. Merging them would need the migration this decision avoids.
- A rollback can cost the note of what was paid. It never costs or moves money.
- Someone whose trip has no rate for a printed currency can no longer confirm that receipt by accident. An organizer has to set the rate first.
