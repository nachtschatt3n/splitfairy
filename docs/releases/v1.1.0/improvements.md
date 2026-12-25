# Follow-up owner

The coordinator owns these. Record defects and automate a regression for each reproducible failure. Recheck at the next release.

Limits accepted with the plan:

- The reader can miss a credit on a receipt whose printed total is the one before it. Then the totals match and nothing asks. The hint under the total helps, and the measurement counts it.
- A voucher read as a discount is shared like an ordinary discount, without a question.
- An older app or a direct API call can still change the payer of an expense with a payer's credit.
- If somebody typed the full price from the bill, the question about double entries does not notice the scanned receipt.
- If somebody moves a person to another family while an expense with a shared credit waits offline, the credit stays divided among the old families. The code review found it. The plan does not change then, so nothing asks. Fixed amounts in any other split behave the same way.
- A redeemed voucher that is named after the next purchase, without a word for redeemed that the rule knows, is left out if only the full total is printed. A missed credit that equals a line of included tax to the cent is hidden in the same way, and so is an added tax if the reader takes the subtotal for the total. That misreading did not occur in the measurement. The reviews found all three.
- A way of paying that the rules do not know can be read as a credit. The review then asks about it.
- Reading credits is measured on invented receipts only. In the photo tier one item, `Sonnencreme`, is now misspelled, with the right amount.
- Receipt photos follow a redirect of the address in `OLLAMA_URL`, also to another host. The security review found it, and the README says so.

From earlier releases:

- H20, due in this release, is part of the [plan](plan.md).
- The follow-ups of [v1.0.0](../v1.0.0/improvements.md) stay open, among them a rollback in production, two physical phones and the finding in the base image, due by mid-January 2027.
