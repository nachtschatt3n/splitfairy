# Splitfairy engineering

Splitfairy is a private group travel planner and per-trip EUR or USD ledger. Node 24, Fastify and SQLite own authoritative state. React and Dexie provide the PWA. Read [the documentation index](docs/README.md), [current state](docs/roadmap/current-state.md), [master plan](docs/roadmap/master-plan.md), the assigned release plan, [guardrails](docs/engineering/guardrails.md) and [agent workflow](docs/engineering/agent-workflow.md) before work. Load only relevant architecture, decisions and test cases. The trip management skill is for application users.

## Startup and ownership

Check git status, starting commit, feature ID, acceptance criteria and dependencies. Use a dedicated branch and worktree. Respect existing work. The coordinator owns integration, shared contracts and release records. Agree on shared changes before editing. Run npm run engineering:preflight after npm ci with Node 24. Record time and token estimates before implementation. During foundation bootstrap use the coordinator brief for documents and commands still being created.

## Invariants

Keep integer cents, exact totals and historical allocations. Validate on the server. Never infer access from participation. Verify active trip membership for every data channel. Scope offline state by account and trip. Preserve pending work. Use synthetic fixtures only. Keep credentials, private configuration, raw reviews and personal data outside Git. No live changes, messages or release tags without authorization. Plan migrations with tested backups and rollback.

## Verification and delivery

Reproduce defects, add failing regression cases, then verify fixes. Run focused tests, npm run check and npm run test:e2e for application changes. Use npm run docs:check and npm run agents:check for instructions. Never hide failed or skipped checks. Report blocked checks and missing measurements explicitly. Update relevant documentation and decisions alongside code. Report scope changes and blockers to the coordinator. Hand over feature, commit, evidence, remaining risks and estimated versus actual time and tokens. See [definition of done](docs/engineering/definition-of-done.md). Independent code and security reviews, release evidence and a retrospective are required for every release.
