# Code review

**Approved** at pre-squash commit `511a939`, after required changes at pre-squash commit `02a8a0b`. The later fixes were reviewed on their own and approved at pre-squash commit `18472c8`.

The first round asked for five changes: one stalled upload kept other members waiting, the memory check in CI had little margin, a receipt resent across the version change was refused, a redirect of the vision model was not followed, and two new behaviours had no test that could fail. All are fixed. With glibc set to return freed memory, the busy case in the Linux image went from 430 to 284 MB.

Known and accepted: an expense voided in a trip that is over its size limit cannot be restored until something is removed. After a rollback, v0.19.0 refuses a resent receipt whose page is above 8 megapixels, although the receipt is already on the trip. The app shrinks photos below that size.

Not done: no real phone, camera, vision model or production proxy was used, and WebKit and Firefox ran only in CI.
