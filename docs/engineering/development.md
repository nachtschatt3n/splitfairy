# Local setup

Use Node 24, npm ci and npm run engineering:preflight. For UI work use npm run dev:ui with a mock backend or use the [local setup](../../README.md) with a disposable DATA_DIR. Never point tests at a running private trip instance. Playwright replaces .e2e. Use a disposable worktree per run.

Engineering regression tests exercise shell and archive commands on Linux. Install Bash, Git, util-linux (flock), jq, zip, unzip and GNU coreutils. The loopback promotion check additionally requires Docker Buildx. Provider tests use disposable local mocks.
