# Security review

**Changes required** at pre-squash commit `7b59663`. All four findings are fixed. **The recheck is pending.**

| Finding | Severity | Fix |
|---|---|---|
| A late answer to saving the name or language was applied to whoever was signed in by then. The next person saw the name and email of the one before, and the language stayed on a shared device. Sessions and trips were not exposed. | medium | An answer is dropped once the account has changed or signed out, on the account page and in the first question about the name. |
| After a start without a connection, switching off offline access left the account page stuck. | low | Reconnecting works on a shared device too, and leads to the person or to the sign-in. |
| The acceptance criterion for v0.21.0 was wrong. | low | Reworded. |
| The handover claimed more looked-at pictures than there were. | low | The rest was looked at. |

The same pattern was then looked for elsewhere. Four more late answers are now dropped: a trip list that failed, which signed the next person out; a second sign-out; a trip list; and a newly created trip. Each has a test that was shown to fail without its guard.

The review found nothing in who may change rates, in malformed or oversized rates, in the checks for assistants, or in tokens left behind after signing out. An empty local database named after the account's ID stays on the device, as before. No dependency changed.

Not covered: WebKit, Firefox, a real phone, a real vision model and a scan of the dependencies for known vulnerabilities.
