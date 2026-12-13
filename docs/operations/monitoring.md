# Monitoring

The server writes structured logs to stdout, exposes `/healthz` for process liveness and `/readyz` for access to SQLite, and handles SIGTERM. Readiness covers a database query. Verify SMTP, receipt extraction and backup health separately.

Monitor probe failures, repeated server errors, filesystem space, receipt processing failures, backup age and SMTP failures. Check the last completed backup and track when a restore was last verified. Production alert and log-sink configuration lives with the deployment. Keep trip identifiers and mail metadata within the authorized operator audience.
