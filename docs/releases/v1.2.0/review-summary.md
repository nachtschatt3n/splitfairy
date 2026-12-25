# Code review

**Changes required** for the first finished build, pre-squash commit `937bda7`. The corrections were **approved** at pre-squash commit `b951c70`, with three minor findings. Two of them were fixed after that, and the last changes were **approved** at pre-squash commit `90768f9`. Unsent text that is only in memory is recorded in the [follow-ups](improvements.md).

| Severity | Finding | Fix |
|---|---|---|
| High | A browser test of this release failed every time, because the name of a trip had become wider than its box. The page looked right. | The name is marked on the element that was there before. |
| Low | Feedback that could not be sent was lost when the app updated itself. | The update waits and is offered instead. |
| Low | A report that was sent again with other words stayed "done". | It is open and announced again. |
| Low | An address lookup that is switched off wrote an error line. | It writes none. |
| Low | Guards for a change of account were not tested. | Tested. |
| Low | When a form closes by itself below the feedback form, the back button does nothing once. | Open, see the [follow-ups](improvements.md). |

Before anything was built, four reviews read an earlier and larger plan: product, privacy, fit with the code, and the picture in real browser engines. The crash monitor and the screen sizes then moved to v1.3.0, and [decision 018](../../architecture/decisions/018-feedback-and-monitoring.md#rejected) names what was dropped.

Not covered: a real iPhone, and Firefox outside CI.
