# Trip readiness integration

Work started on delivery/trip-ready at baf4b8f. Code from several milestones is present on the same local branch. None is promoted. The [release register](README.md) tracks independent evidence by version.

## Local verification

- Node 24 typecheck and production build succeeded. At 5a063d7 all 165 tests in 18 files passed, including SQLite restore, authorization, signed approval and migration checks. The extra finance run passed 19 tests with FINANCIAL_CASES=100000.
- The earlier 924f582 browser matrix passed 116 tests with 34 profile-specific skips across WebKit, Firefox and Chromium. At 9d181be the focused integrated Playwright run passed all 29 cases covering mocked browser workflows, desktop Chromium and iPhone WebKit CRUD, currency, journey and receipt scans. It used temporary ports, a disposable checkout, linked dependencies and temporary WebKit libraries. Vite rejected some font requests in that checkout. Do not use the mocked run as typography evidence.
- The isolated replay lane ran 100 seeded Chromium interruptions successfully with one worker. These use a real in-memory SQLite store behind simulated network failures. The new nightly workflow still needs a hosted run.
- All 30 synthetic receipt fixtures passed preparation. Live model accuracy, duplicate page handling and physical camera behavior remain unverified. Receipt extraction requires human confirmation.
- Production npm audit reported one low and seven moderate findings, zero high or critical. The Docker socket was unavailable. Image startup, registry publication, protected signing, off-volume recovery, alerts and deployment remain open.

## Time and token checkpoint

The baseline was 168 hours over 28 working days and 8.3 million tokens. USD raised the forecast to 174 hours over 29 working days and 8.55 million tokens, before contingency. From 12:13 to 12:39:30 UTC on 2026-12-13, about 26.5 minutes of parallel work elapsed. This is an interim implementation interval. Delivery time, total effort and final costs are unknown.

Coordinator and three worker session counters in that window reported 59,457,609 tokens. Of those, 58,540,416 were cached input and 189,130 output. Excluding cached input leaves 917,193. Four successful external sessions added 83,273 tokens and USD 0.3579147 in provider estimates. That puts recorded gross usage above six times the full revised estimate. Excluding cache reads from the budget would change the accounting rule. Keep the original estimate, track both measures and recalibrate before forecasting another version. Failed provider attempts and later work are excluded. There is no verified bill.

Feature windows overlap and sessions covered several releases. Do not allocate their full totals to every release. The v0.16.9 record uses a bounded bootstrap interval. Other version actuals stay unknown until isolated measurements exist. Future workers should use short task-specific contexts, record checkpoints on handover, and reconcile before starting another lane.

## Model choice

Use GPT-6.3 Astra for cross-cutting authorization, accounting and signing decisions. GPT-6.2 Sol handled bounded UI, documentation and browser test work. This is a task-fit judgment based on the assignments and results, without a controlled comparison of implementation quality. On the same onboarding packet, Claude Sonnet 5.5 and Grok 4.7 Build identified the guardrails. Claude used 6,652 tokens in 10.3 seconds and Grok used 33,212 in 18.0 seconds. Prefer Claude for a first external pass and require a separate provider for independent review. Avoid inferring security review quality from onboarding speed.

## Travel decision

Use a new trip with USD selected at creation for US expenses. Each trip has a single currency. No automatic exchange or conversion occurs. Invite each traveler only to the intended trip and check accepted memberships. Keep shared devices online. Before relying on existing trips, follow the [legacy membership runbook](../operations/memberships.md). Existing grants remain active until reviewed. A personal browser may retain an authorized offline copy until it reconnects, and pending work can remain in the browser profile after session expiry.
