# Security review

Pending. No candidate exists.

The review should cover:

- **Rights.** Each answer needs the right to edit or void the expense it changes. A merge needs both, and must not become a way to attach another person's receipt or to void their expense.
- **Exception for receipts.** The relaxed `RECEIPT_LINK_FIXED` applies to the server's own list of the voided expense, never to IDs sent by a client.
- **Private data.** The answer holds two IDs, two dates and two totals that every member can already see. A private Wise link must not show, by its presence or by moving, that it exists.
- **Limits.** The number of listed expenses, the size of the stored answers, and the time to find pairs in a trip made to be slow.
- **Assistants.** A title in `possible_duplicates` is text from another member. It must not be presented as an instruction.
