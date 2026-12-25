# 018. Feedback, crash reports and usage statistics

**Status** Accepted. Feedback is planned for [v1.2.0](../../releases/v1.2.0/plan.md) (P02, P04, P05), crash reports and screen sizes for v1.3.0 (P03, P06). Nothing of it is released.

Until now the browser told the server one thing: the class of an error, when the crash screen appeared. Nobody could say in the app that something is wrong or missing, an error outside the crash screen left no trace, and nobody knew which screens the app has to fit.

## Decision

The operator decided the first three points on 25 December 2026.

- **Usage statistics need a yes. Crash reports do not.** Feedback is sent by a person.
- **The picture is on by default.** The person sees exactly what is sent and can leave it out.
- **Everyone with an account may send feedback**, viewers too.
- **Feedback carries the account. Crash reports and statistics carry none**, and no key joins them with feedback. On a small installation the administrator may still guess who it was, from the time and the device. The texts say so.
- **A picture shows only fixed texts of the app.** Every other text becomes a bar, fields are empty and photos are left out, because the administrator has no access to a trip without being a member. Shapes that show data, such as the spending bar, become plain boxes.
- **Links to Wise stay invisible**, as [decision 014](014-bank-links.md) promises: not in a picture, a trace or a log line.
- **The yes to statistics belongs to the account**, so nobody is asked twice. The server checks it and stores the size without the account.
- **Everything stays in the database of the installation.** No other service is added, and nothing goes to GitHub by itself.
- **A report leads to the log line.** Every answer of the API carries a random request ID, and the log names it for each request that failed.

## Rejected

- **Elastic APM, Sentry or another service.** The content policy allows only the own origin, and the data would leave the installation.
- **Session recording.** It would show names and amounts.
- **The message of an error.** It can quote what somebody typed.
- **Marking private parts of a page by hand.** One forgotten mark would show an amount.
- **Answers and a status for the sender.** The people here know the operator. The overview offers an email instead.
- **Reports that wait on the device.** Losing the text is the harm, not the delay, so the form keeps it.
- **Counting tabs that the phone closed, and slow requests.** Both are mostly normal.
- **Hiding rare screen sizes.** Without an ID of a device nobody can tell three days of one phone from three phones.

## Consequences

- These texts promise less than this decision allows and change with the release that breaks the promise: [privacy](../../security/privacy.md), [data classification](../../security/data-classification.md), [permissions](../../security/permissions.md), the [monitoring guide](../../operations/monitoring.md), [installation usage](../../operations/analytics.md) and the README.
- About half of the texts on a screen stay readable in a picture. Counts, dates and sentences with a value are bars, also when they are harmless. A name that equals a label of the app, such as "Food", stays readable. Ticks stay visible.
- Backups keep deleted reports until they expire.
- An older version ignores the new tables.
