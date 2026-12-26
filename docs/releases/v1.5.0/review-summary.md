# Code review

**Changes required** at pre-squash commit `570f4a1`. The corrections were **approved** at pre-squash commit `89dbd23`.

| Severity | Finding | Fix |
|---|---|---|
| Medium | A second link to a payment could hide the first, when a file and a fetch name different days. | Both are shown, unless another row within five days could own the link. |
| Medium | Kinds of transactions the app does not know counted as the person's own money. | They count as not read, and the screen says so. |
| Low | The test for a late answer could not fail. | It now uses a day of the trip and looks for the list itself. |
| Low | The keyboard focus was lost when the form opened. | The field for the key takes it. |
| Low | An old refusal stayed beside a good file, and the result was not announced. | Both corrected. |
| Low | A fetch held memory for a whole trip while it waited. | Only the two days of the trip are read, one fetch at a time. |

The approval had small notes on a log line, two words and a stale date after a removal elsewhere. They are corrected at pre-squash commit `71b6ffe`, also approved. One stays open: the hint that a statement file has the missing payments may be wrong for a kind the app does not know, see the [follow-ups](improvements.md).
