# Token accounting

Record one completed session per provider and session ID. Use the provider's
reported session totals and record whether the work completed, failed, was
blocked, or was cancelled. Use opaque session and agent IDs. Keep records,
provider exports, and raw evidence outside Git. The default local ledger is
`data/engineering/usage.json`, which is covered by the repository's existing
`data/` ignore rule.

## Record usage

The following example uses synthetic data. Save a record to a private JSON file
and run the collector from the repository root.

```json
{
  "release": "v0.16.9",
  "feature": "H04",
  "lane": "metrics",
  "agent": "worker",
  "session": "synthetic-1",
  "parent": {"agent": "coordinator", "session": "synthetic-0"},
  "provider": "example",
  "model": "test-model",
  "start": "2026-01-01T10:00:00Z",
  "end": "2026-01-01T11:00:00Z",
  "status": "completed",
  "tokenScope": "self",
  "tokens": {"input": 800, "output": 200, "cachedInput": 300, "reasoning": 50},
  "reportedCost": null,
  "commit": "aabbccd"
}
```

```sh
npm run metrics:collect -- /path/to/private-record.json
```

- Report UTC start and end times. Use `parent: null` for the coordinating
  session and `commit: null` when no commit is associated with the work.
- Use totals for the identified session's own activity. Enter each child session
  separately. When the source combines parent and child usage and provides no
  self-only count, use `tokens: null` for the session whose count cannot be
  isolated.
- Count input and output tokens once. Optional cached input and reasoning
  counts are subsets of input and output respectively. Use `tokens: null` when
  either total is unavailable. Use zero only when the provider reports zero.
- Use `reportedCost: {"currency": "USD", "amount": 0.02}` when the provider
  reports a session cost. Otherwise use `reportedCost: null`. Reports sum known
  costs by currency without conversion and show session coverage.
- Use identifiers made of letters, digits, periods, underscores, slashes, and
  hyphens, beginning with a letter or digit. Keep prompts, names, private paths,
  and raw logs out of the record. The collector reads the supplied JSON.

Retrying an identical record is safe. A conflicting record for the same provider
and session is rejected. Coordinate an intentional correction with the ledger
owner to preserve its provenance. Record a new attempt as its own session with `retryOf` set to the previous session ID. Include failed and cancelled attempts even when usage is unavailable.

The collector uses Linux `flock` on a shared local filesystem. A process exit releases the lock, including after an interrupted import. Leave the persistent lock file in place. Retry a busy import and check the ledger before resubmitting. For a legacy lock directory, first stop all writers, confirm the directory is empty and use `rmdir` before restarting collectors. Never mix legacy and current collectors.

For a separate private ledger, pass its path as the second argument. Keep its parent directory outside Git or under the ignored `data/` directory. For parallel work, set SF_USAGE_LEDGER to the same absolute private ledger path in every worktree.
