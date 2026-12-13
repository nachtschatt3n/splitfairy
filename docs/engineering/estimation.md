# Estimation and release reporting

Record a release estimate before implementation. Estimate total session effort
in hours, schedule in working days, and token usage across the coordinator,
feature work and reviews. Record the assumptions about scope, dependencies,
parallelism and review capacity with the release plan. Record revised forecasts
with the date and reason so the original estimate remains available for
comparison.

The v0.16.9 estimate is stored in
[`estimates.json`](../releases/v0.16.9/estimates.json). The file uses this shape.

```json
{"release":"v0.16.9","hours":16,"workingDays":3,"tokens":700000}
```

Run the commands from the repository root.

```sh
npm run release:estimate -- docs/releases/v0.16.9/estimates.json
npm run release:report -- docs/releases/v0.16.9/estimates.json
npm run release:scorecard -- docs/releases/v0.16.9/estimates.json
```

Each command, including `release:retro`, requires the estimates file for the selected version. Pass a second file for a private ledger or use `SF_USAGE_LEDGER`. The default ledger is `data/engineering/usage.json`. In the release metrics file record measured `actualHours` and `actualTokens` or use null with a specific `measurementGap` explanation. Commands print Markdown to standard output. Use
[Token accounting](token-accounting.md) to record the observed sessions first.

## Read the comparison

- Session effort sums recorded session durations. Elapsed time spans the
  earliest start to the latest end. For sessions from 10:00 to 11:00 and
  10:30 to 11:30, effort is 2 hours and elapsed time is 1.5 hours. Session
  durations can include waiting. Compare observed elapsed time with the
  schedule using the release's working calendar.
- Known tokens sum input and output for unique metered sessions. When any
  recorded session lacks usage, the report shows known usage and its coverage,
  and marks the actual total unavailable. Imported records cover only the work
  represented in the ledger.
- Thresholds are inclusive at 50%, 80%, 100%, 125%, and 150% of the planned
  token budget. Partial accounting can establish a reached threshold from
  known usage. It leaves the complete release total unknown.
- The release report includes feature and lane totals and blocked, cancelled, failed and retry session
  counts. Use these with the time and usage comparison to investigate forecast
  gaps, parallelism and blockers during the retrospective.
- The scorecard includes only the estimate and aggregate metrics. Evidence
  gates remain marked unverified by the generator. Record verified evidence in
  the release record after the required checks and independent reviews.
