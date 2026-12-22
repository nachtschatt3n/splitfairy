# Permissions

| Actor | Current authority |
| --- | --- |
| Unauthenticated caller | Reach public application entry points and request sign-in under the configured policy. |
| Account with no membership in the requested trip | Use permitted account and installation operations. Trip reads and writes require a grant for that trip. |
| Trip viewer | Read the trip, view attachments, and use financial reports under the same visibility rules as other trip members. |
| Trip member | Read the trip and its attachments, subject to family visibility rules, and perform permitted shared edits. Ownership rules apply to sensitive mutations. |
| Trip organizer | Manage trip settings, people, families, invitations and existing grants, and perform permitted organizer overrides. |
| Installation administrator | Manage signup and sign-in recovery and create trips. Trip data is still scoped by membership. |
| Personal access token | Call eligible REST and MCP operations as its account. Manage tokens through a browser session. Links to Wise transactions are out of reach. |

Any current member, including a viewer and on an archived trip, can keep private links between expenses and their own Wise transactions. Only the person who made a link can see or remove it. Organizers and administrators have no access through the app.

New channels must use the same permission checks as their source data. See [authorization](../architecture/authorization.md) for open-stream revocation and invitation behavior.
