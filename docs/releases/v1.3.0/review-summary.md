# Code review

The crash reports were reviewed first, together with an earlier question about the size of the screen alone. The general question about how the app is used came later and was reviewed by itself.

## Crash reports

**Approved** at pre-squash commit `48d04ac`, with two minor findings. The corrections for all three reviews were **approved** at pre-squash commit `57f66e7`, with two minor findings.

| Severity | Finding | Fix |
|---|---|---|
| Low | 100 invented crashes kept a new real one out for the rest of the day. | At most 50 of them a day have no known line in the source. |
| Low | No test covered an answer that turns to no while a size is coming in. | Tested. |
| Low | A flood of invented reports fills the memory until the next write, and a new real crash in that time leaves no trace. | Open, see the [follow-ups](improvements.md). |
| Low | "Equal ones share a line" was not exact. | The text says "at the same position". |

## How the app is used

**Changes required** at pre-squash commit `de140be`, because of the first finding. The corrections were **approved** at pre-squash commit `7bc4b79`. After that one line of the [guide for the administrator](../../operations/analytics.md) and a comment were corrected.

| Severity | Finding | Fix |
|---|---|---|
| High | It was counted whether the app is installed, and the question did not say so. | It is no longer counted. The operator had approved the question word for word. |
| Low | A finished day was lost when the server refused it for the moment. | It waits when the answer says that nothing was taken. |
| Low | After a rollback the counts stay on the device. | Open, see the [follow-ups](improvements.md). |

## The name of the page in a report

CI found that a crash in the first moment of a page had no page in its report. The first fix was reviewed at pre-squash commit `3b932ec`: **changes required**. The correction was **approved** at pre-squash commit `ca6104d`. After that only documents changed.

| Severity | Finding | Fix |
|---|---|---|
| Medium | With the first fix, a crash in an open form named the page below it. | It names the form. A unit test and a browser test fail without the correction. |
| Low | These records did not mention the change. | Added. |
| Low | If a form closes and the page below fails in the same step, the report names the form. | Accepted. It is rare, and the form is what the person was using. |

Not covered by the reviews: the image build with its check for source maps, a real iPhone, and Firefox outside CI.
