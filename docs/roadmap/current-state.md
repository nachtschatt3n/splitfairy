# Current state

**Three releases have shipped since this document last said otherwise.** It claimed v0.16.9 was in
progress while v0.16.9, v0.17.0 and v0.17.1 had all been tagged, promoted and read back in production.
Treat a stale current-state file as the most expensive kind of documentation defect: it is the one a
fresh agent reads first.

| | State |
|---|---|
| Latest released | **v0.17.1**, commit `158622ce`, image `sha256:fd8b57b4…`, running in production |
| In progress | **v0.17.2** — `get_trip` survives a truncating client ([plan](../releases/v0.17.2/plan.md)) |
| Next | **v0.17.3** — iPhone Duo outer display ([plan](../releases/v0.17.3/plan.md)) |

Registry read-back on 2026-12-21 confirms the deployed digests for v0.17.0 and v0.17.1 match their
release records exactly. v0.16.9's record had never been closed out; its digest is recorded from the
registry rather than attested at release time, and is labelled as such.

No candidate is approved by this document. Do not infer approval from completed features, candidate
tags or passing local tests. Compare git status and HEAD before resuming.

## What the last three releases changed about the ledger

v0.17.0 introduced one EUR **or** USD ledger per trip with foreign entry recorded alongside it.
`total`, `payers`, `lines` and `allocations` are always trip-currency cents; `entryCurrency`,
`entryTotal` and `entryRate` record only what was typed, and conversion happens exactly once, at save.
Never reinterpret legacy EUR balances as USD. v0.17.1 extended the same rule to receipts, which are
now read in the currency printed on them.

## What was audited, and what the audit got wrong first

The capability questions behind v0.17.4 and beyond were answered by reading the code, twice. The first
pass read a worktree pinned to v0.16.9 — three releases stale — and concluded with citations that
foreign-currency entry did not exist at all. It does; it shipped in v0.17.0. The second pass ran against
the candidate, and its adversarial verifiers then refuted **41 of 180 claims**, including a proposed fix
that `style.css` would have hidden on the one device that has the problem.

The roadmap written from that audit was then verified in turn, and **ten of its own claims did not
survive** — including two that inverted a meaning: it said the update check does not use the
service-worker API when the apply path does, and it said `currencySymbol` crashes on an unknown currency
when it silently renders `undefined`. Both are corrected in the [work queue](backlog.md), which also
records that it paired two different amounts (`€30.10` and `50,00 €`) as if they were one, taken from
two different tests.

Three rules came out of that, and they are in the work queue: check `git rev-parse HEAD` before trusting
any file:line; treat a claim of absence as the expensive one, because a plan gets written on it; and do
not restate a finding you have not opened the file for yourself — a summary of a summary is where the
inversions came from.

## Open, and where it is tracked

The [work queue](backlog.md) carries the open items with their lane IDs. The two that touch money or
the ledger are **B21** (the trip-settings "Turn off" control does not gate foreign entry outside MCP
`add_expense` — a control that does not control) and **D12** (deskew receipt images; measured, not
guessed, by the photo tier of `npm run receipts:score`).

The [review TODO](review-todo.md) tracks independent sign-off and operational checks. Read the
[verification record](../testing/review-regressions.md) before selecting further work.
