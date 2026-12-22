# API

REST is under `/api/v1`. The PWA uses its session cookie. Assistant clients can use an `Authorization: Bearer` personal access token for eligible routes, including stateless MCP requests to `POST /mcp`. Token management requires a browser session. Keep tokens out of URLs and fixtures.

| Endpoint under `/api/v1` | Contract |
| --- | --- |
| `GET /me`, `POST /auth/request`, `POST /auth/verify` | Identify the current caller or sign in with an emailed code. |
| `GET /trips`, `GET /trips/:tripId` | List accessible trips and fetch a membership-filtered trip view. |
| `POST /trips` | Create the trip with `currency` set to `EUR` or `USD` (defaults to `EUR`). |
| `GET /invites`, `POST /invites/:id/accept`, `POST /invites/:id/decline` | Review and respond to the caller’s eligible invitations. |
| `POST /trips/:tripId/commands` | Apply an entity change using `mutationId`, `expectedVersion`, `entity`, `action` and `value`. |
| `GET /trips/:tripId/expenses/:expenseId/revisions` | Read previous expense versions, newest first, with editor and change time. |
| `GET /trips/:tripId/events` | Subscribe to change hints, then fetch the current trip view. |
| `GET /trips/:tripId/settlement` | Return the trip currency, cent balances, suggested transfers and whether the count is provably optimal. Invalid balances return an error. |
| `GET /me/wise-links`, `POST /me/wise-links`, `DELETE /me/wise-links/:id` | List, save and remove the caller's own [links to Wise transactions](decisions/013-bank-links.md). Browser session only. A token gets a `401`. |

Trip-scoped invite, membership, receipt, photo and file endpoints apply their respective access checks. The browser sends `X-Splitfairy-Account` on account-bound requests. A mismatch with the authenticated identity returns `401`. Handle `401` by recovering the session, `403` by stopping the operation, and `409` by refreshing before a user-driven retry. The [server routes](../../apps/server/src/app.ts) and [shared schemas](../../packages/domain/src/model.ts) define current behavior. See [AI assistants](../ai-assistants.md) for assistant setup.
