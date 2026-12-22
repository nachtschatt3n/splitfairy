# v0.19.0 candidate: refused edits, level receipts, crash reports

Builds on v0.18.0. Gates are in [acceptance](acceptance.md). No schema change and no migration.

- **C09–14** A change the server refused is compared with the server's copy in words and sent again only on purpose. This now covers every kind of item, not just expenses. An item removed meanwhile can be added again under a new ID, so no other stale change can overwrite or remove it. Edits built on a refused one wait for review as well. Trip settings send only what was changed in the form. A receipt upload cut off after the server stored it is sent again without a duplicate. The rules are in [offline synchronization](../../architecture/offline-sync.md).
- **D12** Receipt photos are turned level before the model reads them. Method, limits and numbers are in [receipt reading](../../engineering/receipt-reading.md).
- **P01** The crash screen tells the server that it was shown, with the error class only. See [privacy](../../security/privacy.md).

An update after a start without the server also keeps the open section now, instead of returning to the start.

**Not in this release.** B22 is not included. B06–12 was planned for this version and nothing here claims it.
