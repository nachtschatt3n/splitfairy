# Code review

**Approved** at pre-squash commit `e50b643`, with five small findings. All are corrected and tested.

| Finding | Fix |
|---|---|
| An assistant that named people without an option got the split between families. | The option follows from what is given. Values need a named option. |
| The split options closed while somebody typed their first share. | They stay open. |
| A review from v1.6.0 began the split of a single item with the new setting. | It begins between the families. |
| The error for a trip without people did not say what to do. | It does. |
| No test covered waiting changes and comparisons. | Added. |
