# Security review pending

Planned reviewer is Antigravity. Bind the independent review to the candidate commit and digest.

This is the first feature in splitfairy that handles data from a third-party financial account, so the
review is not a formality.

Directed specifically at:

- **Containment.** A trip is one JSON document returned whole to every member, and `visibleTrip` redacts
  exactly one field of one entity. Verify that no Wise-derived value is stored on the trip, and that a
  careless future query would have to be written against a `wise_*` table *on purpose* to leak one.
- **Ignored rows.** An earlier design stored a fingerprint for each. It could be brute-forced, so
  [decision 013](../../architecture/decisions/013-bank-links.md) stores nothing. Verify that only linked
  rows leave the browser, and that no part of the file stays on the device.
- **Deleted links.** Verify that backups are written with `VACUUM INTO`, so that a removed link is not in later backups. `secure_delete` only reduces what stays in the live file.
- **The credential.** This release has none. Verify that nothing asks for a Wise token and nothing calls
  Wise. R04 needs its own decision and review.
- **Lifecycle.** Trip delete must clear rows for every user, not only the caller. Membership revocation
  must clear that user's rows. A link must not outlive the expense or the trip it refers to.
- **The parser.** It reads an untrusted file in the browser. Verify its limits, and that no message, log or
  crash report contains a cell value.
