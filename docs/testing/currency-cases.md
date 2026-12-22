# Currency cases

Test plan for [decision 015](../architecture/decisions/015-more-currencies.md) (B24). All of it is built: [amounts, server, reader and MCP](../../tests/more-currencies.test.ts), [drafts and offline changes](../../tests/more-currencies-web.test.ts), [the browser](../../tests/browser/more-currencies.spec.ts), [v0.19.0 and v0.21.0](../../tests/currency-rollback.test.ts) and the [synthetic receipts](../../tests/receipts/fixtures.ts). All rates are invented. Existing assertions stay as they are, in particular `readReceiptCurrency`, `restoreDraft`, `readAmount` and the refusal of a GBP ledger.

## Worked amounts

Calculated with the current domain functions, which do not change.

| Paid | Rate | Ledger cents | Checks |
|---|---:|---:|---|
| 102.50 GBP | 1.17 | 11993 EUR | 11992.5 rounds away from zero. 1:1 would give 10250. |
| −45.67 GBP | 1.17 | −5343 EUR | A refund is the exact negative of the charge. |
| 102.50 GBP | 1.2715 | 13033 USD | USD ledger. |
| 47.35 CHF | 1.0725 | 5078 EUR | |
| 105.44 CAD | 0.62 | 6537 EUR | Read as US dollars at 0.92 it would be 9700. |
| 86.40 AUD | 0.61 | 5270 EUR | |
| 249.00 SEK | 0.0873 | 2174 EUR | |
| 399.00 NOK | 0.0851 | 3395 EUR | |
| 746.00 DKK | 0.134 | 9996 EUR | |
| 189.99 PLN | 0.2347 | 4459 EUR | |
| 1,000.00 CZK | 0.0404 | 4040 EUR | |
| 10,000.00 CZK | 0.040404 | 40404 EUR | The rate typed as 24.75 crowns per euro. |
| 0.12 CZK | 0.0404 | refused | Rounds to nothing. 0.13 CZK gives 1. |
| 1,000,000.00 CZK | 0.0404 | 4040000 EUR | Largest amount accepted. One hundredth more is refused. |

### Parts of one amount

| Parts | Rate | Ledger cents |
|---|---:|---|
| Payers 60.00 + 42.50 GBP | 1.17 | 7020 + 4973 = 11993 |
| Payers 333.33 + 333.33 + 333.34 CZK | 0.0404 | 1347 + 1346 + 1347 = 4040 |
| Items 159.50 + 89.75 − 0.25 SEK (rounding line) | 0.0873 | 1392 + 784 − 2 = 2174 |
| Items 28.90 + 18.48 − 0.03 CHF (rounding line) | 1.0725 | 3099 + 1982 − 3 = 5078 |

### One ledger through a trip

EUR trip, families Cedar and Elm with one adult each, everything shared equally. Balance is Cedar's; Elm's is the negative.

| Step | Cedar |
|---|---:|
| Dinner 102.50 GBP at 1.17. Cedar pays 60.00, Elm 42.50. Shares 5997 and 5996. | 1023 |
| Receipt 249.00 SEK at 0.0873 with the items above, paid by Elm. Shares 1087 each. | −64 |
| The organizer changes GBP to 1.20 and removes SEK. | −64 |
| Title, notes and date of both expenses are edited; one is voided and restored. | −64 |
| Refund −10.00 GBP at 1.17, received by Cedar, stated on the expense. | −649 |

Before the refund the only transfer is Cedar to Elm, 64 cents.

## Domain and server

- **Fields.** Refuse `paid` in EUR or USD, `paid` with an entry field, a rate of 0, −1, 1000.1 or seven decimals, a total that does not convert, a wrong sign, an unknown currency, an unknown key in `rates`. Each is a 400, never a 500.
- **Old data.** A trip without the new fields is stored back byte for byte apart from the intended change. A EUR/USD expense gains no new field.
- **Gate, per currency.** With a rate for GBP only: GBP accepted; CHF and USD refused; the message names the currency. Repeat for the expense form, stay cost, receipt, `add_expense`, `save_item` and replay.
- **Removed rate.** Edit, void and restore still work. Another amount or rate is refused, even one that converts to the same total.
- **Damaged rate** in the database (`"1"`, 0, null): closed, not 1:1.
- **Rate patch.** Setting CHF keeps GBP. `null` removes one. Members and viewers are refused.
- **Allocations.** A restatement that lands on the same total keeps the recorded shares after a person has changed family.
- **`paid` left out.** One test for each row of the table in the decision, for a plain expense and for a stay cost.
- **Properties.** For every currency and 10,000 generated cases: payers, items and allocations add up to the total; no part changes sign; balances sum to zero; changing `rates` changes no balance.

