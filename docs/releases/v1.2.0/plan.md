# v1.2.0 candidate: feedback with a picture

Builds on v1.1.0. Asked for by the operator on 25 December 2026. The rules are in [decision 018](../../architecture/decisions/018-feedback-and-monitoring.md). Crash reports and screen sizes follow in v1.3.0.

| Step | Feature | Part | Depends on |
|---|---|---|---|
| 1 | P02 | Request IDs, and a log line for each failed request | Nothing |
| 2 | P04 | Feedback with a number, and the overview for the administrator | P02 |
| 3 | P05 | The picture in a report | P04 |

## 1. Request IDs (P02)

- Every answer under `/api/` carries a random `X-Request-Id`, the live updates too. An ID sent by the client is ignored.
- An answer of 500 or more writes one line, event `request_failed`: ID, method, route pattern, status, duration. The pattern is `/api/v1/trips/:tripId`, never the address. It replaces the line `request failed`.
- The request function in `api.ts` keeps the last ten requests in memory: method, pattern, status or "no answer", duration, and the ID only for an answer of 500 or more. A fixed list turns an address into its pattern.
- The last ten screen names are kept in memory too: the section or the name of the open form, never a title.
- **Wise:** requests under `/me/wise-links` are `other` without a method, in the browser and in the log. Wise screens report the screen below them.

## 2. Feedback (P04)

- **Where:** a button in the top bar on every page and in the head of every dialog, and "Report this problem" as the second button of the crash screen. The form opens above what is there. An unfinished entry stays. The account page has an entry without a picture.
- **Form:** "Something is wrong" or "I have an idea", up to 2,000 characters, the picture, and the list of what is sent along. A failed form never takes the crash screen away.
- **Sent along:** account, screen, last screens and requests, build, browser and system family, window size and pixel ratio, installed or in a tab, class of the last errors with positions in the app's own files. No message, no address, no trip, no ID of a record.
- **Number:** `SF-` and eight characters without look-alikes, shown after sending with a copy button. "Take it back" beside it deletes the report and its picture.
- **Without a connection** the form keeps the text and the picture and says so. The form makes its ID once, so sending again never creates a second report.
- **Overview** at `/account/reports`, for the administrator: open reports first, with sender, text, picture, screen, build, time and the technical part. Actions: done, delete, answer by email, copy for GitHub. The copy leaves out the sender, the text and the picture.
- **Mail:** the hourly job sends the administrator one mail when there are new reports, with their number and a link. No text and no picture.
- **Access:** browser sessions only, never a token. Only the administrator reads reports. An unknown and a foreign report get the same answer. There is no tool for assistants.
- **Limits:** ten reports an hour for each account. The sender is known before a large body is read. The technical part is cut to size, never refused.
- **Kept** for 180 days, the picture with it.

## 3. The picture (P05)

- Made in the browser from the page itself, without a permission and without a library: a copy of the page in an SVG image, loaded from a `data:` address and drawn on a canvas. A `blob:` address fails in Chromium and WebKit. The content policy stays as it is.
- It shows the visible part, with the open dialog, and is taken before the form opens. The copy brings the style file, the fonts in use, the light or dark theme, scroll positions and ticks.
- **Hidden:** every text that is not a fixed text of the catalogues or a fixed error text becomes a bar, its width rounded up to 48 pixels. Example texts are not fixed. Fields are empty. Photos are left out. Everything about Wise is removed. The spending bar, progress bars and airline badges are grey boxes. Only a short list of attributes is copied, and written styles are dropped except for the layout.
- **On by default**, shown as it is sent, with a switch. If it is not ready after four seconds the form says so. None is made on the crash screen or the account page.
- JPEG, at most 1,280 pixels on the long side and 300 KB. The server checks the format, decodes it within the existing limits and encodes it again.
- Stored in a table of its own in the database, so [backup and restore](../../operations/backup.md) need no change. All pictures take at most 20 MB, 20 for each account. When that is full the picture is refused, not the report.

## Data and older versions

Two new tables, `feedback` and `feedback_pictures`. No existing table changes. v1.1.0 ignores them, tested by running it from its tag on a database of this version.

## Acceptance criteria

Their status is in [acceptance](acceptance.md).

| Step | Gate |
|---|---|
| 1 | Every answer has a new ID, the live updates too. A failed request writes one line with the pattern. No line contains a trip, a name or an address. |
| 1, 2 | After linking a Wise transaction neither a report nor a log line contains Wise or its route. |
| 2 | At 375 px the form opens with one tap from every section, the trip list and an open expense form with unsaved input. The report names that form, and the input is still there afterwards. |
| 2 | A viewer sends a report. A member who is not the administrator, a token and an unknown number are refused, for the text and the picture. |
| 2 | Sending again after a lost answer stores one report. A technical part that is too long or broken does not block it. |
| 2 | A name and an amount in an error message are in neither the request, the database nor the log. A marked text in a report is not in the copy for GitHub. |
| 2 | A viewer on a phone reports a fault in Expenses. The administrator gets one mail, opens the report at 375 px and finds the log line by the ID. |
| 3 | On a fixed list of screens and forms, filled with marked names, amounts, notes and photos, no mark is in the copied page, in both languages. The test fails when a section or form is missing from the list. |
| 3 | A stay, a family and a vehicle named like the examples of the app are hidden. A fixed error message stays readable. |
| 3 | Two trips that differ only in amounts, airline, packing progress and Wise links give the same copy, apart from the rounded bars. |
| 3 | Chromium and WebKit make the picture, light and dark, scrolled page and scrolled dialog. Firefox makes it or says that it cannot. |
| 3 | With the switch off the picture is neither sent nor kept after the form closes. |
| All | A test compares the fields of the code with the privacy text and the list in the form. English and German, 375 px and desktop, by keyboard, no axe finding. v1.1.0 runs on the new database. Independent code and security reviews approve the shipped tree. The operator reads the German texts. |

A real iPhone is not part of the tests here. The operator sends a report from one after the release.

## Not part of it

The crash monitor and screen sizes (v1.3.0), the release number (M05), page speed, session recording, automatic GitHub issues, and reports by people without an account.
