# 005. Offline isolation

**Status** Implemented for personal-device snapshots, queued commands, uploads and receipt drafts.

Bind snapshots, queued commands, uploads and receipt drafts to both account and trip. Preserve pending work through recoverable failures and session expiry. Gate replay on a matching authenticated account with current trip access. Leave legacy unscoped databases unopened.
