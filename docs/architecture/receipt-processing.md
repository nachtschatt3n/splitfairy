# Receipt processing

The server accepts up to eight image pages per receipt, normalizes them and stores JPEG pages on the data volume. A worker claims queued receipts and calls the configured Ollama model. Extracted merchant, date, total and line items are proposals. The worker moves a completed extraction to review or records a failure. Interrupted processing returns to the queue on restart.

The reviewer compares the images and proposals, corrects the draft and chooses each split. The server validates the resulting expense before it affects family balances. Failed jobs can be retried or opened for manual review with the saved images. Failed or reviewed receipts can be dismissed. Personal devices save edits to a review draft for the current receipt version. The merge flow copies pages into one receipt, replaces the source records and rereads the merged receipt. The saved images are evidence for review, so editing extracted fields leaves the page content intact.

Test with generated receipts, representative dates, multi-page scans and mismatched totals. Use [the receipt worker](../../apps/server/src/receipt.ts) and [receipt-flow browser tests](../../tests/browser/receipt-flow.spec.ts) when changing this pipeline.
