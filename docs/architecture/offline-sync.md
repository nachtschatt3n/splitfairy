# Offline synchronization

The service worker provides the app shell. On a device marked personal, Dexie opens one database for the trusted account. It stores snapshots, pending commands and receipt uploads by trip. Receipt review drafts also use the receipt ID and version. The app leaves legacy unowned storage unopened. On a shared device, saving changes requires a connection.

The PWA overlays pending commands onto the latest snapshot. The browser publishes personal-device trust after the initial snapshot commits. Packing and shopping choices on a trusted device are scoped by account and trip. Shared browsers keep them in memory. An IndexedDB write transaction assigns the next sequence across tabs, even after clock rollback. Replay sends photos first and then commands in sequence order. Commands carry a stable mutation ID and expected entity version. Receipt uploads carry a stable upload ID. The server checks the request’s `X-Splitfairy-Account` header against the authenticated identity. On success, the browser saves the returned snapshot and removes the acknowledged outbox entry.

Transient errors leave work queued. So do 408 and 429, with which the server asks for the same request again later. Conflicts and permanent rejections stay in People & settings until the user resolves or discards them. No receipt photo that fails holds back the edits. One the server refuses, or that the browser can no longer read, is parked with the reason, to retry or discard. One that does not get through this time stays queued behind the other photos, and the replay goes on with the edits. A waiting photo can be discarded in People & settings unless it is on its way in this tab. The photo keeps a mark from before its first upload until the server refuses that one, so after a lost answer the confirmation says that it may already have arrived. Photos queued before v0.24.1 have no mark and are treated the same. If the server turns a photo away for now, for lack of space or because of too many requests, it did not arrive: the photo waits and shows that reason.

Two known limits. An upload that gets no answer at all holds back the edits of that trip, and the trips after it, until it is given up after three minutes. And changes are sent in the order in which they were made: a packing item added for everyone and then limited to the own family, both offline, is visible to the others between the two, or longer if the connection drops in between.

On session expiry or account switch, the browser locks the previous trusted account, clears its trip snapshots and keeps its unfinished work. The sign-in page says that unsent changes are kept only if this account has some on the device. If the session ended while an entry was being saved on a shared device, it says that the entry was not kept and has to be checked. A form that was only open closes without that note. Sign in as that account and turn offline access on again to resume. Until then a notice names the number of unsent changes and offers to do so, and neither the sync indicator, People & settings nor Balances treat the trip as complete. Only these counts are read while offline access is off. A change or receipt photo counts from the moment it is stored on the device, not only when its upload has ended. Confirmed sign-out clears the current account’s local records after warning about pending work.

A missing list entry hides the snapshot while the browser checks the individual trip. Only an authenticated trip read with HTTP 403 and the server code `TRIP_ACCESS_DENIED` confirms revocation. A generic denial or gateway HTML cannot authorize a purge. Overlapping refreshes stop together on expiry or revocation.

After the signed-in account's list of trips arrives, every unlisted trip with anything on the device is checked this way: saved copies, queued changes, photos and receipt drafts. After a session expired, there is no saved copy left to find it by. If a confirmed revocation deletes unsent changes, the app says how many.

## Connections that do not answer

A request can also get no answer at all, on a weak signal or behind a captive portal, while the browser still reports a connection. Each request is given up after 15 seconds.

- Opening a trip shows its saved copy at once. Until the server has answered, the indicator says **Checking…** and balances count as incomplete.
- A start waits five seconds for the server, then shows the saved copy of the trip in the address or of the last trip. If the list of trips was the last screen, it lists the trips saved on this device and says that the server cannot be reached. It does the same after a start without a connection. The list asks again every 15 seconds. It never appears on a shared device, and an answer about another account or an ended session hides it. If the answer comes later, it fills in the account without closing what is open. An answer about another account, or an ended session, locks the device and hides the trip.
- A refresh without an answer shows **Offline**, also when another one has started meanwhile. Only a later success outdates a failure. The 15-second poll does not start while a refresh of the same trip is running, so an open trip says Offline within about 30 seconds.
- The poll goes on, so the app recovers without an event from the browser. It then also asks again who is signed in.
- On a shared device nothing is saved. An open trip and its forms stay on screen while the server does not answer, and saving needs a connection.

## Trips that are not open

After each successful refresh, and every 15 seconds in the trip list, the app sends what waits in the account's other trips, one trip after the other. A refusal or a server error in one trip does not hold up the next. If a request gets no answer at all, the round ends and starts again later. The trip list marks trips with unsent changes or changes to review. An open trip never says **All synced** while another one has unsent work.

## Refused edits

A rejection (HTTP 4xx other than 401, 408, 409 and 429) can pass later, for example once a missing family exists, so it keeps **Retry unchanged**. A conflict (HTTP 409) will not, because the item has moved past the expected version or is gone. It offers a comparison instead.

