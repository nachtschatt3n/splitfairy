# Code review

**Changes required** at pre-squash commit `a0cdcbe` by the reviews of the ledger and the web app. The rehearsal of upgrade and rollback approved it with two low findings. All are fixed, each with a test that fails without the fix. An independent check **approved** the fixes at pre-squash commit `754f902`. It left one low finding, in the [follow-ups](improvements.md).

| Severity | Finding | Fix |
|---|---|---|
| High | On a personal device, comparing a newly typed expense fell back to the start with "has just changed" as soon as it was synchronized. The queued copy only had its fields in another order. | Both copies are read through the schema before they are compared. |
| High | On a shared device, a form whose reply was lost asked whether the entry was a double of itself, and then could not be saved. | The form knows the ID it saves, and repeats the first attempt once the entry is in the trip. |
| Medium | After an answer, a stay could point to a cost shared by people who are not staying. The next edit of the stay moved balances. | The form leaves such a cost alone, and sends any other only if it was changed there. The server refuses a changed split for a cost with a receipt. |
| Medium | The answers before saving skipped the check for a title. The entry was refused later and could not be corrected. | They check the form as Save does, and also refuse a title of spaces. |
| Medium | An edit made on top of a merge that was refused could never be sent, because it named the receipt of the merge. | A reviewed edit names the receipts the expense has on the server. |
| Low | The confirm step told people to discard the receipt, and that the expense can be restored. After the first, the second is impossible. | Said in both languages, and in decision 016. |
| Low | Members were told to merge although only an organizer could. | The text depends on who may merge, and on the number of receipts. |
| Low | Two tests did not prove their names: a full trip, and "keep both" after a void. | Both fail now when the code is wrong. |
| Low | The documents named the limit of a rollback too narrowly. | Corrected here and in decision 016. The rollback test uses a receipt of five items. |
| Low | After a rollback, a refused answer showed the validation as raw text. | A plain sentence in both languages, tested with the refusal of the older versions. |

The ledger review changed the server and the rule in 23 places. The tests noticed 20. Two of the others are the test findings above. The third is harmless, because a second check asks for the same right.

The rehearsal used real builds of v0.23.0 and this version, with 47 checks over the API and 30 in installed apps. Balances were equal after every step.

Not covered: WebKit, Firefox, a real phone, a screen reader, real builds of v0.21.0 and v0.22.0, the scheduled backup in the container, and the check with two people who did not build it.
