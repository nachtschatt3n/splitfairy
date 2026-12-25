# Retrospective

Written before the release, on 25 December 2026. The rollout that day went through on the first try, 71 minutes after the final push.

- **Look at what the old version does before building the new one.** The first measurement already showed that the old reader lists nearly every reward with a minus. It was read as "0 of 8 found", and most of a day went into teaching the model something it did already. The solution that ships is one short file.
- **A gate that covers only the known receipts is too narrow.** The version that was dropped met the rule for the 22 older receipts. A hold-out showed the wrong total. The next measurement should count a loss on every receipt, and repeat each one that differs between runs.
- **Rules that remove lines are dangerous.** Three reviews in a row found another voucher that disappeared. Rules that only move a line need far less proof.
- **Estimates.** The release was announced for the middle of the day and slipped by several hours, all of it in the reader. Everything else had passed CI in the morning. The reader should have been a release of its own.
