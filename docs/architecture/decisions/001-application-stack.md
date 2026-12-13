# 001. Application stack

**Status** Accepted and implemented.

Use Node 24, Fastify and SQLite for authoritative state. Serve the React PWA from the same application and use Dexie for browser persistence. This keeps local development and self-hosting compact while providing transactions and a shared origin. Operate a single writer deployment on storage that supports SQLite locking.
