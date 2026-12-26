# Permissions

| Actor | Current authority |
| --- | --- |
| Unauthenticated caller | Reach public application entry points, request sign-in under the configured policy and report a crash of the app. |
| Account with no membership in the requested trip | Use permitted account and installation operations. Trip reads and writes require a grant for that trip. |
| Trip viewer | Read the trip, view attachments, and use financial reports under the same visibility rules as other trip members. |
| Trip member | Read the trip and its attachments, subject to family visibility rules, and perform permitted shared edits. Ownership rules apply to sensitive mutations. |
| Trip organizer | Manage trip settings, people, families, invitations and existing grants, and perform permitted organizer overrides. |
| Installation administrator | Manage signup and sign-in recovery, create trips, read, finish and delete feedback, read and delete crashes, and read how the app is used. Trip data is still scoped by membership. |
| Personal access token | Call eligible REST and MCP operations as its account. Manage tokens through a browser session. Links to Wise transactions, the key for Wise and what it fetches, feedback, crashes and how the app is used are out of reach. `GET /me` tells it whether its account agreed to the count. |

Any current member, including a viewer and on an archived trip, can keep private links between expenses and their own Wise transactions. Only the person who made a link can see or remove it. Organizers and administrators have no access through the app. Only the administrator of the installation can save a key for Wise and fetch their own transactions with it, on trips they are a member of.

Anyone with an account can send feedback in the browser and take back their own report. They cannot read reports, also not their own. Everyone signed in but the installation administrator gets the same `403` for a report that exists and one that does not. A picture of a report hides names and amounts, because the administrator has no access to a trip without being a member. See [privacy](privacy.md#feedback).

Anyone with an account decides for themselves whether it is counted how they use the app, and the server refuses a count without their yes. A crash can be reported by anyone, also without an account, so an entry in the overview may be invented. Everyone signed in but the installation administrator gets the same `403` for a crash that exists and one that does not. See [privacy](privacy.md#crash-reports).

New channels must use the same permission checks as their source data. See [authorization](../architecture/authorization.md) for open-stream revocation and invitation behavior.
