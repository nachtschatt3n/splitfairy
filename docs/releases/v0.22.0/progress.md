# Handover

Both parts are built on `release/v0.22.0`, which contains the released v0.21.0. B24 is at pre-squash commit `7fa8c99` and M02–03 at pre-squash commit `7b59663`.

At pre-squash commit `7b59663` the [code review](review-summary.md) approved with low findings, and the [security review](security-summary.md) and a rollback rehearsal required changes. All findings were fixed at pre-squash commit `b9c95b8`, where the code review and the rehearsal approved. The security recheck required changes for more late answers. They are fixed, and an independent check approved pre-squash commit `7673444`. Only records changed after it.

Locally, with one cached Chromium: type check, unit tests and build pass, the mocked browser suite passes with 236 tests, and the real-server suite passes with 117 tests at phone and desktop size and 5 skipped, which are written for other sizes. The rollback test runs the code of the tags v0.19.0 and v0.21.0; CI fetches every tag.

The account page was looked at in screenshots, 375 and 1366 px wide, in both languages, light and dark: three of the eight when it was built, the other five after the reviews.

WebKit, Firefox and tablets are left to CI. No real phone was used.

CI on the integrated commit and deployment are outstanding until [metrics](metrics.json) says released. The skill for assistants changed one line, the path to the access tokens, so copies of it outside this repository need the same change.
