# Architecture

Node 24 runs a Fastify server that serves the production React PWA, REST API and MCP endpoint. SQLite is the authority for account records, access grants, trip data, mutations and expense revisions. Receipt pages, trip photos and stay documents live beside the database on the data volume. Deploy one server instance with storage that supports SQLite WAL locking.

The PWA uses Dexie for local trip snapshots and pending changes. Fastify validates all commands and persists changes before returning a fresh snapshot. Server-sent events notify connected browsers that a trip changed, prompting a refresh. MCP adapts tool calls into the same REST operations under the caller's token.

The server queues receipt extraction against an Ollama vision model. SMTP delivers sign-in codes, invitations and settlement reminders. Optional place lookup uses a Nominatim-compatible endpoint. An [exchange rate](decisions/019-exchange-rate-from-wise.md) can be fetched from Wise. None of them acts as the source of trip or ledger records.

- [Domain model](domain-model.md)
- [Accounting](accounting.md)
- [Authorization](authorization.md)
- [Offline synchronization](offline-sync.md)
- [Receipt processing](receipt-processing.md)
- [API](api.md)
- [Decisions](decisions/README.md)
