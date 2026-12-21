# H16 handover

The release record and the code sit on the same candidate; this file describes the candidate, not the
branch it arrived on. An earlier version named `b65b07e` and the branch commit `3936aed`, which is no
longer an ancestor of anything after PR #96 and PR #97 were squash-merged.

Shipped in this candidate:

- `apps/server/src/mcp.ts` — compact serialisation, money sections before the itinerary, the leading
  `summary`, the optional `sections` filter, `id` as an alias for `trip_id`, per-status expense counts,
  and entity-guide corrections for `stay.expenseId`, the absent expense `currency` field, and
  `entryTotal`'s unit — integer cents, with the worked example, after an assistant read 7950 as 7,950.
- `tests/mcp.test.ts` — **seven** new cases in the `get_trip survives a client that truncates` block,
  alongside the six pre-existing MCP cases, thirteen in the file.
- `skills/splitfairy/SKILL.md` — the rules an agent needed in order not to repeat the misreading, and
  separately (PR #98) the removal of a named deployment from a public repository.
- `package.json` — `metrics:collect` removed, which had pointed at a file PR #93 deleted, and
  `record:check` added for the new release-record checker.
- `scripts/engineering/check-release-record.ts` — new, and not in the image.

Production was running v0.17.1 at
`sha256:fd8b57b4a41cea6ede9ef98de8bf5e66e27c7ed29070276fb9120039463261a6` when this release was cut.
The commit and digest that shipped are in [metrics](metrics.json). Shared implementation usage appears
in the [integration record](../integration.md).
