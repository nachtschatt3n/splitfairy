# Security review

**Changes required** at pre-squash commits `8d356eb` and `d6efbd5`. **Approved** at pre-squash commit `9cfc868`.

| Severity | Finding | Fix |
|---|---|---|
| High | The check of credit notes, added after the first review, could stop the server for seconds with one long expense. | The families that bear the goods are worked out once for each expense. |
| Medium | A comparison named an item by the split of the receipt. | Each item is named by its own split. |
| Medium | A stored split could have the right cents under a wrong name. | Its parts must fit the named option, without repeated people or families. |
| Low | The protection of a payer's credit could be avoided with a marked line. | The server drops the mark from credits. |
| Low | A wrong note on a credit was stored, and could stop a valid expense. | It is dropped. |
| Low | Line IDs chosen by a client could mix with names in the editor. | They have a prefix. |
| Low | The list of family amounts in a split had no limit. | At most 100, and only families of the trip. |

Covered: who may change an expense, balances, history, restoring and merging, waiting changes, bad input and computing time. One small note stays open, see the [follow-ups](improvements.md).
