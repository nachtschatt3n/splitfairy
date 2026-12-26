# Monitoring

The server writes structured logs to stdout, exposes `/healthz` for process liveness and `/readyz` for access to SQLite, and handles SIGTERM. Readiness covers a database query. Verify SMTP, receipt extraction and backup health separately.

Monitor probe failures, repeated server errors, filesystem space, receipt processing failures, backup age and SMTP failures. Check the last completed backup and track when a restore was last verified. Production alert and log-sink configuration lives with the deployment. Keep trip identifiers and mail metadata within the authorized operator audience.

Uploads are refused with `507` while the volume of `DATA_DIR` lacks room for them, 200 MB and, if `BACKUP_DIR` is on the same volume, one more copy of the database and attachments. The daily backup writes its new copy before it removes the oldest. Everything else goes on. Alert on free space before that point: enlarge the volume, or move old snapshots elsewhere.

## Log events for alert rules

Each line is one JSON object. Match the `event` field exactly. The names are stable and the `msg` text is not. `level` 30 is info, 40 a warning and 50 an error. These events carry no trip, person, address or receipt.

| `event` | `level` | Other fields | Written when |
| --- | --- | --- | --- |
| `backup_succeeded` | 30 | `day` (Berlin date) | The scheduled backup was published. |
| `backup_failed` | 50 | `reason` | A scheduled attempt failed. The next attempt follows after ten minutes, so a lasting fault repeats. |
| `backup_overdue` | 50 | `lastBackup` (UTC time or `null`), `ageHours` | The newest snapshot is more than 26 hours old. |
| `backup_interrupted` | 30 | none | Shutdown stopped a running backup. This is no failure. |
| `backup_state_failed` | 50 | `reason` | A backup marker in `DATA_DIR` could not be written. |
| `receipt_failed` | 40 | `count` | Reading failed for `count` more receipts since the last check, one minute earlier. |
| `mail_failed` | 40 | `reason` | One email was not accepted by the SMTP server. Count the lines. |
| `request_failed` | 50 | `id`, `method`, `route`, `status`, `ms` | The API answered with 500 or more. See [below](#from-a-report-to-its-log-line). |
| `client_crash` | 40 | `kind`, `class`, `screen`, `build`, `count` | The app of somebody failed. See [below](#from-a-crash-to-its-line). An older app that is still open writes `error` with the class instead of the five fields. |
| `storage_low` | 50 | none | A photo, receipt, document or the picture of a report was refused for lack of space. One line for each refusal. |
| `monitoring_failed` | 50 | `reason` | The check behind `backup_overdue` and `receipt_failed` failed. Written once until it works again. |

`reason` is an error code such as `ENOSPC` or `ESOCKET`, the exit status of the backup worker such as `Backup terminated with 1`, or `Other`. The worker prints the cause of its failure to stderr outside these events. That text can contain file paths with trip identifiers.

Alert on any `backup_overdue`. The server checks at startup and every minute. It reports when the age crosses 26 hours and then once every 24 hours until a newer snapshot exists. A restart neither repeats a report nor skips one. `DATA_DIR/.backup-watch.json` holds this state and can be deleted, which allows one extra report. The age comes from the directory names in `BACKUP_DIR` and so includes backups made by hand. It is the start time of the snapshot and does not prove that the snapshot can be restored. An installation without any snapshot, or with an unreadable `BACKUP_DIR`, is measured from its first check.

A stopped server or a broken log pipeline writes nothing. Pair the rule with one for no `backup_succeeded` in 26 hours. Backup problems never change `/readyz`, because restarting or removing the server would not repair them.

`receipt_failed` excludes receipts that had failed before the server started. A failure in the last minute before a shutdown is not reported. Eight lines without an `event` are matched by `msg`: `source map not usable` and `crash reports and usage statistics not written, trying again`, both described [below](#from-a-crash-to-its-line), `receipt processing failed`, `settle reminders failed`, `feedback mail failed`, `feedback cleanup failed`, `an optional file cannot be used, and its feature is off` ([decision 020](../architecture/decisions/020-fetching-from-wise.md)), and `sign-in email failed`, which follows the `mail_failed` of a sign-in code. The person who asked for that code gets no error, because it would tell a stranger that the address has access. Alert on `mail_failed`, or nobody notices an outage. The backup worker writes `Backup published, but retention failed` as plain text to stderr.

## From a report to its log line

Every answer under `/api/` carries a random `X-Request-Id`. An ID the client sends is ignored. If the answer is 500 or more, the server writes one `request_failed` line:

- `id` is the ID of the answer.
- `method` and `route` say what was asked for. `route` is the pattern, such as `/api/v1/trips/:tripId`, never the address. Requests to the links to Wise and to unknown addresses have the route `other` and no method.
- `status` is the status of the answer and `ms` the duration.

[Feedback](../security/privacy.md#feedback) lists the last requests of the sender with the ID of each one that failed. To find the line, open the report at `/account/reports`, unfold "Technical details" and search the log for the ID.

The line replaces `request failed` of v1.1.0 and earlier, so change alert rules that match that `msg`. It also covers failures with a text of their own, such as `502` when an invitation could not be mailed or the places service or Wise does not answer, `503` when too much is going on at once and `507` when space runs out. While the server shuts down, or when the address lookup or the exchange rate is switched off (an empty `PLACES_URL` or `RATES_URL`), it can answer `503` with an ID that no line has.

When there are new reports, the hourly check sends the administrator one mail and writes `feedback mail sent` with their `count`. `feedback mail failed` means the next hour tries again. The first check runs one minute after a start.

## From a crash to its line

The app reports its own failures, see [privacy](../security/privacy.md#crash-reports) for what they say. Within five minutes the server writes a `client_crash` line. Equal ones at the same position share a line, and `count` says how many there were. `kind` is `screen` for the crash screen, `error` or `promise`. The line has no request ID, and it does not say where in the code it was.

That is in the app: **Crashes** at `/account/reports` groups equal ones and shows the line in the source, how often, when and in which builds. The names of the builds are those on the account page under "App version". Look at the source of the release that has this build. A crash of another build than the running one keeps the position in the shipped file.

- **Anyone can send an invented crash**, also without an account. Send a notice at most, at a low rate, and never page for a single line. 30 reports in 15 minutes are taken from one address, and 100 new crashes a day for the whole installation, of which at most 50 without a known line in the source of the running build. A new one above that is only logged. Between two writes the memory holds 500 different ones that name the running build and 500 others. What comes on top of that leaves no trace. When the 500 places are taken, crashes that are not from the running build go first.
- **Not reported:** a tab that the phone closed, an error without a position in the files of the app, a bundle that the browser cannot read, a report that could not be sent, and a failure in the code for the links to Wise, unless the crash screen appeared. Such a failure is not logged either.
- **Nothing is written at once.** Crashes and [how the app is used](analytics.md#how-the-app-is-used) are collected in memory and stored every five minutes, when the server stops and when the administrator opens the overview, but not during the daily backup. The log lines come at the same moments, also during the backup. If the server is killed, what was collected is lost.
- `crash reports and usage statistics not written, trying again` repeats while the database cannot be written. Nothing is lost meanwhile.
- `source map not usable` means that the maps in `dist/maps` are missing or broken. Crashes then keep their raw position. The image build checks that the maps are there and that none is public.
