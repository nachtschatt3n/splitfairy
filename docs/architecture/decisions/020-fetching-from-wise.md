# 020. Fetching one's own transactions from Wise

**Status** Accepted, planned for [v1.5.0](../../releases/v1.5.0/plan.md) (R04). On 26 December 2026 the operator approved that each person may keep a key of their own on the server. This version lets only the administrator of an installation do so. Extends [014](014-bank-links.md): links, their privacy and the statement file stay as they are.

## What it does

In the matching screen a person saves a key from Wise. A button then gets their completed card payments, cash withdrawals and transfers around the open trip, and shows them like the rows of a statement file. No transactions are shown or fetched for a trip without that press. A link keeps the same fields as before.

## Why only the administrator for now

An administrator can create a sign-in link for any account. Used on somebody else's account, it would open that person's bank data and not only their trips. Before other people can save a key, two things are needed:

1. A code sent to the person's own address before a key is saved or used.
2. An answer from Wise whether a key may be kept on a server that somebody else runs. Its terms forbid passing on access to an account, and do not mention such keys.

The server enforces this. All other accounts see only the file.

## The key

- **Who can use it.** Whoever runs the server. The form says so.
- **Read only.** The app makes two kinds of requests, and both read. It cannot see whether a key may do more, so the person has to confirm it. A key that may do more can also move or exchange money between balances and prepare transfers.
- **Where it is.** Encrypted (AES-256-GCM) in `wise-keys.sqlite` in the data folder, with `WISE_KEY_SECRET` from the environment. A row opens only for the account it was saved for. Without the secret the feature is off.
- **Backups.** The app's own backups do not contain the file. A copy of the whole volume does, encrypted, for as long as that copy exists. Keep the secret somewhere else.
- **Removing** it deletes it here. It stays valid until it is deleted at Wise, and the app says so.
- **It never comes back.** No answer, log line, error, report, picture or export contains it. A failed request is described in our own words, because the text of an error can repeat a header.
- If the administrator changes, the key of the former one is deleted at the next start, also when the feature is switched off.
- Switching it off by taking the secret away keeps the current administrator's encrypted key, but hides the button that removes it. Remove the key first, or delete `wise-keys.sqlite`.
- If the file cannot be used, the server starts without the feature and logs a warning with a reason. Check the permissions and the free space and restart first. Only delete a file that is really damaged, and then save the key again. Until then a former administrator's key can still be in it, encrypted.

## What Wise is asked

When a key is saved, `GET /profiles` and the latest completed entry of `GET /profiles/{id}/activities`, which shows that the key can read payments. For a fetch, only the second, for the days below. The answer to the first has a name, address and phone number. Only the kind and number of the account are read. The address is fixed in the code, redirects are refused, and a request has limits for time and size.

The personal account is used. Payments of a business account are not fetched.

**The days.** 14 days before the trip to 14 days after it, as for a file. Wise does not say whether it filters by the day of a payment or of its last change. So the server asks for up to 45 more days and leaves out the rest itself. Those rows pass through its memory and go nowhere.

**All or nothing.** After ten pages of 100 the fetch is given up, because a part would look complete.

## Reading the answer

Wise describes the amounts as display texts. Only exact known forms are read. Everything else is counted, and the screen says how many are missing.

| Case | What is taken |
|---|---|
| Money out | The second amount if there is one: it left the balance. The first is then the amount in the shop. |
| Money in | The first amount. It is marked as positive. |
| Paid from several balances | Not read. Wise names the currencies but not the shares. |
| Between own balances, interest, cashback, own fees | Left out, as in a file. |
| Any other kind | Counted as not read. |
| Pending, cancelled | Left out. |
| Direct debits | Not asked for. |

These forms come from Wise's documentation and from another program of the operator that has read this feed for weeks.

**The day** is the one in UTC. A statement can name the day before or after. So a link also belongs to a row with the same ID, amount and currency up to five days away, unless the list has another row within five days that it could belong to.

**The ID** is written as in a statement, `CARD-` or `TRANSFER-` and the number. That both numbers are the same is expected and not confirmed. If they differ, a payment linked from a file is shown as not linked after a fetch. Nothing is lost, and its expense is not suggested again.

## Rejected

- **The exact statement.** Wise closes it to personal keys from the EEA.
- **Fetching in the background.** It would read bank data nobody asked to see.
- **The key in the browser.** Every script of the page could read it, and each device would need it again.
- **The key in the main database.** It would be in every backup and export of the app.
- **Its own volume without backups.** Safer, but every installation would need it. The encrypted file and a secret kept elsewhere come close.
