# Deployment

Run one Node 24 container behind HTTPS with a persistent data volume supporting SQLite WAL locking. The server requires `ADMIN_EMAIL` and `AUTH_SECRET`. Configure SMTP for authentication, `PUBLIC_URL` for background mail and the intended private Ollama endpoint for receipt extraction. Use private configuration for credentials and runtime endpoints.

The existing [release and Flux instructions](../deployment.md) describe the application image and promotion flow. Verify the commit, image digest and release evidence before promoting an authorized release. Verify readiness, application load, authentication and receipt extraction after deployment. Use the [rollback runbook](rollback.md) if validation fails.

## Production configuration and administrator rotation

Set `NODE_ENV=production`, an HTTPS origin in `PUBLIC_URL` (no path, credentials, query or fragment), and `SMTP_HOST`. Remove `MAIL_CAPTURE_DIR`. Cookies require HTTPS. Local development can capture mail and defaults to a localhost origin. Configure a different origin explicitly for access from another device. Only configure `TRUSTED_PROXIES` with the comma-separated IP addresses or CIDRs of your actual ingress. Restrict direct access to the service and have the edge overwrite incoming X-Forwarded-For with the verified client address. Without a trusted peer the socket address determines rate limits. Check client separation, secure cookies, SMTP delivery and all link destinations before rollout.

`ADMIN_EMAIL` is authoritative on startup. Rehearse on an isolated [restore](restore.md). With writers stopped, a verified [checkpoint](backup.md) and the proposed environment, preview the existing database read-only with `node dist/server/apps/server/src/index.js --preview-admin`. Confirm the account and promotion and demotion counts privately. An address without an account gets installation privileges at first verified sign-in. Check access to that mailbox before proceeding.

On an authorized restart, role changes and the `admin_audit` records commit together. Affected sessions, API tokens, codes and recovery links including links issued by a former administrator are invalidated. Trip memberships remain unchanged. Verify fresh sign-in and privileges for both users and issue replacement tokens only as needed. To reverse a rotation, preview and restart with the previous address. Credentials remain revoked. Use the [rollback procedure](rollback.md) for a failed upgrade.
