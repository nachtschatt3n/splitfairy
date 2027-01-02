# Security review

**Approved** at pre-squash commit `e50b643`, with five small findings. All are corrected.

| Finding | Fix |
|---|---|
| The history did not name a change of the normal split. | It has words of its own, in both languages. |
| An assistant could not see that the setting was used. | `add_expense` says so. |
| A damaged review on the device could stop its screen. | The note is checked when it is read. |

The other two are the first and third of the [code review](review-summary.md). Covered: who may change the setting, its values, waiting changes, saved expenses and open reviews.
