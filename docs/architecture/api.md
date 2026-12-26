# API

REST is under `/api/v1`. The PWA uses its session cookie. Assistant clients can use an `Authorization: Bearer` personal access token for eligible routes, including stateless MCP requests to `POST /mcp`. Token management requires a browser session. Keep tokens out of URLs and fixtures.

| Endpoint under `/api/v1` | Contract |
| --- | --- |
| `GET /me`, `POST /auth/request`, `POST /auth/verify` | Identify the current caller or sign in with an emailed code. |
| `PUT /me` | Change the caller’s `name`, and optionally their `language` (`en`, `de`, or `null` to follow the device). Leaving `language` out keeps it. |
| `GET /trips`, `GET /trips/:tripId` | List accessible trips and fetch a membership-filtered trip view. |
| `POST /trips` | Create the trip with `currency` set to `EUR` or `USD` (defaults to `EUR`). |
| `GET /invites`, `POST /invites/:id/accept`, `POST /invites/:id/decline` | Review and respond to the caller’s eligible invitations. |
| `POST /trips/:tripId/commands` | Apply an entity change using `mutationId`, `expectedVersion`, `entity`, `action` and `value`. For expenses also `notDuplicateOf` with `save`, and the action `resolve` with `pair`: see [expenses entered twice](decisions/016-expenses-entered-twice.md#commands). |
| `PUT /trips/:tripId/picture` | Make the photo `photoId` of this trip its picture and return the trip view. For members and organizers, not on an archived trip (`TRIP_ARCHIVED`). A photo that is not on this trip is refused with `PHOTO_NOT_FOUND`. |
| `GET /rates?from=USD&to=EUR` | What one `from` is worth in `to` now, according to Wise: `{from,to,rate,at}`. `RATE_LOOKUP_FAILED` (502) if Wise gives none, `RATE_LOOKUP_OFF` (503) if it is switched off. See [decision 019](decisions/019-exchange-rate-from-wise.md). |
| `GET /trips/:tripId/expenses/:expenseId/revisions` | Read previous expense versions, newest first, with editor and change time. |
| `GET /trips/:tripId/events` | Subscribe to change hints, then fetch the current trip view. |
| `GET /trips/:tripId/settlement` | Return the trip currency, cent balances, suggested transfers and whether the count is provably optimal. Invalid balances return an error. |
| `POST /feedback`, `DELETE /feedback/:submission` | Send feedback and take it back. Browser session only. `submission` is made by the client, and sending it again replaces the report instead of adding one. The answer is `{number,picture}`; `picture` is `kept`, `none`, `full` or `refused`, and the report is stored in any case. The fields are in [reports.ts](../../packages/domain/src/reports.ts). Ten reports an hour for each account (`FEEDBACK_LIMIT`). |
| `GET /admin/feedback`, `PATCH /admin/feedback/:id`, `DELETE /admin/feedback/:id`, `GET /admin/feedback/:id/picture` | List reports, mark one done with `{done}`, delete one and load its picture. `:id` is the number of the report. Browser session of the installation administrator only. |
| `POST /crashes` | Report a failure of the app. Open, because it can fail before sign-in. The answer is `204`, also when the crash is not stored. The body has at most 1 KB, and one address may send 30 in 15 minutes. The fields are in [monitoring.ts](../../packages/domain/src/monitoring.ts). `POST /crash` with `{error}` is the older form, which is only logged. |
| `PUT /me/statistics`, `POST /statistics` | Answer with `{statistics}` whether it may be counted how the caller uses the app, and send one finished day of one device. Browser session only. Without a yes a day is refused with `403` (`STATISTICS_NOT_ALLOWED`). The fields are in [monitoring.ts](../../packages/domain/src/monitoring.ts), the body has at most 2 KB, and an account may send 10 in 24 hours, refused ones included. `GET /me` has `statistics` once it was answered. |
| `GET /admin/crashes`, `DELETE /admin/crashes/:id`, `GET /admin/statistics` | List crashes, delete one (`CRASH_NOT_FOUND`), and list how the app is used: `counts` by kind, and `windows` with `windowsTotal`. The first 200 crashes and windows. Browser session of the installation administrator only. |
| `GET /me/wise-key`, `PUT /me/wise-key`, `DELETE /me/wise-key` | Whether the caller may save a [key for Wise](decisions/020-fetching-from-wise.md) and since when there is one, save it with `{key,readOnly:true}`, remove it. The key is never returned. Browser session only. |
| `POST /me/wise-rows` | The caller's own Wise transactions around the trip `tripId`: `{rows,unread,skipped}`. Refusals are `422` with a code that starts with `KEY_`. Browser session only. |
| `GET /me/wise-links`, `POST /me/wise-links`, `DELETE /me/wise-links/:id` | List, save and remove the caller's own [links to Wise transactions](decisions/014-bank-links.md). Browser session only. A token gets a `401`. |

A refusal is `{error,code,params}`. `error` is English text. `code` is stable and listed in the [error registry](../../packages/domain/src/errors.ts); `params` holds its values, if any. See [decision 013](decisions/013-german-and-message-catalogue.md).

Every answer carries a random `X-Request-Id`. For an answer of 500 or more the server [logs it](../operations/monitoring.md#from-a-report-to-its-log-line).

Trip-scoped invite, membership, receipt, photo and file endpoints apply their respective access checks. The browser sends `X-Splitfairy-Account` on account-bound requests. A mismatch with the authenticated identity returns `401`. Handle `401` by recovering the session, `403` by stopping the operation, `409` by refreshing before a user-driven retry, and `429` by sending the same request again after `Retry-After`. `INVITES_LIMIT` has no such header: it passes within 24 hours. `507` with `STORAGE_FULL` means the server has too little space for uploads: keep the file and try again later. `413` means a body is too large or has too many parts and will not pass later. The limits are listed under [receipt memory](../engineering/receipt-reading.md#memory). The [server routes](../../apps/server/src/app.ts) and [shared schemas](../../packages/domain/src/model.ts) define current behavior. See [AI assistants](../ai-assistants.md) for assistant setup.
