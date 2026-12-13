# Security principles

Authenticate writes and protected reads on the server. Check current membership and operation-level permissions before accessing trip data. Validate command values, versions, referenced records and upload types at the boundary. Keep finance calculations deterministic and require human confirmation for model output.

Use HTTPS in production and keep personal access tokens, SMTP credentials and signing secrets in private configuration. Deploy with minimal filesystem and service permissions. Treat new data channels and browser persistence as authorization boundaries. Track outstanding gaps in [current state](../roadmap/current-state.md) and require an independent security review for release.
