# Code review

**Approved** at pre-squash commit `cff25fc`, after two required changes.

1. Restoring an item deleted on the server reused its old ID and restarted its version, so an older edit from another device could overwrite the restored item, a repayment amount included. Restored items now get a new ID.
2. Open trip settings and exchange-rate forms silently reverted another organizer's change. They now send only what the person changed and refuse a clash. The overwrite predates this release.

Two smaller points were fixed with them: a lone traveller's wallet rename and the memory used by very large pages. Each fix has a test that fails without it. Open, not blocking: on a shared device, a rename whose second half fails in transit needs the form to be reopened.

Not done: receipt scoring was not repeated by the reviewers, no real photo or pair of real devices was used, and WebKit and Firefox ran only in CI.
