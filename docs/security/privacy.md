# Privacy

A trip can contain names, email addresses, locations, receipts, stay documents and household costs. Share trip data only with authorized members. Some packing items have a narrower family audience. Treat a connected assistant as another client able to see the records granted to its token holder.

The configured Ollama service receives receipt images. SMTP receives mail content and recipient addresses. Restaurant lookup forwards the search string to the configured places service. Keep these transfers in mind when configuring services and reviewing new integrations.

When the crash screen appears, the browser sends one report to this server: the class of the error, such as `TypeError`. Only [standard class names](../../packages/domain/src/crash.ts) are sent and everything else becomes `Other`. The report contains no error message, stack, page address, browser details, account or trip, and it goes without cookies or a referrer. It works signed out, is sent at most once per page load and is never retried or kept on the device. The server checks the class again, refuses any other field, and writes one log line with the time and the class. Like every request, the report reaches the server with an IP address and a user agent header. The server uses the address in memory to limit reports to 10 in 15 minutes and logs neither. A reverse proxy in front of the server may keep its own access logs. Nothing of it is stored in the database or sent to a third party. How long the line is kept depends on the log retention of the installation. "Report this problem" on that screen is something else: it sends [feedback](#feedback), and only when the person presses Send.

Asking for a sign-in code sets a cookie with a random value for one hour, which ties the code to that browser. The server keeps its hash until the code is used or expires. To limit abuse, it also counts sign-in attempts for each address and, for a day, invitations by sender and recipient.

An account can store a preferred language. The browser keeps a copy of that one setting on any device until sign-out, so the sign-in page after an expired session is in the same language. It names nobody.

A member can note which of their Wise transactions paid for an expense. The server then keeps the trip and expense, the ID Wise gave the transaction, its date, amount and currency. It keeps no merchant, name, account or card number, balance or note. The statement file is read in the browser. It is never uploaded or stored on the device, and rows that are not linked never leave the browser. Other members, organizers and assistants cannot see links or tell that there are any. Whoever runs the server or holds a backup can read them. Removing a link, a member or a trip deletes the links from the database. New backups do not contain them. Traces can remain in unused space of the database file, and in the log SQLite keeps beside it, until SQLite overwrites them. Older backups keep them until they expire. Splitfairy does not connect to Wise. See [decision 014](../architecture/decisions/014-bank-links.md).

On personal devices, the browser retains trip snapshots, queued changes, receipt uploads and receipt drafts in the corresponding account’s IndexedDB. Sign-out clears that account’s local stores after warning about pending work. Online revocation blocks further server access and clears the affected local trip when detected. Protect exported CSV files, printed statements and any information copied before revocation. Keep production data out of fixtures, documentation screenshots and review material.

## Feedback

Anyone with an account can send feedback to the person who runs the installation, viewers too. Nothing is sent before they press Send, and nothing goes to a third party. The report is stored in the database of this installation. Only the installation administrator can read it in the app. Members and organizers cannot, and assistants have no access. Whoever runs the server or holds a backup can read it too.

A report holds what the person wrote or chose: `kind`, `text`, and `picture` if there is one. `submission` is a random ID that keeps a report sent twice from being stored twice. The server adds a number, the time, and whether the report is done and was announced by mail. The app adds these fields. The form lists them under "What is sent along":

| In the form | Field | What it is |
| --- | --- | --- |
| Your account | `account` | Who sent it. The overview shows the current name and email address of the account. |
| Page or form | `screen` | A name from a [fixed list](../../packages/domain/src/reports.ts), such as "New expense". Never a title or an address. |
| Before that | `screens` | The last 10 of these names. |
| Last requests | `requests` | The last 10 requests of the app to this server, without loading photos and without live updates: `method`, `route` as a pattern without IDs or names, `status`, `ms` for the duration, and `id` only if the server failed. |
| Last errors | `errors` | The last 5 errors: `class` from the list the crash report uses, and `at` for up to 5 positions in the files of the app. Never the message. |
| App version | `build` | The name of the running build. |
| Browser | `browser` | The family only, such as Safari. |
| Device | `system` | The family only, such as Android. |
| Window width | `width` | In CSS pixels. |
| Window height | `height` | In CSS pixels. |
| Pixel ratio | `ratio` | How fine the screen is. |
| Opened as | `installed` | From the home screen, or in a browser tab. |

Until a report is sent, these fields exist only in the memory of the open page. They are cleared when somebody else signs in. The server reads the fields again and drops everything that is not on the list. The text is stored as written, so a name or an amount in it is in the report.

**The picture** is on by default, is shown before it is sent and can be left out. It is made in the browser from a copy of the page in which every text that is not a fixed text of the app is a bar. Fields are empty, photos are left out, and everything about Wise is removed. Some things stay visible: ticks, the kind of page and form, categories, whether a family owes or gets money back, roughly how many entries there are, how many days the trip has and which of them have a stay or plans, the roles and invitation states of members, and that a trip is archived or has refused changes. A name that is also a label of the app stays readable, for example a family called "Food". The name of a trip is always covered. No picture is made on the account page or the crash screen. The server draws the picture again and keeps nothing else the file carried.

**Links to Wise** are not named. Requests about them appear as "Another request" without a method. The app makes such a request whenever anyone opens an expense, linked or not. More of them than usual can hint that somebody opened the Wise form, but not whether a link exists.

Reports are deleted after 180 days, with their picture. The sender can take a report back right after sending it, and the administrator can delete it at any time. Traces can remain in unused space of the database file until SQLite overwrites them, and backups keep a deleted report until they expire. When there are new reports, the administrator gets a mail with their number and a link, at most once an hour. It says nothing of what is in them. "Copy for GitHub" contains the number and kind of the report and the fields above without the account, never the text or the picture.

Every answer of the API carries a random request ID. The server logs it only for a request that failed on the server side, with the method, the route pattern, the status and the duration. The line names no account, trip or address. A report with that ID leads the administrator to the line, and so links the line to the sender. See [decision 018](../architecture/decisions/018-feedback-and-monitoring.md).
