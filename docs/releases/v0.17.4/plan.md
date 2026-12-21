# v0.17.4 candidate: four small frictions

Each item uses machinery that already existed. No schema, API or money-arithmetic change. Gates are in [acceptance](acceptance.md).

- **C15** The app reopens the last trip on an online start at `/`, on personal devices only. `/trips`, deep links and sign-in links are unaffected. A waiting invitation comes first. A trip the account can no longer read is forgotten.
- **C16** The app checks for a new version when it starts. It reloads itself at most once per new version and three times per session, then offers the button, so it cannot loop. A waiting sign-in link or an open sheet is not reloaded away.
- **M01** The trip list shows the signed-in name and email, and opens the name sheet. The sheet no longer says "Welcome" to someone changing an existing name.
- **L01** One formatter serves the app and the reminder email. **Visible change:** euro amounts in reminder emails read `€50.00` instead of `50,00 €`.

Also here, because every later pull request depends on it: the record-checker suite builds its own synthetic repository. It used the live v0.17.2 record, so tagging that release would have failed all 13 of its cases.

v0.17.3, the iPhone Duo layout, has not started. It opens with a measurement on a device or simulator that was not available. This release goes first, and that layout will take a later version number.
