# Code review

This covers the crash reports, and an earlier question that asked only about the size of the screen. The general question about how the app is used, its counting and its overview (P06, P07) are **not reviewed yet**.

**Approved** at pre-squash commit `48d04ac`, with two minor findings. The corrections for all three reviews were **approved** at pre-squash commit `57f66e7`, with two minor findings. After that only documents changed.

| Severity | Finding | Fix |
|---|---|---|
| Low | 100 invented crashes kept a new real one out for the rest of the day. | At most 50 of them a day have no known line in the source. |
| Low | No test covered an answer that turns to no while a size is coming in. | Tested. |
| Low | A flood of invented reports fills the memory until the next write, and a new real crash in that time leaves no trace. | Open, see the [follow-ups](improvements.md). |
| Low | "Equal ones share a line" was not exact. | The text says "at the same position". |

Not covered by the reviews: the image build with its check for source maps, a real iPhone, and Firefox outside CI.
