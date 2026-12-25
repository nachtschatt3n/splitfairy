# v1.1.0 candidate: rewards on receipts, and the picture of a trip

Builds on v1.0.0. The operator asked for it after a receipt was partly paid with a reward. The reader left the reward out, and the review offered the difference as a discount for everyone. The design is [decision 017](../../architecture/decisions/017-rewards-and-credits.md), "Rewards and credits on receipts". Gates are in [acceptance](acceptance.md). All amounts and shops here are invented.

| Step | Part of D16 | Needs the model |
|---|---|---|
| 1 | The review asks who gets a credit. The button for a difference leads to the same question. The payer of such an expense is protected after posting. | No |
| 2 | The reader returns credits, and the receipt stores them. | Yes, measured before and after |

Step 1 fixes the reported fault and can ship alone. Step 2 ships only if its measurement passes.

H20 is due in the next code release, so it goes along as its own commit with its own test. Without `OLLAMA_URL` the server starts, contacts no address, and a scan fails with the existing message. The two scripts then require the variable.

**For whoever runs the app: set `OLLAMA_URL` before the upgrade.** An installation that relied on the built-in address reads no receipts after it.

H21 adds a `SECURITY.md` that points to GitHub's private vulnerability reporting, and the documentation check requires it.

## What shapes the design

- **The total stays what was charged.** A payer's credit is a negative line for the paying family only. The others pay their share of the full price.
- **Nobody guesses who gets a credit.** The review asks and waits.
- **The reader will miss some.** An open difference leads to the same question.
- **A family that bought nothing gets nothing**, unless a person chooses that.

## What counts as a credit

| Printed line | Read as |
|---|---|
| Redeemed reward, cashback, store credit, gift card, voucher or Gutschein, before or after the total | Credit |
| Product coupon, loyalty price, multibuy saving | Discount, an item as today |
| Deposit return, Leergut, Pfandbon | Deposit return, an item as today |
| Advance payment for a room | An item as today |
| Card payment, cash, change | Left out |
| Points earned, a balance, "you saved", a new voucher for the next purchase | Left out |

## Step 1: the review

Credits stand in their own group directly under "Paid by", above the items. Each has its own question:

> **Reward, €20.00.** Rossi paid. Who gets the €20.00 off?

| Answer | Effect |
|---|---|
| Everyone pays less | Divided in proportion to what each family bears of the items, after discounts. |
| Only Rossi pays less | A fixed amount for the family in "Paid by". |
| More… | Another family, a person, a plan or a custom split, as for any item. |

Once everything else is complete, each button also shows the result before it is pressed, for example "Weber pays €34.00" and "Weber pays €42.00".

- **Nothing is chosen in advance**, and an unanswered credit blocks Confirm. With one family on the trip there is no question.
- The first two answers are stored in the draft as two special targets and become amounts only when the expense is built. If "Paid by" is corrected, the payer's answer follows the new payer. If items are reassigned, the shared answer follows the items. The button and its amounts change visibly.
- The payer's credit is a fixed family amount, so it also works for a family without people or with weight 0.
- If no family bears a positive amount, the shared answer is not offered.
- A credit never gets the meal of the day, and "Apply to all" skips it.

**The button for a difference:**

- **Items above the total:** one button, "Add −€20.00 as a line". It adds "Discount or credit", unanswered, with the question above. An ordinary discount that the reader missed therefore costs one more tap.
- **Items alone equal the total, but a credit is listed:** two equal choices, "Use €85.00 as the total" and "Not a credit: remove it". A line asks to compare with the amount charged. If the credits cover the whole total, only the second is a button, and 0.00 can be typed.
- **Items less credits below the total:** the offer to add a line is hidden, because it would cancel a credit.
- **No credit, items below the total:** as today.

A hint under the total always says: "Enter what was actually charged or paid."

### After posting

