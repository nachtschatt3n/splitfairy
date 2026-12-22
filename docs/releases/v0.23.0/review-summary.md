# Code review

**Approved** at pre-squash commit `4e81462`, on the condition that the header of a real English statement is confirmed before release. The operator waived that condition on 22 December 2026, so the format is still unconfirmed. A file that differs is refused, and no balance can change. Two low findings:

| Finding | Fix |
|---|---|
| No test noticed when money that comes back got the wrong sign in the shop's currency. The code was right. | Tested. |
| Whether `Amount` includes the fee was assumed and not listed as open. | Listed in the [handover](progress.md). |

A rollback rehearsal with real builds of v0.22.0 and this version approved the same commit. Its one low finding is in the [follow-ups](improvements.md).

Not covered: a real statement, WebKit, Firefox, a real phone, dark mode, and a backup in the real container.

## How this design was chosen

Four proposals were written independently from deliberately opposed angles — privacy-first,
minimal-change, reconciliation-experience and rate-fidelity — and scored by three judges on privacy,
money invariants and whether one person can maintain it.

| Design | Privacy | Invariants | Effort | Fit |
|---|---|---|---|---|
| Privacy-first — Wise never reaches the server | 9–10 | 9 | 8–9 | 6–7 |
| Minimal change — one `wiseRef` on `Expense` | 4–6 | 7–9 | 9–10 | 8 |
| Reconciliation workbench | 7–8 | 6–9 | 3 | 9 |
| Rate fidelity — the Wise rate overrides | 7 | **0–6** | 2–4 | 5–7 |

**Rate fidelity was rejected by all three judges for the same reason.** Linking rewrites a posted
`total`; `sameExpenseSplit` compares `a.total === b.total`, so the change re-runs `allocateExpense`
against today's families and moves a settled balance. One judge scored its invariants zero.

**Minimal change was ranked first by one judge and last by another on a single fact**: it puts a
replayable Wise Bearer token in `localStorage`, which contradicts
[data classification](../../security/data-classification.md) on its face. Its own set-once guard also
rejects a null-to-value transition, which forbids the main case — linking an expense that was typed by
hand during the trip.

**Privacy-first won two judges and was rejected by the operator**, for the flaw both remaining judges
also named: the link lives in one browser profile with no sync and no server copy.

So: the workbench's containment and its many-to-many links, made durable server-side, with the
credential question isolated in lane R. The detailed design is
[decision 014](../../architecture/decisions/014-bank-links.md).
