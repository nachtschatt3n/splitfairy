# Code review

**Changes required** at pre-squash commit `8a40258`. The corrections were **approved** at pre-squash commit `30695c5`.

| Severity | Finding | Fix |
|---|---|---|
| Medium | A sentence in the privacy page was no longer true. | It now speaks of accounts at Wise. |
| Medium | A rate above one lost its last digit when it was taken while the field was turned round. | The rate is stored as Wise gave it, until somebody types. |
| Low | A double click could take a rate nobody had read. | It can be taken after 0.6 seconds. |
| Low | The keyboard focus left the dialog. | One button for both steps, never disabled. |
| Low | The monitoring page did not name the switch for the rate. | Added. |
| Low | A double click on "Use this rate" asks Wise again afterwards. The field stays right. | Open, see the [follow-ups](improvements.md). |

The review of the corrections was by reading, without running tests.
