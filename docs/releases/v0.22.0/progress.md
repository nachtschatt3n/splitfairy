# Handover

Both parts are built on `release/v0.22.0`, which contains the v0.21.0 candidate. B24 is at pre-squash commit `7fa8c99`, and M02–03 is the commit that adds this record.

Locally, with one cached Chromium: type check, unit tests and build pass, the mocked browser suite passes with 207 tests, and the real-server suite passes with 117 tests at phone and desktop size and 5 skipped, which are written for other sizes. The account page was looked at in screenshots, 375 and 1366 px wide, in both languages, light and dark. Its new tests were shown to fail when the behaviour they cover is taken out: starting without a connection, coming back online, the keyboard's place, messages that stay in view, and the hold on updates.

WebKit, Firefox and tablets are left to CI. No real phone was used.

Reviews, CI on the integrated commit and deployment are outstanding until [metrics](metrics.json) says released. The skill for assistants changed one line, the path to the access tokens, so copies of it outside this repository need the same change.
