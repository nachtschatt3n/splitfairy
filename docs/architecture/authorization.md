# Authorization

The caller authenticates through a session or personal access token. The store looks up the caller's normalized email in `memberships` for the requested trip, then applies role and entity rules. Listing trips filters by membership. Trip organizer powers are scoped to that trip. An installation administrator manages app settings and sign-in recovery under the configured policy.

Participant email can affect eligibility for a sign-in code and family-specific filtering. Trip authorization uses the separate membership table. The current person-save command can create an explicit invitation. An invitation for an existing account can be promoted immediately, while a new account joins on successful sign-in.

Use the same membership checks for command handlers, attachment downloads, settlement, notifications and assistant tools. SSE currently checks membership on connection and sends trip-change hints. Revocation for an already open stream requires further work. See the [permissions matrix](../security/permissions.md) and [REST handlers](../../apps/server/src/app.ts).
