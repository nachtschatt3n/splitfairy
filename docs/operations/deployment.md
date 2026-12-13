# Deployment

Run one Node 24 container behind HTTPS with a persistent data volume supporting SQLite WAL locking. The server requires `ADMIN_EMAIL` and `AUTH_SECRET`. Configure SMTP for authentication, `PUBLIC_URL` for background mail and the intended private Ollama endpoint for receipt extraction. Use private configuration for credentials and runtime endpoints.

The existing [release and Flux instructions](../deployment.md) describe the application image and promotion flow. Verify the commit, image digest and release evidence before promoting an authorized release. Verify readiness, application load, authentication and receipt extraction after deployment. Use the [rollback runbook](rollback.md) if validation fails.
