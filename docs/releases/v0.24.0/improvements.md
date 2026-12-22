# Follow-up owner

The coordinator owns these. Record defects and automate a regression for each reproducible failure. Recheck at the next release.

- After the first trip with real use, count how many questions were answered with "keep both". If most were, tighten the rule for one day apart or for equal categories. Use the operator's own observation, no tracking.
- Copies of the assistant skill outside this repository need the new text at the release.
- An expense with a receipt cannot have its amount edited. A merge makes such expenses more common. Consider allowing it for a single item.
- An app from before v0.24.0 still rebuilds the cost of a stay from its guests if the cost has no receipt, also when others share it. The server cannot tell that from a wish. Check after the release that the devices have updated.
- After a rollback, the older app shows the reason of a refused answer as a technical list in English. That text cannot be changed any more.
- If the reply to an answer is lost and the server is rolled back before the retry, the app says that nothing was changed although it was. No data is lost. It needs both within minutes.
- A voided expense cannot be restored once its receipt was discarded, also without this feature. Consider returning a discarded receipt to its expense.
- On a shared device, "Two payments" is not stored if the entry itself had already arrived with a lost reply. The question then stands under Spend.
- On a shared device, if the reply to "One payment" is lost and the other answer is pressed before the trip refreshes, the form keeps saying that the item changed elsewhere. The expense is saved once and closing the form shows it. Keep the first attempt beside the latest one.
- Ask two people who did not build it, one per language, what each button will do before they press it.
