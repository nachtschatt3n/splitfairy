# Security review

**Approved**, no findings. The gate was attacked over REST and MCP as organizer, member, viewer and outsider: forged entry fields, linked stay costs, drafts, void and restore, stale versions and replays. Nothing bypassed it, no refusal exposed trip data to an outsider, and a retried queued command was applied once.

Not done: a dedicated secret scanner, physical devices, and the reviewer did not run WebKit or Firefox.
