# Receipt processing

The server accepts up to eight image pages per receipt, normalizes them and stores JPEG pages on the data volume. A worker claims queued receipts and calls the configured Ollama model. Extracted merchant, date, total and line items are proposals. The worker moves a completed extraction to review or records a failure. Interrupted processing returns to the queue on restart.

The reviewer compares the images and proposals, corrects the draft and chooses each split. The server validates the resulting expense before it affects family balances. Failed jobs can be retried or opened for manual review with the saved images. Failed or reviewed receipts can be dismissed. Personal devices save edits to a review draft for the current receipt version. The merge flow copies pages into one receipt, replaces the source records and rereads the merged receipt. The saved images are evidence for review, so editing extracted fields leaves the page content intact.

Test with generated receipts, representative dates, multi-page scans and mismatched totals. Use [the receipt worker](../../apps/server/src/receipt.ts) and [receipt-flow browser tests](../../tests/browser/receipt-flow.spec.ts) when changing this pipeline.

## Review and retry

An invalid or missing date stays blank. Only a single matching meal with participants can be suggested. When multiple people could share an extracted item and there is no clear meal, the reviewer must choose a target for that item or apply a choice to all. Correcting the date clears meal suggestions and keeps deliberate choices. Extracted amounts outside the integer-cent range stay blank and do not contribute to pending totals. A voided expense releases its receipt for review. Only posted links remove receipts from pending spend.

The manual expense and receipt editors stay open after a failed submission. Within that editor an unchanged retry reuses the expense, line and mutation IDs. Changing the submitted data rotates the mutation ID. A successful response or durable local queue entry closes the editor. Viewers and archived trips have no receipt write controls.

Use one writer and a data volume supporting hard links within it. Each claim, interrupted reset and completion advances the receipt and trip versions. Completion rereads the current trip and checks the processing version so unrelated edits survive. The worker skips unreadable trip records. Extracted prices must represent exact cents within the domain limits.

Uploads and merges first write and verify all new pages under `.receipt-work`. Exclusive links publish them without replacing earlier files. A failed database change removes only this attempt’s links. At startup the server compares staged files by inode and retains every page referenced by a trip. A merge checks source versions and saves source metadata, page offsets and retired IDs in `receipt_sources` with the trip update. Cleanup compares source and target bytes before deleting the retired pages, and resumes on startup. Investigate interrupted legacy writes with a verified backup before removing any files without staging evidence.

The model should copy the printed numeric date verbatim. The server validates calendar dates and handles US month-first and European day-first dates using the trip currency. Review the date on receipts from a different locale before posting.
