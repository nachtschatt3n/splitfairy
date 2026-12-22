# Security review

**Approved** at pre-squash commit `4e81462`, with one low finding, fixed: the documents did not say that a removed link stays in SQLite's write-ahead log until it is written over. Only someone with access to the data volume can read it, and new backups do not contain it.

Not covered: a real statement, whether Safari shows an old screen when going back after signing out, a backup in the real container, and the logs of a proxy.

This is the first feature that handles data from a third-party financial account. The review was directed at:

- **Containment.** A trip is one JSON document returned whole to every member, and `visibleTrip` redacts
  exactly one field of one entity. Verify that no Wise-derived value is stored on the trip, and that a
  careless future query would have to be written against a `wise_*` table *on purpose* to leak one.
- **Ignored rows.** An earlier design stored a fingerprint for each. It could be brute-forced, so
  [decision 014](../../architecture/decisions/014-bank-links.md) stores nothing. Verify that only linked
  rows leave the browser, and that no part of the file stays on the device.
- **Deleted links.** Verify that backups are written with `VACUUM INTO`, so that a removed link is not in later backups. `secure_delete` only reduces what stays in the live file.
- **The credential.** This release has none. Verify that nothing asks for a Wise token and nothing calls
  Wise. R04 needs its own decision and review.
- **Lifecycle.** Trip delete must clear rows for every user, not only the caller. Membership revocation
  must clear that user's rows. A link must not outlive the expense or the trip it refers to.
- **The parser.** It reads an untrusted file in the browser. Verify its limits, and that no message, log or
  crash report contains a cell value.
