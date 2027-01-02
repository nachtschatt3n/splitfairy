# Code review

**Changes required** at pre-squash commit `8d356eb`. **Approved** at pre-squash commits `d6efbd5` and `9cfc868`.

| Severity | Finding | Fix |
|---|---|---|
| High | A credit for another family, a person or a plan opened as an ordinary item. Choosing the same split again moved money. | It is marked, left out of the goods and keeps its split. In older expenses it is recognised by the credits read from the receipt. |
| High | An older receipt for a plan that was edited since could not be saved. | It takes the plan as it is now, and is divided again if other people join it. |
| Medium | An untouched older receipt said that its split was for 0.00. | All items like the receipt are counted. |
| Medium | After somebody changed families, a change to one item moved the others without a word. | The form says that the families of today count. |
| Medium | A comparison named an item by the split of the receipt. | Each item is named by its own split. |
| Low | A review was stuck when its plan was deleted. | The removed plan is shown and another choice is possible. |
| Low | One assertion could not fail, and risky paths had no tests. | Literal values, and tests for each finding. |

The first approval had four rare cases: a discount taken for a credit, a shared credit rounded to the payer, the payer of a refund, and a plan whose people change their order. All are corrected and tested in the second.
