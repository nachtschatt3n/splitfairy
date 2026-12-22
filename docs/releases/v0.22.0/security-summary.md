# Security review

**Approved** at pre-squash commit `7673444`, by an independent check of the last fixes, after changes required at pre-squash commit `7b59663`. All four findings are fixed. The recheck at pre-squash commit `b9c95b8` confirmed that and **required changes** for more cases of the same kind. They are fixed too.

| Finding | Severity | Fix |
|---|---|---|
| A late answer to saving the name or language was applied to whoever was signed in by then. The next person saw the name and email of the one before, and the language stayed on a shared device. Sessions and trips were not exposed. | medium | An answer is dropped once the account has changed or signed out, on the account page and in the first question about the name. |
| After a start without a connection, switching off offline access left the account page stuck. | low | Reconnecting works on a shared device too, and leads to the person or to the sign-in. |
| The acceptance criterion for v0.21.0 was wrong. | low | Reworded. |
| The handover claimed more looked-at pictures than there were. | low | The rest was looked at. |

The same pattern was then looked for elsewhere, and four more late answers were dropped: a trip list that failed, which signed the next person out; a second sign-out; a trip list; and a newly created trip. That search was not complete. The recheck found, all older than this release:

| Finding | Severity | Fix |
|---|---|---|
| After changing a member's role and signing out, a late answer showed the member's name or email to the next person. | medium | A message is dropped unless the person it is for is still signed in. This is decided in the one function that shows messages, not at each place. |
| A message on screen while signing out stayed on the sign-in page. | medium | Signing out clears it. Only the notice that a session has ended remains. |
| A late answer could ask the next person the first question about the name, or close their trip after a deletion. | low | Dropped in the same way. |

While fixing these, one more was found: photos and documents still to be sent, when several were chosen, would have been sent by the next person. The rest is now left unsent. Each fix has a test that was shown to fail without it, except the same guard for place photos, documents on a stay, several photos of one receipt, an invitation and reconnecting.

The last check left five low findings. None shows anything of another account. They are in the [follow-ups](improvements.md).

The review found nothing in who may change rates, in malformed or oversized rates, in the checks for assistants, or in tokens left behind after signing out. An empty local database named after the account's ID stays on the device, as before. No dependency changed.

Not covered: WebKit, Firefox, a real phone, a real vision model and a scan of the dependencies for known vulnerabilities.

After that approval the image scan failed on CVE-2026-146838 in the C library, for which Debian 13 has no fix. The exception for it, described in the [plan](plan.md), was reviewed separately and **approved** at pre-squash commit `e905882`. The fault needs a locale that uses CP1255 or CP1258. Neither the image nor the running deployment, which has the same library, contains any locale. Another finding, version or package and an expired date still fail the scan. Two low findings, both about wording, are fixed. A release tag promotes an image without scanning it again, as before.
