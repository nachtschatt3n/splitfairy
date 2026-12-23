# v0.24.1 candidate: fixes before v1.0.0

H19. The whole app was reviewed before v1.0.0, across features and not release by release. It found faults that the reviews of single releases had missed. This release fixes them and adds no feature. It builds on v0.24.0. Gates are in the [acceptance](acceptance.md).

**Working with a bad connection**

- A connection that is up but passes no data no longer keeps people out of a saved trip.
- Changes made offline are sent for every trip, not only the open one, and the trip list shows which trips still have some.
- "All synced" is not shown while this account has unsent work, also after signing in again.
- One receipt photo that fails no longer holds back the other changes. A waiting photo can be discarded.
- Changes to an archived or read-only trip say why they were refused, and can be discarded.
- Settings changed offline after another change of one's own are not refused as a conflict any more.

**Entering things**

- An "Adjustments" split keeps the people it had when its amount is corrected.
- Saving again after a lost reply does not add a person, plan or list item twice.
- Undoing a tick at once is not lost.
- A stay or repayment changed after a lost reply can be saved. A different repayment never replaces an unconfirmed one.

**Server**

- Deleting one attachment cannot remove another that is just being uploaded.
- Invitation emails have a daily limit for each sender, trip and address.
- The answer to a sign-in request does not depend on the mail server or on who has access.
- Wrong codes of a stranger no longer block a correct code requested in another browser.
- Uploads are refused while there is still room for the next backup.
- A document with a long name and an emoji can be downloaded.

Two small tables are added. Earlier versions ignore them. No stored amount is changed.
