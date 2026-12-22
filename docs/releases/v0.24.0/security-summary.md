# Security review

**Approved** at pre-squash commit `a0cdcbe`, with one low finding, fixed: finding the pairs had no limit on the comparisons. A member could enter thousands of expenses of one amount and day that do not match, and the screens of everyone on the trip would freeze. 16,000 of them took 12 seconds. The search now ends after two million comparisons, latest first. The independent check of the fixes at pre-squash commit `754f902` **approved** them, security included.

Confirmed:

- **Rights.** Each answer needs the right to edit or void the expense it changes, checked again when it is written. A merge needs both.
- **Exception for receipts.** Only the answer itself can use it, with the server's own list. IDs from a client are never used.
- **Private data.** Wise links move without a trace. Responses, lengths, revisions and events are identical with and without links, for all three answers.
- **Trust in the client.** The server uses only the IDs and versions, and the notes of a merge.
- **Limits.** At most 20 listed expenses, 2,000 stored answers and 10 receipts. An answer may use the space reserved for voiding, no more.
- **Assistants.** No tool gives an answer about two saved expenses. `possible_duplicates` holds only what the member can read, with a note to ask the user.
- **Shared devices.** Nothing is stored there, and no log line was added.

One fix after the review touches the server: a stay can no longer change the split of a cost that has a receipt. It only refuses more than before.

Not covered: attack inputs, differences in response time caused by Wise links, and a test that sends an answer with a personal access token. The last uses the same checks as a session.
