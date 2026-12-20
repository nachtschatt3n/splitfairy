# v0.17.1 candidate

Starting commit 17d7495, the released v0.17.0. B13b reads a receipt in the currency it was printed in.

Scanning took the currency from the TRIP, so a dollar receipt on a euro trip was read as euros, its
sales tax and automatic gratuity were dropped on instruction, its month-first date became an
impossible month, and the self-check then pressed the model to close a gap that was never a misread.
Found on a live receipt after v0.17.0 was frozen; pre-existing, not a regression.

B13b-1 detect the printed currency. B13b-2 one set of extraction rules for every receipt.
B13b-3 date order follows the receipt. B13b-4 the review screen works in the receipt's currency and
converts once. B13b-5 a scanned receipt may carry what was actually paid. See
[acceptance](acceptance.md), [estimates](estimates.json) and decision
[011](../../architecture/decisions/011-foreign-currency-entry.md).
