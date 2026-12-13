# Local setup

Use Node 24, npm ci and npm run engineering:preflight. For UI work use npm run dev:ui with a mock backend or use the [local setup](../../README.md) with a disposable DATA_DIR. Never point tests at a running private trip instance. Playwright replaces .e2e. Use a disposable worktree per run.
