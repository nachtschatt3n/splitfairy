# Code review pending

Planned reviewer is Claude. Bind the independent review to the candidate commit and digest.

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
[decision 013](../../architecture/decisions/013-bank-links.md).

## What the reviewer should attack

Containment first and hardest, because it cannot be retrofitted: whether any Wise-derived byte can reach
a second trip member through the trip document, the SSE stream, an export, a backup, an error message or
the MCP surface. Then whether linking can move a settled balance under any ordering. Then whether a
row that was not linked can leave the browser.
