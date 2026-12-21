# Integration order

The coordinator fixes the domain contract before parallel edits. Land H01–10 first. A owns memberships used by C replay and E access controls. B owns historical splits and ISO currency used by D review, E reports and server reminders. F validates restores before any migration. G independently exercises the assembled candidate. H verifies evidence and counts costs from all sessions once. Resolve overlapping edits with the coordinator before merging.

## The v1.3.0 split, and why it is three lanes rather than one

Connecting an expense to a Wise transaction decomposes cleanly, and splitting it buys two things that a
single lane does not.

| Lane | Owns | Touches | Waits for |
|---|---|---|---|
| **N** bank links | the per-user link and ignore tables, and the lifecycle hooks | new tables, `store.ts`, one route in `app.ts` | nothing |
| **Q** reconciliation | the workbench screen and the matching UX | `routes.ts`, `ui.tsx`, `style.css`, new components | N's link shape |
| **R** the Wise connection | fetching, the credential decision, deriving a rate from two amounts | its own module, one route in `app.ts` | nothing |

**First: no decision holds the others hostage.** Whether a Wise token is stored server-side at all is
lane R's to make, and it is the one genuinely contested question in the feature. N and Q are unaffected
by the answer — a link is `{expenseId, transactionId, both amounts}` and contains no secret, so *durable
links do not require a stored credential*. Separating them means R can take the time that question
deserves while the other two ship.

**Second: the collisions are visible.** By the five-file test above, N and R both reach `app.ts`, so
their routes want coordinating or sequencing. Q is the only one of the three that touches `ui.tsx` and
`routes.ts` — which puts it in direct conflict with **M**, the account surface, since that lane adds the
router's first non-trip route. Run Q and M in either order, never together.

Q waits for N only for the link *shape*, not the implementation: agree the type first and Q can build
against it while N is still writing the store.
