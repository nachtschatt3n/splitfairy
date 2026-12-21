# Security review pending

Planned reviewer is Antigravity. Bind the independent review to the candidate commit and digest.

This is the first feature in splitfairy that handles data from a third-party financial account, so the
review is not a formality.

Directed specifically at:

- **Containment.** A trip is one JSON document returned whole to every member, and `visibleTrip` redacts
  exactly one field of one entity. Verify that no Wise-derived value is stored on the trip, and that a
  careless future query would have to be written against a `wise_*` table *on purpose* to leak one.
- **The ignore fingerprint.** It exists so the app can remember "I decided this row is not a trip
  expense" without retaining the row. Verify it carries no amount, date or merchant, and that it cannot
  be brute-forced back into one given that a transaction id space is small and an attacker may know the
  profile id.
- **The credential.** Lane R owns whether a Wise token is stored at all. Verify whatever it chose against
  [data classification](../../security/data-classification.md), and specifically that no token reaches
  `localStorage`, a log line, an error message, a backup or the trip document.
- **Lifecycle.** Trip delete must clear rows for every user, not only the caller. Membership revocation
  must clear that user's rows. A link must not outlive the expense or the trip it refers to.
- **Degradation.** An unreachable Wise, an expired token and a revoked token must each fail closed and
  without disclosing which of the three happened to anyone but the owner.