A credit for the payer belongs to whoever paid. In the edit form and in the assistant's `save_item`, the payer therefore cannot be changed while a receipt expense has a negative line that is a fixed amount for the old payer alone. The message says to void the expense and check the receipt again. Moving the line automatically was rejected: it would recalculate every other line with today's people and weights. An older app or a direct API call is not stopped.

If the people of the plan change while the expense waits offline, the fixed amounts of a credit no longer fit. The conflict screen then does not resubmit the expense. It sends the person back to the review, or to the expense if that is already posted.

## Step 2: reading and storing

The model's answer may have `credits`, a list of label and amount beside `items`. The format does not require it, because a model with nothing to list there never finished its answer. The server uses the absolute amount and drops zeros. The prompt gets the table above in two sentences. **The rule for the total does not change.** If the receipt prints only the full total, the review offers the choice above.

The list is read separately and leniently. If it is missing or malformed, or if items and credits exceed 500 lines together, the credits are ignored and the rest of the reading is kept.

**Rules after the model.** `apps/server/src/receipt-lines.ts` leaves out what the model lists against the prompt. In the first and the last row, one word that the rule does not know keeps the line.

| Line | Left out |
|---|---|
| A credit named only after a way of paying or a total | Always |
| A credit named after the next purchase, unless the label has a word for redeemed that the rule knows | If the receipt adds up without it |
| A credit or item that names only a tax the prices include, such as "GST included" | If the receipt adds up without it, and not with it |

**The self-check** compares items minus credits with the total. Its text also names a redeemed credit as something that may be missing.

- It is skipped if the items alone equal the total and a credit was found. That gap is explained.
- A second reading is never taken if its credits add up to less than the first one's. A credit that the rules above leave out of the second reading does not count, once for each such line.
- A second reading is never taken if it raises the total and has no credit, whatever its items are.

The cost: a total misread too low on an ordinary receipt may now need a person to correct it. The measurement counts this.

**Storing.** The receipt gets an optional field `credits` with its lines and the number of pages they were read from, beside `items` and valid for every currency. If the number of pages no longer fits, the field is ignored, as decision 015 does for `reading`. A new reading and a merge clear it. There is no data migration.

It is separate from the items on purpose. An older app does not know the field, sees a difference and stops. Inside the items, the totals would match there and the credit would be shared silently.

## Exact cents

Rossi (weights 1 and 0.5) and Weber (weight 1) share goods of 96.30 and tax of 8.70, together 105.00. A reward of 20.00 leaves 85.00, which Rossi paid by card. Keller is on the trip but not on the receipt.

| | Everyone pays less | Only Rossi pays less |
|---|---|---|
| Expense total | 85.00 | 85.00 |
| Rossi's share | 51.00 | 43.00 |
| Weber owes Rossi | 34.00 | 42.00 |
| Keller | 0.00 | 0.00 |
| Weber owes, if the 8.70 is only Rossi's | 31.18 | 38.52 |

If a gift card of Rossi's pays all 105.00, the total is 0.00 and Weber still owes 42.00.

**Another currency.** The goods are converted first, exactly as for a receipt without a credit. The credits get what is left to the converted total, one after the other. At a rate of 0.9137 the total is 77.66 EUR, and Weber owes 38.37 with a payer's credit, the same as at the full price.

A trial of these rules with the repository's accounting and conversion code, on 100,000 random receipts with up to three credits, half of them converted, found no cent of difference for the other family and nothing for a family without items.

## Mixed cases

- **Several credits:** one question each.
- **Several photos:** read in one request, as today. A credit that is listed twice leaves a difference.
- **A card payment read as a credit, or a wrong amount:** the totals differ, or the two choices appear.
- **A credit missed, total after it:** the totals differ, and the button asks.
- **A credit missed, total before it, or a voucher read as a discount:** the totals match and nothing asks. This is a known limit. The hint under the total helps with the first, and the measurement counts both.

## Older versions

- **A review already begun** keeps its draft. A discount line the old button added stays as it is.
- **A draft opened by v1.0.0 after a rollback:** it does not know the two special targets, says that nobody shares the line, and stops.
- **Expenses**, also those waiting offline, are ordinary expenses that every version accepts.
- **Voiding** returns the receipt to review, and the question is asked again.

