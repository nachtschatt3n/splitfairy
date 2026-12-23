# Follow-up owner

The coordinator owns these. Record defects and automate a regression for each reproducible failure. Recheck at the next release.

- A stranger who knows an address can still use up its code requests, and keep its owner out of sign-in by code for up to an hour. Sessions and administrator links still work. Closing it would mean weaker protection against floods of email, see [authorization](../../architecture/authorization.md).
- With open sign-up, stored attachments have no limit per trip or account. Open sign-up is for trusted groups only.
- Creating a trip can still double it after a lost reply, because the server gives out its ID.
- Add a stalled connection to the standard offline test set.
- A receipt upload that gets no answer holds back the edits for up to three minutes. Upload photos beside the edits instead of before them.
- A packing item added for everyone and then limited to the own family, both offline, is sent in that order. Merge the two on the device while the first was never sent.
- A new expense that is changed after a lost answer cannot be saved from the open form. Closing the form and editing the listed expense works. Treat it like stays and repayments.
- An unconfirmed repayment that never arrived keeps the day of the first try when the same amount is entered again later without a reload.
- Two amounts for the same families, the second entered after leaving Balances while the first is still being checked, store only one. It needs both within 15 seconds.
- In the sheet for repayments, a repayment whose reply was lost and which somebody then removed cannot be saved from the open sheet after an edit or with another amount. Closing the sheet and recording it again works.
