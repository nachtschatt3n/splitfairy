# Follow-up owner

The coordinator owns these. Record defects and automate a regression for each reproducible failure. Recheck at the next release.

- Exercise a rollback in production once, at a quiet time and with a fresh backup.
- Try two physical phones: one offline change that reaches the other, and one conflicting edit.
- Let someone outside the project read the German texts, and someone else the wording of the question about double entries.
- Rehearse the loss of the storage that holds the off-volume backups.
- Compare the first import of a real Wise statement with the [accepted columns](../v0.23.0/acceptance.md#what-the-parser-accepts).
- The base image has one accepted finding with an end date. Look for a fixed image by mid-January 2027, see the [release gate](../../engineering/release-gate.md).

## Known limits of this version

- A stranger who knows an address can keep its owner out of sign-in by code for up to an hour. Sessions and administrator links still work.
- With open sign-up, attachments have no limit per account.
- Two repayments between the same families can be stored as one if the first got no answer and the second is entered within 15 seconds, after leaving Balances in between. The list of repayments shows what is stored.
- Creating a trip can double it after a lost reply.
- An upload that gets no answer holds back the edits of that trip, and of the trips after it, for up to three minutes.
- A packing item added for everyone and then limited to the own family, both offline, can be visible to the others for a short time, or longer if the connection drops in between.
- A voided expense cannot be restored once its receipt was discarded.
- After going back to an older version, a stay whose cost took over a receipt can sometimes not be saved.
- On a real Android phone, pressing back can leave the app if a window was opened right after another one closed and was not touched. This was not tried on a device. Automated tests in Chromium cover the rest of the change in v0.24.2.
- Somebody who loses access to a trip and closes the app at that moment keeps its receipt drafts on the device until the app is opened online again.
- Receipt reading was measured on synthetic receipts only.
- Without `OLLAMA_URL`, receipt photos go to a built-in private address (H20).

Details and further follow-ups: [v0.20.0](../v0.20.0/improvements.md), [v0.21.0](../v0.21.0/improvements.md), [v0.22.0](../v0.22.0/improvements.md), [v0.23.0](../v0.23.0/improvements.md), [v0.24.0](../v0.24.0/improvements.md), [v0.24.1](../v0.24.1/improvements.md) and [v0.24.2](../v0.24.2/improvements.md).
