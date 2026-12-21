# H16 handover

Merged to main as b65b07e ("Make get_trip survive a client that truncates", PR #96), with the skill
update 3936aed on the same branch.

Changes: `apps/server/src/mcp.ts` (compact serialisation, section ordering, `summary`, `sections`,
`id` alias, entity-guide corrections for `stay.expenseId` and the absent expense `currency` field),
`tests/mcp.test.ts` (six regression cases), `skills/splitfairy/SKILL.md` (the rules an agent needed to
avoid the misreading).

Production was running v0.17.1 at `sha256:fd8b57b4a41cea6ede9ef98de8bf5e66e27c7ed29070276fb9120039463261a6`
when this release was cut. Shared implementation usage appears in the [integration record](../integration.md).