## Entered twice and Wise links

Both compare the total, which is what the card was charged, so neither rule changes. Known miss: somebody typed the full 105.00 from the bill.

## Texts

| English | German |
|---|---|
| Rossi paid. Who gets the €20.00 off? | Rossi hat bezahlt. Wer spart die 20,00 €? |
| Everyone pays less | Alle zahlen weniger |
| Only Rossi pays less | Nur Rossi zahlt weniger |
| Weber pays €34.00 | Weber zahlt 34,00 € |
| Choose who gets the €20.00 off. | Wähle aus, wer die 20,00 € spart. |
| Discount or credit | Rabatt oder Gutschrift |
| Add −€20.00 as a line | −20,00 € als Position hinzufügen |
| Use €85.00 as the total | 85,00 € als Summe übernehmen |
| Not a credit: remove it | Keine Gutschrift: entfernen |
| Enter what was actually charged or paid. | Gib an, was tatsächlich abgebucht oder bezahlt wurde. |
| This expense has a credit for Rossi only. To change who paid, void the expense and review the receipt again. | Diese Ausgabe enthält eine Gutschrift nur für Rossi. Um zu ändern, wer bezahlt hat, storniere die Ausgabe und prüfe den Beleg erneut. |
| Who takes part in the plan has changed, so discard this change and review the receipt again. | Beim Programmpunkt hat sich geändert, wer dabei ist: Verwirf diese Änderung und prüfe den Beleg erneut. |
| Who takes part in the plan has changed, so discard this change and enter it again. | Beim Programmpunkt hat sich geändert, wer dabei ist: Verwirf diese Änderung und gib sie noch einmal ein. |

The printed label is not translated. "Prämie" and "Guthaben" are avoided: the first also means an insurance premium, the second is used for a Wise balance. The chosen words go into `translating.md`.

## Measuring the reader

Run by hand and recorded in `docs/engineering/receipt-reading.md`. Fourteen receipts are added to the 22.

| With a credit | Without one |
|---|---|
| A reward after the total, then a second total | Points earned and a balance |
| A gift card and a card payment, only the full total printed | Cash and change |
| A Gutschein before SUMME | A product coupon and "you saved" |
| A Gutschein after SUMME | Part cash, part card |
| A reward and a gift card | A new voucher for the next purchase |
| Store credit in pounds | A Leergut line after the sum |
| Two photos, the credit on the second | Items that do not add up, no credit |

The scorer counts credits found, invented and hidden. Hidden means that the totals match without the credit. Each tier runs twice with the old prompt and twice with the new one, on all 36.

- **No loss on the 22.** If a total, currency, date or amount was right in both old runs and wrong in either new run, that receipt runs three more times with each prompt. If the new prompt is worse, it fails.
- **No invented credit** in any run.
- **Clean tier:** every credit has the right amount in both runs.
- **Photo tier:** a hidden credit blocks step 2, not step 1.

`npm run smoke:ai` must pass as well.

## Acceptance criteria

"New" fails before the change. "Guard" passes before and after.

| Step | Gate | Kind |
|---|---|---|
| 1 | Unanswered is not ready. No meal is assigned, and "Apply to all" does not answer it. | New |
| 1 | Both answers give the amounts above, including mixed items and Keller. | New |
| 1 | Property test, trip currency and converted, up to three credits: with a payer's credit every other family owes exactly what it owes at the full price. A family that bears nothing gets nothing. | New |
| 1 | Payer corrected after the answer, items reassigned after the answer, a payer family without weight, a credit that pays everything. | New |
| 1 | A receipt without its reward line asks and does not share it silently. | New |
| 1 | An invented credit with a correct total can be removed, and the total stays. | New |
| 1 | The payer cannot be changed after posting, in the form and through `save_item`. | New |
| 1 | An expense with a credit matches a typed 85.00 and a bank row of 85.00, for both answers. | Guard |
| 1 | A draft from before the update, a reload with an answer, an answer given offline. | New |
| 1 | English and German, 375 px and desktop, by keyboard, no axe finding. | New |
| 2 | Credits are stored in every currency, whatever their sign. | New |
| 2 | A missing list, null, an empty label, three decimals and more than 500 lines keep the rest of the reading. | Guard |
| 2 | Self-check: same total with the credit dropped, one of two credits dropped, an item changed by a cent with a higher total. The first reading stays. | New |
| 2 | v1.0.0, run from its tag, shows a difference for a receipt with a credit, stops on a draft with an answer, and posts and voids the expense. Balances and credits are unchanged when the new version returns. | New |

