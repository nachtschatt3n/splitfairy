# Quality gates

Every PR needs docs, typecheck, unit, migration, API and browser checks with deterministic synthetic data. Add 10k deterministic financial cases per PR and 100k nightly. Nightly targets include 100 randomized network interruptions, concurrent sessions and upgrade recovery. Require the [device matrix](device-matrix.md) and [holiday rehearsal](acceptance-rehearsal.md) before final approval. A test target remains pending until explicitly measured.

Extend npm run eval:ai to 30 sanitized receipts including discounts, deposits, dates, unreadable images, duplicate pages and both currencies. Require 95% correct readable totals, 90% correct line amounts, detection of all unreconciled totals, manual recovery and zero unconfirmed posting. Record private model and dataset versions.

The [external review regression guide](review-regressions.md) records the first failure counts and focused commands.
