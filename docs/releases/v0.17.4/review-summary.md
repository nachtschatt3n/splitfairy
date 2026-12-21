# Code review

**Approved**, after one required change.

The first review found that a waiting sign-in link was lost when the app checked for an update on returning to the front, although the plan said it could not be. It also raised four smaller points. The link, text typed during a download, an interrupted start at `/` and a confirmation that never faded are fixed, each with a test shown to fail without its fix except the confirmation wording. The re-review approved the fixes.

Open, none blocking: after a start with the API unreachable, a later update returns to the first section instead of the open one; three reporting branches of the record checker have no test. After approval only a test and these records changed: the test read the trip address before WebKit had updated it.
