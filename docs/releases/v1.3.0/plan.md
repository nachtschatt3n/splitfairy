# v1.3.0 candidate: crash reports and screen sizes

Builds on v1.2.0. Asked for by the operator on 25 December 2026. The rules are in [decision 018](../../architecture/decisions/018-feedback-and-monitoring.md), the record in the [acceptance](acceptance.md).

| Step | Feature | Part | Depends on |
|---|---|---|---|
| 1 | P03 | Crash reports: caught, sent, grouped, with the line in the source | Nothing |
| 2 | P06 | Screen sizes, after a yes | Nothing |
| 3 | P03, P06 | Both in the overview of the administrator, and the texts | Steps 1 and 2 |

## 1. Crash reports (P03)

- **What is caught:** the crash screen, and errors and refused promises that nobody handled, also while the app is loading. Not caught: a refusal of the server or of the app that has words for people, because its request says so already. An error without a position in the app's own files is left out, except on the crash screen.
- **What is sent**, to `POST /api/v1/crashes`: kind (`screen`, `error` or `promise`), class from the known list, up to five positions in the app's own files, name of the screen, build, browser and system family. No message, account, cookie, address, request or trip. Nothing about Wise, as in v1.2.0.
- **When:** at once, the same crash once and at most five for each page load. A report that cannot be sent is dropped. It never holds up the crash screen, the start or an update.
- **The route is open**, because a crash can come before sign-in. A body has at most 1 KB, an address sends at most 30 in 15 minutes, and everything outside the closed lists is refused or becomes "other". For the running build, only positions in files that the server has are taken.
- **The line in the source.** The build makes source maps and moves them out of the public folder. When a new crash of the running build comes in, the server looks up its first position once and stores file and line. A crash of another build keeps its raw position.
- **Grouped.** Crashes with the same kind, class and place are one row: count, first and last time, first and last build, last screen, browser and system. At most 500 rows, 100 new ones a day for the whole installation, of which at most 50 without a known line in the source, 90 days. When the table is full, rows seen once from an unknown build go first.
- **Writing waits.** Counts are collected in memory and written together every few minutes and when the server stops, but not while a backup runs, because a change during a backup makes it start again. The log line is written at the same moments, one for equal crashes at the same position, after the lookup has shown that it says nothing about Wise.
- **Log line:** event `client_crash` with kind, class, screen, build and count. The old route `/api/v1/crash` stays unchanged for tabs that still run an older app. It only logs.

## 2. Screen sizes (P06)

- **The question** is a card at the end of Today and of the trip list: "May Splitfairy count your screen size?", with "Yes" and "No" that look alike. It is never a dialog and never above something overdue. It comes back until it is answered.
- **The answer belongs to the account** and is kept on the server, so nobody is asked twice, on no device. It can be changed on the account page. Without a yes nothing is counted.
- **What is counted**, once a day on each device: width and height of the window rounded to 10 pixels, pixel ratio, and phone, tablet or computer. The app sends it signed in, so that the server can check the yes. It stores the numbers and not the account.
- **Stored as counts** for each week and combination. Sizes from 200 to 8,000 pixels, closed lists for the rest, at most 300 combinations a week, 90 days. The device remembers only the day of the last count.

## 3. Overview and texts

- `/account/reports` gets two more parts below the feedback: crashes and screen sizes. A crash shows class, line in the source, screen, how often, when last and in which builds, and can be deleted. A size shows the days of use and whether a tested size is near it.
- The overview says that with few people a size or a time can show who it was, and that anyone can send an invented crash.
- The mail to the administrator does not mention crashes. The operator's cluster can raise a notice for the log event, which is configured with the deployment.
- These texts change: privacy, data classification, permissions, monitoring, installation usage, API, README and decision 018.

## Data and older versions

Three new tables: `client_crashes`, `screen_counts` and `screen_answers`. No existing table changes. v1.2.0 ignores them, tested by running it from its tag on a database of this version. Deleting an account deletes its answer.

## Acceptance criteria

| Step | Gate |
|---|---|
| 1 | Each kind of crash arrives once with exactly the fields above, also one thrown while a module loads. A name and an amount in the message are in neither the request, the database nor the log. |
| 1 | The app starts, shows the crash screen and updates while the crash route fails or does not answer. |
| 1 | A position of the shipped build leads to the right line. No source map is served, is in the offline download or is named in a shipped file. |
| 1 | Invented reports cannot add more than 100 rows a day or push out a real crash of the running build. Reports during a backup do not make it fail. |
| 2 | Without a yes there is no request, and the server refuses one. After a no there is no question again, on another device either. After a yes one device counts once a day. |
| 2 | The table has no account, address or time of day. A size outside the limits is refused, and the number of rows is limited. |
| 3 | Only the administrator, with a browser session, reads or deletes. At 375 px both parts can be read, in both languages, by keyboard, without an axe finding. |
| All | A test compares the fields of the code with the privacy text. The tests of the old promise change only where this plan says so. v1.2.0 runs on the new database. Independent code and security reviews approve the shipped tree. The operator reads the German texts. |

## Not part of it

Tabs that the phone closed, slow pages, browser errors without a place in our files, statistics about features, and alerts for single crashes.
