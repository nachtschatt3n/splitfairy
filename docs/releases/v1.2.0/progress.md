# Progress

Planned on 25 December 2026. The base is the released v1.1.0, commit `98b60a0`.

| Part | Scope | Status |
|---|---|---|
| Shared contract | The fields of a report, the screen names, the request patterns, the limits, the number, the two tables and the texts of refusals. `packages/domain/src/reports.ts` | Built and [reviewed](review-summary.md) |
| P02 | Request IDs, and a log line for each failed request | Built and [reviewed](review-summary.md) |
| P04 | Feedback with a number, the overview and the mail | Built and [reviewed](review-summary.md) |
| P05 | The picture in a report | Built and [reviewed](review-summary.md) |
| Records | [Decision 018](../../architecture/decisions/018-feedback-and-monitoring.md) is written. The texts it names under "Consequences" say what the code does, and a test compares the privacy text with the fields | Written and compared with the code in the reviews |
| CI, release | CI and the rollout. Live since 25 December 2026, 21:09, with the tested image and no error in the log | Released |
