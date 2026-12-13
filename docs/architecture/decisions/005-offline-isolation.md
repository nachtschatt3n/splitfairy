# 005. Offline isolation

**Status** Accepted. Account partitioning is planned.

Bind snapshots, queued commands, uploads and receipt drafts to both account and trip. Preserve pending work through recoverable failures and session expiry. Gate replay on a matching authenticated account with current trip access. Handle legacy unscoped data explicitly during migration.
