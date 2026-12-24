# Code review

An independent reviewer read four versions of the fix. The first was approved with follow-ups, the second needed a change, and the third and the final one at pre-squash commit `c111f03` were **approved**. Only records changed after it.

| Severity | Finding | Fix |
|---|---|---|
| Medium | A tab chosen during the step was put back, and a window opened on it closed. Older than this release. | The landing is ignored while a newer address waits. |
| Low to medium | With only a window waiting, a real back press during the step was ignored. Introduced by the second version. | Only a waiting address counts. |
| Low to medium | Going to another tab and back left the wrong address. Older than this release. | The address is worked out when it is written. |
| Low to medium | The new tests depended on 400 milliseconds. | They hold the step and release it themselves. |
| Low | A refused history change could switch the back button off until a reload. Introduced by the third version. | The count is cleared before anything runs. |
| Low | A window's entry could be added while the page reloads. | It is not added then. |

Open, low, and introduced by this release: Chrome may skip the entry of a window that opened during the step and was not touched. A back press then leaves the app. This comes from Chrome's documentation and was not tried on a device, see the [follow-ups](improvements.md).

Every fix but the last has a test that fails without it. Locally, 1,315 unit tests and 517 browser tests in Chromium passed, 2 and 5 were skipped.

A test about receipt drafts had failed on a dependency update. It left the page before the drafts of a lost trip were deleted, and gave access back at once. It now waits for the deletion and checks it. In the app the deletion is made up for at the next start.

Not covered: a real phone, and the points in the [follow-ups](improvements.md). The reviewer read the code and did not run the tests.
