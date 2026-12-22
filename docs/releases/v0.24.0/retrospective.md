# Retrospective

Not due before the release. What the design phase showed so far:

- The first idea for a merge let the user mix amounts from both expenses. Letting them pick the expense with the right amounts removes a whole class of ledger mistakes and most of the screen.
- Running the older versions decided two things that reading had left open: where the answer is stored, and that the merge is an action of its own.
- The challenge found that the question before saving had no way to say "one payment" without losing the new entry, and that a merge could lock a stay's form. Both came from following one ordinary case, a scanned hotel or dinner bill, through every screen.
