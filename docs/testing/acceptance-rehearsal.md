# Seven-day simulation

1. Set up separate Friends and Family access.
2. Plan meals, stays, routes and packing.
3. Record shared payers and scanned groceries.
4. Force a conflict on two disconnected phones.
5. Correct a refund and historical attendance.
6. Revoke access, switch users and restore an independent backup.
7. Reconcile against a separate ledger, export, settle, archive.

Keep all fixtures synthetic. Require zero unauthorized disclosures and exact cents. Record outstanding sync and any missing evidence.

[Offline sync tests](../../tests/e2e/offline-sync.spec.ts) use two separate signed-in browser contexts against the real test server. An edit must arrive exactly once after reconnect. The second edit either collides with an earlier edit and remains available for review, or loses authorization and is removed with the revoked snapshot. Run these tests with the [device matrix](device-matrix.md). Physical camera, cold restart and upgrade evidence still need real phones.