## Old and new versions

Extract v0.19.0 and v0.21.0 with `git archive` and run their own code, as the bank link tests do. Fail if one is missing in CI. The steps name v0.19.0 and apply to both.

1. Write a database with the new code: `rates`, a posted and a void `paid` expense, a receipt with a `reading`.
2. With v0.19.0: open it, edit the trip, edit, void, restore and re-price the expense, delete an unrelated plan, back up, restore. Balances after each step equal the calculated ones.
3. Render the v0.19.0 Spend screen, expense detail and receipt review from that data. No crash, and no foreign number with a euro sign.
4. Open the result with the new code. The history shows what was paid.
5. Negative control: the same with `entryCurrency: 'GBP'` must crash the old screen and be refused by the old server. This proves the test can fail.
6. Send the commands of an old app to the new server, one per row of the table in the decision. Check that a refused one stays on the device with its reason.
7. Send a new command with `paid` to the v0.19.0 server: accepted with the right total.
8. Load a new review draft with the v0.19.0 `restoreDraft`: empty, no amounts. Type an amount there and load it here: no currency, and the review asks. Without a typed amount it shows what was read.

## Receipts

| Printed | Trip | Expect |
|---|---|---|
| `$` | EUR, no rates | USD |
| `$` | EUR, USD rate | USD |
| `$` | EUR, CAD rate only | CAD |
| `$` | EUR, USD and CAD rates | Ask |
| `$` | USD, CAD rate | Ask |
| `CA$`, `C $`, `cad` | any | CAD |
| `NZ$`, `HK$`, `R$`, `¥` | any | Ask, never the trip currency |
| `kr` | EUR, DKK rate only | DKK |
| `kr` | EUR, no rates | Ask |
| `Kč`, `KČ`, `zł` | any | CZK, CZK, PLN |
| `$ EUR`, `£ €` | any | Ask |
| nothing | EUR, no new rates | EUR |
| nothing | EUR, SEK rate | Ask |

- `£` without a GBP rate: shown in pounds, cannot be confirmed, and can be once the rate is set.
- An undetermined receipt cannot be confirmed before the question is answered, by keyboard or by a direct request to the server.
- Dates: `03/04/26` is 4 March for USD, 3 April for GBP and empty for CAD. `12/20/26` with CAD is 20 December.
- A receipt of two photos has `reading.pages` 2 and cannot be posted without a currency.
- Retry, combine and a failed second scan leave no old `reading`. One written before v0.19.0 combined photos is ignored.
- Voiding the expense returns the receipt with its `reading`.
- Evaluation: at least two synthetic receipts per new currency, among them bare `$` and `kr`, a VAT summary, a rounding line and a comma decimal. No worse than today on the EUR and USD set.

## MCP

- The answers for a trip with EUR and USD only are the same to the byte, as are the errors.
- `amount_gbp: 102.5` returns `total_eur: 119.93`, `paid_gbp: 102.5`, `rate: 1.17`.
- No rate, two amounts, three decimals and zero are refused. So is `amount_jpy`, also next to `amount_eur`.
- `get_trip` shows the three entry names for every currency and never `paid`. Passing the item back to `save_item` unchanged keeps `paid`. With only `entryCurrency` changed it is refused, also as a stay's `bookingExpense`. So is `paid` itself, in both.

## Wise and exports

Built in v0.23.0: [suggestions](../../tests/wise.test.ts) in every currency and [the screen](../../tests/browser/wise.spec.ts).

- A row of −102.50 GBP suggests the dinner above; −102.50 EUR and −102.50 CHF do not. −119.93 EUR does.
- Linking changes no byte of the trip.
- CSV header, columns and totals are unchanged for a trip with paid amounts in new currencies.

## Browser

In English and German, at 375 px and on a desktop: enter every worked amount and the ledger sequence; set, change and remove a rate in both directions; add and restate an expense; answer the receipt question; post offline and sync; update the app with an open review draft; resolve a conflict on a paid amount.
