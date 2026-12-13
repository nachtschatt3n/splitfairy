# Offline synchronization

The service worker provides the app shell. Dexie stores trip snapshots, a command outbox and queued receipt photos. The PWA overlays pending commands onto the latest snapshot for immediate feedback. Replay sends photos first, then commands in sequence order. Commands use a mutation ID for deduplication and expected version for conflict detection. Successful replay replaces the snapshot with the server view.

A network failure or temporary server failure keeps a command pending. A conflict or permanent rejection parks the command for review. Session expiration pauses sync. Confirmed sign-out currently clears snapshots and pending work after displaying a discard warning. The current uploader removes permanently rejected photos and reports that the user should take them again.

The local schema currently keys snapshots and queues by trip without an account partition. The target is to bind cached data, receipt drafts and pending work to both account and trip, keep work recoverable through session loss and block replay under a different account. Cover sign-out, shared browsers, revocation and reconnection with existing and migrated local data. See [offline client](../../apps/web/src/offline.ts) and [queue tests](../../tests/offline-queue.test.ts).
