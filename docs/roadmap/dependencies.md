# Integration order

The coordinator fixes the domain contract before parallel edits. Land H01–10 first. A owns memberships
used by C replay and E access controls. B owns historical splits and ISO currency used by D review, E
reports and server reminders. F validates restores before any migration. G independently exercises the
assembled candidate. H verifies evidence and counts costs from all sessions once. Resolve overlapping
edits with the coordinator before merging.

Two lanes were added after the original order and sit outside it:

- **J (device layout)** depends on nothing and nothing depends on it. It touches presentation only, so
  it can land between any two milestones. Its first step is a measurement, not code.
- **K (the assistant surface)** depends on B for currency semantics — an MCP tool that reports money
  must report the ledger's own units — and on nothing else. Changes here reach an agent only when a new
  image is promoted, so a K item is not delivered when it merges. A consuming host may also pin each
  tool by name in an allowlist, which makes a NEW tool name a coordinated change and an optional
  argument on an existing tool a free one; prefer the argument.

## Can lanes run in parallel?

Yes, and it is already the practice: one coordinator plus up to three workers, each in its own worktree,
with the coordinator reserving the shared types and the integration record and serialising schema
changes (see [parallel development](../engineering/parallel-development.md)).

The real constraint is not the lane letters, it is that **every lane except J concentrates in five
files**:

| File | Why nearly every lane touches it |
|---|---|
| `packages/domain/src/model.ts` | every schema and every shared type |
| `apps/server/src/store.ts` | every mutation and every guard |
| `apps/server/src/app.ts` | every route |
| `apps/web/src/ui.tsx` | the shell, the tabs, and the modal set |
| `apps/web/src/style.css` | one stylesheet for the whole app |

So the practical rule is: **two lanes can run concurrently when they do not both need to edit one of
those five.** By that test —

- **J (device layout)** is genuinely independent: presentation only, and the only file it shares is
  `style.css`. It can land between any two milestones.
- **K (the assistant surface)** is nearly independent: `apps/server/src/mcp.ts` is its own file. It
  depends on B only for currency semantics — a tool that reports money must report the ledger's units.
  Note that a K item **is not delivered when it merges**: it reaches an agent only when a new image is
  promoted.
- **L (localization)** collides with everything that renders a string, which is every web lane. It is
  the worst parallel citizen in the plan and should own a milestone rather than share one.
- **M (account surface)** needs the first non-trip route the router has had, so it touches `routes.ts`
  and `ui.tsx` structurally. Keep it away from any lane editing the shell.
- **P (client telemetry)** touches `recovery.tsx` and one new route; it shares `app.ts` and nothing else.
- **B and D** both reach the receipt and currency paths; **A, C and E** all reach `store.ts` guards.
  Those are the pairs to serialise.

A consuming agent's tool allowlist may pin each tool by name, which makes a **new tool name** a
coordinated change — manifest edit plus a restart — and an **optional argument on an existing tool** a
free one. Prefer the argument.
