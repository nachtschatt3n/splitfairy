# API

REST is under `/api/v1`. The PWA uses its session cookie. Assistant clients can use an `Authorization: Bearer` personal access token for eligible routes, including stateless MCP requests to `POST /mcp`. Token management requires a browser session. Keep tokens out of URLs and fixtures.

| Endpoint under `/api/v1` | Contract |
| --- | --- |
| `GET /me`, `POST /auth/request`, `POST /auth/verify` | Identify the current caller or sign in with an emailed code. |
| `GET /trips`, `GET /trips/:tripId` | List accessible trips and fetch a membership-filtered trip view. |
| `POST /trips/:tripId/commands` | Apply an entity change using `mutationId`, `expectedVersion`, `entity`, `action` and `value`. |
| `GET /trips/:tripId/events` | Subscribe to change hints, then fetch the current trip view. |
| `GET /trips/:tripId/settlement` | Compute current balances, suggested transfers and whether the count is provably optimal. |

Trip-scoped invite, membership, receipt, photo and file endpoints apply their respective access checks. Handle `401` by recovering the session, `403` by stopping the operation, and `409` by refreshing before a user-driven retry. The [server routes](../../apps/server/src/app.ts) and [shared schemas](../../packages/domain/src/model.ts) define current behavior. See [AI assistants](../ai-assistants.md) for assistant setup.
