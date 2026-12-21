# Offline synchronization

The service worker provides the app shell. On a device marked personal, Dexie opens one database for the trusted account. It stores snapshots, pending commands and receipt uploads by trip. Receipt review drafts also use the receipt ID and version. The app leaves legacy unowned storage unopened. On a shared device, saving changes requires a connection.

The PWA overlays pending commands onto the latest snapshot. The browser publishes personal-device trust after the initial snapshot commits. Packing and shopping choices on a trusted device are scoped by account and trip. Shared browsers keep them in memory. An IndexedDB write transaction assigns the next sequence across tabs, even after clock rollback. Replay sends photos first and then commands in sequence order. Commands carry a stable mutation ID and expected entity version. Receipt uploads carry a stable upload ID. The server checks the request’s `X-Splitfairy-Account` header against the authenticated identity. On success, the browser saves the returned snapshot and removes the acknowledged outbox entry.

Transient errors leave work queued. Conflicts and permanent rejections stay in People & settings until the user resolves or discards them. Failed uploads remain available to retry or discard. On session expiry or account switch, the browser locks the previous trusted account, clears its trip snapshots and keeps its unfinished work. Sign in as that account and enable personal-device storage again to resume. Confirmed sign-out clears the current account’s local records after warning about pending work.

A missing list entry hides the snapshot while the browser checks the individual trip. Only an authenticated trip read with HTTP 403 and the server code `TRIP_ACCESS_DENIED` confirms revocation. A generic denial or gateway HTML cannot authorize a purge. Overlapping refreshes stop together on expiry or revocation.

## Refused edits

A rejection (HTTP 4xx other than 409) can pass later, for example once a missing family exists, so it keeps **Retry unchanged**. A conflict (HTTP 409) cannot, because versions only move forward. It offers a comparison instead.

- The comparison uses the last snapshot from the server, without local edits on top. It lists each differing field by name, with the server's value and the queued value. Expenses keep their own review with the effect on every family and person.
- Saving asks for confirmation, then replaces the whole item. One IndexedDB transaction swaps the queued command for one with a new mutation ID and the compared version, in the same place in the queue. If the server has moved on again, it refuses that too and the comparison starts over.
- An item missing on the server can be added again. A queued removal of an item that changed is confirmed against its current details. Voiding applies to the expense as it now stands.
- Links to things removed meanwhile are left out and the screen says so. If a required link is gone, the change cannot be sent but stays queued and readable.
- A stay's booking cost is an expense with its own version. The comparison shows the amount, payer and shares, and targets the cost the stay has now. An edit without a cost leaves the server's cost alone.
- Later queued edits to the same item wait for review with the refused one. They expect the version it would have produced. If another person's edit produced that version, sending them would overwrite it unnoticed.
- Viewers, and everyone on an archived trip, can read or discard a refused change but not send it. The queue checks this and personal-device trust again when saving. Making a private packing item visible to everyone needs an explicit warning and confirmation.

See the [comparison](../../apps/web/src/compare.ts), its [tests against the server store](../../tests/conflict-compare.test.ts) and the [browser tests](../../tests/browser/conflict-recovery.spec.ts), which also cover a receipt upload cut off after the server committed it.

## Revocation and reopening

When the browser learns that access was revoked, it clears the affected trip’s snapshot, outbox, uploads, receipt drafts and its place as the last trip. It also clears receipt drafts when their server version changes or the receipt is no longer editable. A network-disconnected personal device can still display its last authorized copy until it receives an access update. Late responses are checked against the selected trip and current account before they update the UI.

See the [offline client](../../apps/web/src/offline.ts) and [account isolation browser tests](../../tests/browser/account-isolation.spec.ts).

A personal device reopens the last trip when the app starts at `/`, online as well as offline. `/trips`, deep links and sign-in links keep their own destination, and a waiting invitation shows the trip list first. If the reopened trip is no longer listed, or reading it returns 403 or 404, the app forgets it and shows the list. Only `TRIP_ACCESS_DENIED` deletes local work.
