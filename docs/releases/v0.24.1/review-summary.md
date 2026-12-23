# Code review

The three lanes were reviewed one by one, sent back and corrected. The joined release was then reviewed at pre-squash commit `aecf4d9`: offline sync and the seven-day rehearsal **approved**, forms and money **changes required**, server **changes required**. An independent check of the fixes asked for more changes three times, all in the form for repayments, and **approved** at pre-squash commit `fc431a8`. Only records changed after it.

| Severity | Finding | Fix |
|---|---|---|
| High | On a shared device, a repayment entered after a lost reply silently replaced the unconfirmed one before it, even between other families. | Each pair of families has its own unconfirmed repayment. A stored one is never changed from this form: the app says that it is recorded. |
| Medium | A person could invite one address to only five trips a day, and emails that failed used up the limit. | Limits for each trip, address and sender. A failed email is given back, and attempts have their own limit. |
| Medium | A repayment typed while an earlier one was being checked was dropped, although the app said "Saved". | The form shows that it is working, and empties only what was sent. |
| Medium | The notice that the first repayment is recorded disappeared when another one turned up. | It stays. |
| Medium | An unconfirmed repayment that somebody had removed was called saved when it was entered again. | The app looks for it in the answer of the server and says that it was removed. |
| Low | Upload IDs in capitals could overwrite a file on storage that does not tell capitals apart. | One spelling, compared without case. |
| Low | Photos queued by an older version were said never to have been sent. | Unknown counts as "may have arrived". |
| Low | A photo turned away for lack of space looked like a connection problem. | The reason is shown while it waits. |
| Low | Refused changes in other trips were called pending. | They are called "to review". |

Each fix has a test that fails without it, except the comparison of refused and waiting work in a trip that has both, which still counts as pending. The rest is in the [follow-ups](improvements.md).

The seven-day rehearsal passed all 17 steps at pre-squash commit `aecf4d9`. It compared 408 amounts with a ledger worked out by hand, without a cent of difference. The form for repayments changed after it and was checked on its own. 19,694 random splits saved by v0.24.0 opened with the same shares.

Not covered: a real phone, a screen reader, real mail delivery, and a disk that is really full.
