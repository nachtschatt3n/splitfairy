# Privacy

A trip can contain names, email addresses, locations, receipts, stay documents and household costs. Share trip data only with authorized members. Some packing items have a narrower family audience. Treat a connected assistant as another client able to see the records granted to its token holder.

The configured Ollama service receives receipt images. SMTP receives mail content and recipient addresses. Restaurant lookup forwards the search string to the configured places service. When somebody asks for an exchange rate, the server sends Wise the two currencies and a fixed amount, and nothing about the trip or the person. Keep these transfers in mind when configuring services and reviewing new integrations.

When the app fails, the browser tells this server, without asking and without saying who it was. See [crash reports](#crash-reports). How the app is used is counted only after a yes, without a name. See [how the app is used](#how-the-app-is-used). [Feedback](#feedback) is something else: a person sends it, and it carries their account.

Asking for a sign-in code sets a cookie with a random value for one hour, which ties the code to that browser. The server keeps its hash until the code is used or expires. To limit abuse, it also counts sign-in attempts for each address and, for a day, invitations by sender and recipient.

An account can store a preferred language. The browser keeps a copy of that one setting on any device until sign-out, so the sign-in page after an expired session is in the same language. It names nobody.

A member can note which of their Wise transactions paid for an expense. The server then keeps the trip and expense, the ID Wise gave the transaction, its date, amount and currency. It keeps no merchant, name, account or card number, balance or note. The statement file is read in the browser. It is never uploaded or stored on the device, and rows that are not linked never leave the browser. Other members, organizers and assistants cannot see links or tell that there are any. Whoever runs the server or holds a backup can read them. Removing a link, a member or a trip deletes the links from the database. New backups do not contain them. Traces can remain in unused space of the database file, and in the log SQLite keeps beside it, until SQLite overwrites them. Older backups keep them until they expire. See [decision 014](../architecture/decisions/014-bank-links.md).

Instead of a file, the administrator of an installation can save a key from Wise and get their own transactions with it. The server then asks Wise for completed card payments, cash withdrawals and transfers around the trip, and for up to 45 days more, which it leaves out itself. To check a key it reads the account's details, which include a name, address and phone number, and the latest transaction. It keeps only the account's number. Merchants and amounts pass through its memory to the browser and are not stored. The key is stored encrypted and is in no backup made by the app, but it is in a copy of the whole volume. Whoever runs the server can use it. Removing it here does not end it at Wise. See [decision 020](../architecture/decisions/020-fetching-from-wise.md).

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

**The picture** is on by default, is shown before it is sent and can be left out. It is made in the browser from a copy of the page in which every text that is not a fixed text of the app is a bar. Fields are empty, photos are left out, and everything about Wise transactions is removed. Some things stay visible: ticks, the kind of page and form, categories, whether a family owes or gets money back, roughly how many entries there are, how many days the trip has and which of them have a stay or plans, the roles and invitation states of members, and that a trip is archived or has refused changes. A name that is also a label of the app stays readable, for example a family called "Food". The name of a trip is always covered. No picture is made on the account page or the crash screen. The server draws the picture again and keeps nothing else the file carried.

**Links to Wise** are not named. Requests about them appear as "Another request" without a method. Positions in the code for Wise are dropped by the server, for reports of the version it runs. The app makes such a request whenever anyone opens an expense, linked or not. More of them than usual can hint that somebody opened the Wise form, but not whether a link exists.

Reports are deleted after 180 days, with their picture. The sender can take a report back right after sending it, and the administrator can delete it at any time. Traces can remain in unused space of the database file until SQLite overwrites them, and backups keep a deleted report until they expire. When there are new reports, the administrator gets a mail with their number and a link, at most once an hour. It says nothing of what is in them. "Copy for GitHub" contains the number and kind of the report and the fields above without the account, never the text or the picture.

Every answer of the API carries a random request ID. The server logs it only for a request that failed on the server side, with the method, the route pattern, the status and the duration. The line names no account, trip or address. A report with that ID leads the administrator to the line, and so links the line to the sender. See [decision 018](../architecture/decisions/018-feedback-and-monitoring.md).

## Crash reports

Three kinds of failure are reported at once, signed in or not: the crash screen, an error that nobody handled, and a refused promise that nobody handled. The same one is sent once and at most 5 for each page load. A report that does not get through is dropped. Nothing about it is kept on the device. A refusal that the app explains in words is no crash.

| Field | What it is |
| --- | --- |
| `kind` | Which of the three it was. |
| `class` | The class of the error, such as `TypeError`. Only [standard names](../../packages/domain/src/crash.ts) are sent, and everything else becomes `Other`. |
| `at` | Up to 5 positions in the files of the app. |
| `screen` | A name from a [fixed list](../../packages/domain/src/reports.ts), such as "New expense". Never a title or an address. |
| `build` | The name of the running build. |
| `browser` | The family only, such as Safari. |
| `system` | The family only, such as Android. |

The report has no message of the error, account, trip, page address or request, and it goes without a cookie or a referrer. The server refuses any other field. Like every request, it reaches the server with an IP address and a user agent header. The server keeps the address in memory to take at most 30 reports in 15 minutes from it, and logs neither. A reverse proxy in front of the server may keep its own access logs.

The server finds the line in the source and stores equal crashes together: how often, the first and the last time, the first and the last build, and the other fields of the last report. Nothing links a crash to an account. **With few people, the time and the device can still show who it was**, and feedback about the same failure names the same class and positions beside its sender. The log gets one line for equal crashes at the same position within five minutes, with the time, the kind, the class, the screen, the build and how many there were. How long it is kept depends on the installation.

A crash is deleted 90 days after it last happened, and the administrator can delete it at any time. Positions in the code for Wise are dropped. This works for reports of the version the server runs. A tab that still runs an older app may send the older report, which has only the class and is only logged.

## How the app is used

Splitfairy is in its beta phase. The app asks once for each account whether it may count how it is used, to find problems and to improve it. Without a yes nothing is counted, also not on the device, and the server refuses a count. The answer is stored with the account, so that no other device asks again. It can be changed on the account page under "Improve the app". What was counted before stays, because nobody can tell whose it was.

After a yes, each device counts during the day. When the day is over it sends this once:

| Field | What it is |
| --- | --- |
| `pages` | How often each page or form was opened, at most 200 each. The names are from a fixed list, such as "Plan" or "New expense". |
| `functions` | How often each function was finished, at most 200 each. The names are from a fixed list, such as "Expense typed in". Something that failed at once does not count. A change that is kept on the device counts when it is saved there, also when the server refuses it later. |
| `starts` | How often the app needed how long to its first page, at most 200 each, in 6 steps from under 1 second to 10 seconds or more. |
| `width` | Width of the app window, rounded to 10 pixels. |
| `height` | Height of the app window, rounded to 10 pixels. |
| `ratio` | How fine the screen is, as the nearest of 9 usual values. |
| `device` | Phone, tablet or computer. |
| `browser` | The family only, such as Safari. |
| `system` | The family only, such as Android. |
| `language` | The language the app is shown in. |

The names are in [monitoring.ts](../../packages/domain/src/monitoring.ts). The report has no name of a person or trip, amount, text, receipt, photo, ID, date or time of day, and it does not say in which order something was used. The links to Wise are never counted, and nothing says that something was left out.

It is sent signed in, because the server checks the yes. The server takes it apart at once and adds each number to a count for the week. Only the window with its pixel ratio and kind of device stays together. It stores no account, address, day or time with the counts, and no row joins a page or function with a device. In memory it counts how many reports an account sent within 24 hours, at most 10 from all its devices. Counts are deleted after 90 days. **With few people, a rare size, a language or a function can still show whose it is**, and feedback names the window, the browser and the system beside its sender. The overview is always up to date, so an administrator who opens it before and after a single report sees that report as the difference.

The device keeps the ID of the account, the day, its counts and up to 7 finished days that wait for a connection, under `splitfairy-statistics`. This is so on a shared device, too. It is deleted by a no, by signing out, when the session ends and when another account signs in. After a no on another device, an app that is still open may count on until it starts again or wants to send. The server then refuses the report and stores nothing, and the device deletes what it has.

Only the installation administrator can read crashes and these counts in the app, and assistants have no access. Whoever runs the server or holds a backup can read them too. Nothing goes to a third party. Backups keep deleted entries until they expire. See [decision 018](../architecture/decisions/018-feedback-and-monitoring.md).
