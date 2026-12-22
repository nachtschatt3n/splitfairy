# Handover

C09–14, D12 and P01 are built on `release/v0.19.0`, followed by corrections to the conflict recovery: new IDs for restored items, review for edits built on a refused one, and forms that save against the item they opened. A review of pre-squash commit `04b4334` then found that the trip settings and exchange-rate forms undid another organizer's edit, that saving a lone traveller undid a new name of their wallet, and that very tall receipt pages took up to twice the memory. All three are fixed. The images sent for the scored receipts below are unchanged, pixel for pixel, so the scores still apply.

Receipt scores, from [receipt reading](../../engineering/receipt-reading.md), on four synthetic receipts, three runs each before and after:

| | Clean before | Clean after | Photo before | Photo after |
|---|---|---|---|---|
| Extracted | 4/4 | 4/4 | 3/4 | 4/4 |
| Total right | 4/4 | 4/4 | 2/3 | 4/4 |
| Items exact | 22/25 | 22/25 | 4/21 | 16/25 |

A receipt that fails to extract is not counted, so the denominators differ. In the photo tier every printed price now sits with its own item. The nine remaining misses are labels: eight lost the leading quantity (`Kids Waffle` for `1 Kids Waffle`), which is new with deskewing, and one gained the modifier above it. One receipt also lists a price-less extra at 0.00. No real photo has been scored.

Local browser runs used one cached Chromium: the whole mocked project, and the real-server offline-sync, crud, currency, update and crash specs at desktop and phone size. The remaining real-server specs, WebKit and Firefox are left to CI. Reviews and deployment are outstanding until [metrics](metrics.json) says released.
