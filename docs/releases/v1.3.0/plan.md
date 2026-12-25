# v1.3.0 candidate: crash reports and how the app is used

Builds on v1.2.0. Asked for by the operator on 25 December 2026. The rules are in [decision 018](../../architecture/decisions/018-feedback-and-monitoring.md), the record in the [acceptance](acceptance.md).

| Step | Feature | Part | Depends on |
|---|---|---|---|
| 1 | P03 | Crash reports: caught, sent, grouped, with the line in the source | Nothing |
| 2 | P06, P07 | How the app is used, after a yes: pages, functions, device and screen size, start time | Nothing |
| 3 | P03, P06, P07 | Both in the overview of the administrator, and the texts | Steps 1 and 2 |

## 1. Crash reports (P03)

- **What is caught:** the crash screen, and errors and refused promises that nobody handled, also while the app is loading. Not caught: a refusal of the server or of the app that has words for people, because its request says so already. An error without a position in the app's own files is left out, except on the crash screen.
- **What is sent**, to `POST /api/v1/crashes`: kind (`screen`, `error` or `promise`), class from the known list, up to five positions in the app's own files, name of the screen, build, browser and system family. No message, account, cookie, address, request or trip. Nothing about Wise, as in v1.2.0.
- **When:** at once, the same crash once and at most five for each page load. A report that cannot be sent is dropped. It never holds up the crash screen, the start or an update.
- **The route is open**, because a crash can come before sign-in. A body has at most 1 KB, an address sends at most 30 in 15 minutes, and everything outside the closed lists is refused or becomes "other". For the running build, only positions in files that the server has are taken.
- **The line in the source.** The build makes source maps and moves them out of the public folder. When a new crash of the running build comes in, the server looks up its first position once and stores file and line. A crash of another build keeps its raw position.
- **Grouped.** Crashes with the same kind, class and place are one row: count, first and last time, first and last build, last screen, browser and system. At most 500 rows, 100 new ones a day for the whole installation, of which at most 50 without a known line in the source, 90 days. When the table is full, rows seen once from an unknown build go first.
- **Writing waits.** Counts are collected in memory and written together every few minutes and when the server stops, but not while a backup runs, because a change during a backup makes it start again. The log line is written at the same moments, one for equal crashes at the same position, after the lookup has shown that it says nothing about Wise.
- **Log line:** event `client_crash` with kind, class, screen, build and count. The old route `/api/v1/crash` stays unchanged for tabs that still run an older app. It only logs.

## 2. How the app is used (P06, P07)

The operator decided on 25 December 2026 that there is one general question, not one about the screen size.

- **The question** is a card at the end of Today and of the trip list, never a dialog and never above something overdue. It says that Splitfairy is in its beta phase, why the app collects something, and what:

  > **Would you help make Splitfairy better?** Splitfairy is still in its beta phase. To find problems and improve the app, we would like to collect how it is used: which pages and functions you use, your device, browser, language and screen size, and how fast the app starts.
  >
  > Names, amounts, trips, receipts and photos are not part of it. It is stored without your name. With few people, the person who runs this Splitfairy may still guess whose it is. Crash reports are always sent, also without your name.
  >
  > Yes, gladly · No, thanks

  > **Hilfst du mit, Splitfairy besser zu machen?** Splitfairy ist noch in der Beta-Phase. Um Probleme zu finden und die App zu verbessern, möchten wir sammeln, wie sie genutzt wird: welche Seiten und Funktionen du nutzt, welches Gerät, welchen Browser, welche Sprache und welche Bildschirmgröße du hast und wie schnell die App startet.
  >
  > Namen, Beträge, Reisen, Belege und Fotos gehören nicht dazu. Dein Name wird nicht dazu gespeichert. Bei wenigen Personen kann die Person, die dieses Splitfairy betreibt, aber vielleicht erraten, von wem etwas kommt. Absturzberichte sendet die App immer, auch ohne deinen Namen.
  >
  > Ja, gern · Nein, danke

- **Both buttons look alike.** The card comes back until it is answered. The answer belongs to the account and is kept on the server, so nobody is asked twice, on no device. It can be changed on the account page under "Improve the app" ("App verbessern"). Without a yes nothing is counted, also not on the device.
- **What is counted** on the device after a yes, for one day: how often each page was opened and each function was finished, both from closed lists, and how fast the app started, in steps. Once a day the device sends the finished day with the size of the window, pixel ratio, kind of device, browser and system family, language, and whether the app is installed. Never an ID, a time of day, a text, an amount, a trip or an order of steps. Nothing about Wise.
- **Stored as separate counts for each week**, so no row says that two facts belong to one device. The window size with its pixel ratio and kind of device stays one entry. The server checks the yes and stores no account. Sizes from 200 to 8,000 pixels, closed lists for the rest, a highest count for each entry and day, at most 300 window sizes a week, 90 days.
- **A no deletes** what the device has counted and not sent. So do signing out and a change of the account.

## 3. Overview and texts

- `/account/reports` gets two more parts below the feedback: crashes, and how the app is used. A crash shows class, line in the source, screen, how often, when last and in which builds, and can be deleted. Usage shows pages, functions, devices, start times and window sizes, and whether a tested size is near.
- The overview says that with few people a size or a time can show who it was, and that anyone can send an invented crash.
- The mail to the administrator does not mention crashes. The operator's cluster can raise a notice for the log event, which is configured with the deployment.
- These texts change: privacy, data classification, permissions, monitoring, installation usage, API, README and decision 018.

## Data and older versions

New tables for crashes, counts and answers. No existing table changes. v1.2.0 ignores them, tested by running it from its tag on a database of this version. Deleting an account deletes its answer.

## Acceptance criteria

| Step | Gate |
|---|---|
| 1 | Each kind of crash arrives once with exactly the fields above, also one thrown while a module loads. A name and an amount in the message are in neither the request, the database nor the log. |
| 1 | The app starts, shows the crash screen and updates while the crash route fails or does not answer. |
| 1 | A position of the shipped build leads to the right line. No source map is served, is in the offline download or is named in a shipped file. |
| 1 | Invented reports cannot add more than 100 rows a day or push out a real crash of the running build. Reports during a backup do not make it fail. |
| 2 | Without a yes there is no request, and the server refuses one. After a no there is no question again, on another device either. After a yes one device sends once a day, and a page or function counts as often as it was used. |
| 2 | The tables have no account, address or time of day, and no row joins a page or function with a device. A size outside the limits is refused, and the number of rows is limited. |
| 3 | Only the administrator, with a browser session, reads or deletes. At 375 px both parts can be read, in both languages, by keyboard, without an axe finding. |
| All | A test compares the fields of the code with the privacy text. The tests of the old promise change only where this plan says so. v1.2.0 runs on the new database. Independent code and security reviews approve the shipped tree. The operator reads the German texts. |

## Not part of it

Tabs that the phone closed, slow pages, browser errors without a place in our files, the order in which somebody uses the app, and alerts for single crashes.