New tests: `tests/receipt-credits.test.ts`, `tests/browser/receipt-credits.spec.ts`, `tests/receipt-credits-rollback.test.ts` and, for the receipts and the scorer of the measurement, `tests/receipt-fixtures.test.ts`. The existing tests of conversion, duplicates and Wise links pass unchanged. So do type check, build and the full Playwright matrix. Independent code and security reviews approve the shipped tree.

Without an automatic test: the operator reads the open question in both languages, by their own decision instead of two readers from outside. A model that did not write the texts reviewed them on 24 December 2026, and its corrections are in the table above. The two sentences about a changed plan were added on 25 December. The operator approved the question, the answers and the first of the two sentences on that day.

## The picture of a trip (M06)

Asked for by the operator on 25 December 2026. Today the first photo added to the trip is its picture, on Today and in the trip list. The only way to change it is to remove photos. This is its own commit and does not depend on the credits.

- **Choice.** An opened photo has a button "Use as trip picture". On the current picture, the text "This is the trip's picture" stands there instead.
- **Who.** Everyone who may add photos to the trip. Viewers do not see the button, and nobody can use it on an archived trip.
- **Stored** as one optional field on the trip, `coverPhotoId`. There is no migration. The server accepts only a photo of the same trip.
- **One rule in one place.** A shared function returns the chosen photo if it is still on the trip, otherwise the first photo, otherwise none. The trip list and Today both use it.
- **Removed photo.** If the chosen photo, its stay or its plan is removed, the field is cleared and the first photo is used again.
- **Connection.** Like adding photos, it needs one. Without a connection the app says so and changes nothing, also if the person has gone on to another photo or closed it.
- **Older versions** ignore the field and show the first photo. The rollback test checks that they keep it when they save the trip.

| English | German |
|---|---|
| Use as trip picture | Als Reisebild verwenden |
| This is the trip's picture | Das ist das Reisebild |
| Changing the trip picture… | Reisebild wird geändert… |
| Trip picture changed. | Reisebild geändert. |
| The trip picture could not be changed. | Das Reisebild konnte nicht geändert werden. |

**Accepted when** tests show that:

1. A member picks the second photo, and a second device then shows it on Today and in the trip list.
2. A viewer, an outsider, an archived trip and a photo of another trip are refused by the server.
3. Removing the chosen photo, its stay or its plan falls back to the first remaining photo, or to none.
4. A trip without a choice looks as it does today.
5. The button works by keyboard, has a name for screen readers, and fits a narrow phone in both languages.

## Not in this release

- Balances of gift cards or points.
- The full price as its own figure in lists, statements and the CSV.
- A payment split between two families or two cards.
- The question in the form for a typed expense, or through an assistant.
- An automatic correction of old expenses.

## Version and size

**v1.1.0** and **D16**. The master plan calls v1.1.0 dropped. It was never released, so that sentence will say that the number is used for D16 and that v1.2.0 stays unused.

About 35 files: 10 in the application (review, draft, texts, style, expense form and its texts, assistant tools, receipt type, reader, server start for H20), 9 tests and scripts, 16 documents. The store, the accounting, the duplicate rule and the Wise rule do not change.

The answers to the two reviews of this plan are in the [review summary](review-summary.md#answers-to-the-reviews-of-the-plan).
