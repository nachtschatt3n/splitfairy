# Security review

**Security approved** at pre-squash commit `937bda7`, with one minor finding. **Privacy: changes required** at pre-squash commits `937bda7` and `b951c70`, and **approved** at pre-squash commit `90768f9`.

| Severity | Finding | Fix |
|---|---|---|
| High | The picture of a scrolled expense told by its position that the expense was linked to a Wise transaction. | The page is read as if nothing about Wise were on it. |
| High | After that fix, a gap at the end of the page told that the Wise form was open. | The card takes no room while the page is read. |
| Low | The name of a trip in an invitation stayed readable when it is also a label of the app. | Covered. |
| Low | A refused request from another site could write its address to the log. | The refusal ends the request. |
| Low | A small JPEG in thousands of passes kept the picture worker busy. Photos and receipt pages had the same weakness before this release. | More than 100 passes are refused everywhere. |
| Low | The picture of a receipt with rewards was cut off on a phone. | Corrected. |

Confirmed:

- **Access.** Only browser sessions send and read. Only the administrator reads reports and pictures. An unknown and a foreign report get the same answer.
- **Large bodies.** The sender is known before a large body is read, and the limits count for each account.
- **The picture.** No marked name, amount, note, address or photo was found in it, on any screen that was tried, in both languages, also for a viewer, offline, with refused changes and on an archived or overdue trip.
- **Request IDs.** An ID sent by a client is ignored. No log line contains a trip, a name or an address.
- **The copy for GitHub** has no sender, no text of the person and no picture.

Known limits are in the [privacy text](../../security/privacy.md) and the [follow-ups](improvements.md).
