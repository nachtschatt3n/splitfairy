# Authorization

The caller authenticates through a session or personal access token. The store looks up the caller's normalized email in `memberships` for the requested trip, then applies role and entity rules. Listing trips filters by membership. Viewers have read-only access. Organizers manage access for their trip. Installation administrators manage app settings and sign-in recovery through the configured policy.

Organizers invite a specific email to a specific trip and role. An unexpired invitation allows the recipient to sign in, then they can accept or decline it in the app. Acceptance creates the membership and consumes the invitation. Invitations expire after seven days. Saving a participant or editing their contact email has no effect on access. Invite, acceptance, decline, role changes and removal are recorded in the access audit.

Commands, attachment downloads, settlement, reminders and assistant tools check current membership. Server-sent events recheck authentication and membership before each change notification and keepalive, and close the stream after access is lost. Existing grants carry over automatically with their original trip and role. The [migration runbook](../operations/memberships.md) describes the system audit record. See the [permissions matrix](../security/permissions.md) and [REST handlers](../../apps/server/src/app.ts).
