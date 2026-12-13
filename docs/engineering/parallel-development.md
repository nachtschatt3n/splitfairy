# Worktrees

Coordinator reserves shared types, dependencies and integration records. Create a dedicated branch with git worktree add -b lane/FEATURE ../splitfairy-FEATURE HEAD. Run npm ci in that tree. Never share node_modules across writable worktrees. Limit a session to a coordinator and three active workers. Serialize shared schema changes. Merge verified commits and rerun combined tests. Reviewers operate on isolated read-only packets.
