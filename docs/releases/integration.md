# Trip readiness integration

**Kept as history.** This describes the joined branch of mid-December 2026. Later results, including the recovery, the alert and the deployments, are in the [release register](README.md) and the records it links.

Work started on delivery/trip-ready at baf4b8f. Code from several milestones is present on the same local branch. None is promoted. The [release register](README.md) tracks independent evidence by version.

## Local verification

- Node 24 typecheck and production build succeeded. At 5a063d7 all 165 tests in 18 files passed, including SQLite restore, authorization, signed approval and migration checks. The extra finance run passed 19 tests with FINANCIAL_CASES=100000.
- The earlier 924f582 browser matrix passed 116 tests with 34 profile-specific skips across WebKit, Firefox and Chromium. At 9d181be the focused integrated Playwright run passed all 29 cases covering mocked browser workflows, desktop Chromium and iPhone WebKit CRUD, currency, journey and receipt scans. It used temporary ports, a disposable checkout, linked dependencies and temporary WebKit libraries. Vite rejected some font requests in that checkout. Do not use the mocked run as typography evidence.
- The isolated replay lane ran 100 seeded Chromium interruptions successfully with one worker. These use a real in-memory SQLite store behind simulated network failures. The new nightly workflow still needs a hosted run.
- All 30 synthetic receipt fixtures passed preparation. Live model accuracy, duplicate page handling and physical camera behavior remain unverified. Receipt extraction requires human confirmation.
- On 2026-12-13 at b78fe46, npm audit --omit=dev reported one low and seven moderate findings. The full audit found two low and ten moderate. Both reported zero high or critical. At 7e5953e the production and full audits each reported zero findings after npm ci. Static delivery and Workbox use explicit glob 15.0.3 overrides. Revisit these when upstream ranges include the patched version. The Docker socket was unavailable. Image startup, registry publication, protected signing, off-volume recovery, alerts and deployment remain open.

## Time and token checkpoint

The baseline was 168 hours over 28 working days and 8.3 million tokens. USD raised the forecast to 174 hours over 29 working days and 8.55 million tokens, before contingency. From 12:13 to 12:39:30 UTC on 2026-12-13, about 26.5 minutes of parallel work elapsed. This is an interim implementation interval. Delivery time, total effort and final costs are unknown.

Coordinator and three worker session counters in that window reported 59,457,609 tokens. Of those, 58,540,416 were cached input and 189,130 output. Excluding cached input leaves 917,193. Four successful external sessions added 83,273 tokens and USD 0.3579147 in provider estimates. That puts recorded gross usage above six times the full revised estimate. Excluding cache reads from the budget would change the accounting rule. Keep the original estimate, track both measures and recalibrate before forecasting another version. Failed provider attempts and later work are excluded. There is no verified bill.

Feature windows overlap and sessions covered several releases. Do not allocate their full totals to every release. The v0.16.9 record uses a bounded bootstrap interval. Other version actuals stay unknown until isolated measurements exist. Future workers should use short task-specific contexts, record checkpoints on handover, and reconcile before starting another lane.

## Model choice

Use GPT-6.3 Astra for cross-cutting authorization, accounting and signing decisions. GPT-6.2 Sol handled bounded UI, documentation and browser test work. This is a task-fit judgment based on the assignments and results, without a controlled comparison of implementation quality. On the same onboarding packet, Claude Sonnet 5.5 and Grok 4.7 Build identified the guardrails. Claude used 6,652 tokens in 10.3 seconds and Grok used 33,212 in 18.0 seconds. Prefer Claude for a first external pass and require a separate provider for independent review. Avoid inferring security review quality from onboarding speed.

## Travel decision

Use a new trip with USD selected at creation for US expenses. Each trip has a single currency. No automatic exchange or conversion occurs. Invite each traveler only to the intended trip and check accepted memberships. Keep shared devices online. Existing grants [migrate automatically](../operations/memberships.md) without user action. A personal browser may retain an authorized offline copy until it reconnects, and pending work can remain in the browser profile after session expiry.

## Remediation after the Grok and DeepSeek review

The fixes on delivery/trip-ready cover the [review work list](../roadmap/review-todo.md). The [regression guide](../testing/review-regressions.md) maps each area to automated evidence. The reviews of b99af84 predate the fixes. New code and security reviews must use the exact candidate before promotion.

For an upgrade, preview ADMIN_EMAIL rotation using the [deployment instructions](../operations/deployment.md). Treat the configured address as the sole installation administrator. Changed privileges invalidate credentials. No trip is granted automatically. Set an HTTPS PUBLIC_URL and SMTP_HOST, disable mail capture, and verify any configured trusted proxy addresses. Use one writer on a Linux volume with working hard links and flock. A trip accepts at most 366 inclusive calendar days. Backup workers time out after 30 minutes and need a quiet window for a consistent checkpoint.

### Code and test harness retrospective

- Preserve historical amounts through a shared validation path. For changes spanning a booking and money, validate both versions and commit both records in the same transaction. Apply this design to other dependent records if new partial-write cases arise.
- Two refreshes could replay an expired session twice. Drive both events explicitly in the browser fixture. Retry transient errors and propagate terminal failures to all waiters.
- The accessibility matrix caught an invalid label on the receipt totals. Keep the named group markup and check both color schemes when changing the editor.
- Avoid overlapping heavy browser work with subprocess tests. An overloaded run exceeded two five-second timeouts. Bound each child separately and assert its actual exit code and refusal message so that a timeout cannot pass a negative test.

The live receipt model, two physical phones, existing account inventory, hosted policy, image scan, off-volume recovery, alerts, deployment and release approvals still need evidence. The 30 receipt fixtures establish input preparation only. The promotion exercise used a disposable local registry fixture. No deployment, live administrator rotation or change to existing memberships occurred.

### Remediation effort checkpoint

From 2026-12-13T14:14:54Z to 2026-12-13T14:42:36Z the coordinator and three parallel workers spent 27 minutes 42 seconds elapsed. The initial coordinator estimate was 10 minutes. Expanded work included the access matrix, backup consistency and browser harness changes. The lane estimates including follow-ups totaled 75,000 generated tokens. Four local session counters recorded 91,773 output tokens, 30,407,968 total tokens and 29,976,064 cached input tokens. Excluding cached input leaves 431,904 tokens. These counters cover this repair window through verification and exclude earlier external reviews. No reliable monetary cost was reported. Do not assign these shared totals to individual releases.

The largest elapsed overrun came from the full browser matrix and reruns. Budget a separate device-matrix run and reserve time for targeted retries. See [the results](../testing/review-regressions.md) for revisions, skips, failures and repeat checks.
