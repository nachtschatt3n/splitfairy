# v1.5.0 candidate: fetching transactions from Wise

R04, for the administrator of an installation. Builds on v1.4.0. The rules are in [decision 020](../../architecture/decisions/020-fetching-from-wise.md), the gates in the [acceptance](acceptance.md).

- In the matching screen the administrator saves a read-only key from Wise. It is checked first, stored encrypted and never shown again.
- A button gets the completed card payments, withdrawals and transfers around the trip. They are matched like the rows of a statement file.
- What cannot be read for certain is counted, not guessed.
- Rows and links from both sources recognize each other up to five days apart.
- No table and no migration. Without `WISE_KEY_SECRET` nothing changes.

**Not in this release:** keys of other people, business accounts, direct debits, pending payments and fetching in the background.