- The comparison uses the last snapshot from the server, without local edits on top. It lists each differing field by name, with the server's value and the queued value. Expenses keep their own review with the effect on every family and person.
- Saving asks for confirmation, then replaces the whole item. One IndexedDB transaction swaps the queued command for one with a new mutation ID and the compared version, in the same place in the queue. If the server has moved on again, it refuses that too and the comparison starts over.
- An item missing on the server can be added again, always under a new ID (see below). A queued removal of an item that changed is confirmed against its current details. Voiding applies to the expense as it now stands.
- Links to things removed meanwhile are left out and the screen says so. If a required link is gone, the change cannot be sent but stays queued and readable.
- A stay's booking cost is an expense with its own version. The comparison shows the amount, payer and shares, and targets the cost the stay has now. An edit without a cost leaves the server's cost alone.
- Later queued edits to the same item wait for review with the refused one. They expect the version it would have produced. If another person's edit produced that version, sending them would overwrite it unnoticed.
- The same goes for an edit made after the refusal from a screen that still showed the refused change. The overlay remembers which queued change each item on screen comes from, and the queue parks an edit whose source was refused, even if that source has since been discarded or replaced. The snapshot record keeps the last 200 such IDs per trip.
- Forms save against the item as it was opened. If a newer version arrives behind an open form, saving is refused and compared instead of overwriting it. On a shared device nothing is queued, so the form reports the conflict and has to be opened again.
- Trip settings are one record with one version, so its forms send only the settings changed in them and what others changed in the rest stays. If one of the same settings has changed since the form opened, the edit goes out against the opened version, so it is refused and compared. Each currency’s exchange rate has its own form, which shows the current rate until someone types and writes nothing before that. A queued change carries only that rate, and the overlay merges it into the others. A first or last day that no longer fits the other person's dates is stopped in the form.
- Every change and upload raises the version of the trip, this device’s own included. A queued settings change therefore also keeps what its settings were on the screen it was made on. Before sending it, the replay reads the trip: if those settings are still the same, it goes out against the version just read. If somebody else changed one of them, it keeps its old version and is refused and compared. The server takes only its exact current version, so a change made after that reading is refused too. Changes queued by an older version of the app have no such record and keep their version.
- Renaming someone who travels alone also renames their wallet, against the wallet as the form opened it. Saving anything else about them leaves the wallet alone.
- If the trip was archived or the person made a viewer while photos were waiting, no photo is sent any more. Those the trip already contains leave the device, and the others are parked with that reason, so they can be discarded. The changes still go to the server once each. On an archived trip it recognises one it saved before, by its mutation ID, and refuses the others. It refuses a viewer before it looks at that ID, so a viewer can be told that a change was refused although it had been saved. After the trip is opened again, each refused item needs a retry.
- Viewers, and everyone on an archived trip, can read or discard a refused change but not send it. The queue checks this and personal-device trust again when saving. Making a private packing item visible to everyone needs an explicit warning and confirmation.
- An answer about two similar expenses ([decision 016](decisions/016-expenses-entered-twice.md)) counts as writing both. If it is refused, later queued edits of either wait with it. After a conflict it can only be discarded: if the question is still open, it is under Spend again.

### Versions and removed items

A version only moves forward while its item exists. The server keeps nothing about a removed item, so an ID used again starts at version 1, and a stale change that expects version 1 would match it. The app therefore never reuses the ID of a removed item:

- **Add it again** creates the item as `<original ID>~<UUID>`. A stale change under the old ID is refused by the server, whichever device it comes from.
- The part before `~` identifies the item. A stale edit or removal is compared with the restored item and applies to it only after confirmation, instead of adding it a second time. Two devices that both add it again before hearing from each other still create two entries. An original ID longer than 63 characters gets a plain new UUID, which is safe but not recognized.
- Queued changes on the same device follow the new ID. Those to the item itself wait for review. Those that only refer to it, such as a leg in a restored car or shopping for a restored plan, keep their state and point at the new entry.
- Links the server dropped with the item are not rebuilt, and the screen says which. A booking cost outlives its stay as an ordinary expense. The restored stay links to it again if it is still posted, and a queued change of that cost has to be made under Expenses.

The server does not enforce this. Another API client that creates an item under the ID of a removed one restarts its versions. Remembering removed IDs on the server would close that, at the cost of a new stored record. The app does not need it.

See the [comparison](../../apps/web/src/compare.ts), its [restored IDs](../../apps/web/src/restored.ts), the [tests against the server store](../../tests/conflict-compare.test.ts) and the [browser tests](../../tests/browser/conflict-recovery.spec.ts), which also cover a receipt upload cut off after the server committed it.

## Revocation and reopening

When the browser learns that access was revoked, it clears the affected trip’s snapshot, outbox, uploads, receipt drafts and its place as the last trip. It also clears receipt drafts when their server version changes or the receipt is no longer editable. A network-disconnected personal device can still display its last authorized copy until it receives an access update. Late responses are checked against the selected trip and current account before they update the UI.

See the [offline client](../../apps/web/src/offline.ts) and [account isolation browser tests](../../tests/browser/account-isolation.spec.ts).

A personal device reopens the last trip when the app starts at `/`, online as well as offline. `/trips`, deep links and sign-in links keep their own destination, and a waiting invitation shows the trip list first. If the reopened trip is no longer listed, or reading it returns 403 or 404, the app forgets it and shows the list. Only `TRIP_ACCESS_DENIED` deletes local work.

The account page (`/account`) belongs to no trip and also starts without a connection on a personal device. The app then does not know who is signed in: name, email and tokens are not stored on the device, so the page shows only the device's own settings until the server answers. It asks again when the connection returns. A trip that was open stays open behind the page; switching to a personal device there saves that trip at once, and without one the next trip that is opened.
