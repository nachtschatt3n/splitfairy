# Domain model

SQLite stores a JSON aggregate per trip. It contains families and people, schedule entries, stays, journey legs, shared lists, expenses, payments, receipt metadata and attachment references. Each leg refers to a transport. Events can refer to weighted participants and shopping items can belong to events. SQLite stores trip memberships and invitations alongside the aggregate.

`User`, `Person` and trip membership have distinct roles. A user signs in. A person represents travel participation and can carry an email. A membership grants access to the trip. Family records provide the wallet identifiers used to settle money. Organizers grant access separately by inviting an email to a role. Acceptance creates the active membership.

The trip fixes its currency at creation. Expenses contain payers, lines, splits and calculated allocations. Payments connect families. Mutations check referenced entities and entity versions. Existing trip data can omit newer optional fields, so readers and changes to the aggregate need to account for older records. Evidence lives in [domain schemas](../../packages/domain/src/model.ts) and the [SQLite store](../../apps/server/src/store.ts).

Trip creation and date edits require valid dates spanning at most 366 days inclusive. Editing other fields leaves legacy ranges untouched. Posted and void expenses cannot return to draft. A void or restore retains the original amount, split and payers. The store rejects new repayments if it cannot validate existing balances. Repayment mutation IDs and command digests remain with the trip after edits and deletions so a delayed retry cannot recreate a deleted payment. Pruning keeps these entries even after the ordinary 180-day mutation window.
