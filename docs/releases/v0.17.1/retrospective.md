# v0.17.1 retrospective

Released 2026-12-20. Commit `158622ce631e82ce68ee925cc35a2479966bed0f`, image
`sha256:fd8b57b4a41cea6ede9ef98de8bf5e66e27c7ed29070276fb9120039463261a6`, promoted by digest
without a rebuild, picked up by Flux on its own scheduled scan, ready in under two minutes with
zero restarts, and confirmed live by comparing the running container's digest with the attested one.

## Did it work on the receipt that caused it?

The live receipt was re-scanned through the deployed pipeline. Measured, not assumed:

| Defect | Before | After |
|---|---|---|
| Currency | stored as euros | **USD** |
| Date `12/20/26` | blank | **2026-12-20** |
| Automatic gratuity `$16.44` | dropped | **captured** |
| Sales tax `$6.80` | dropped | **captured** |
| `1 Extra Plate` printed `$0.00` | read as `$1.00` | **still `$1.00`** |
| `Water` (free) | carried the next line's `$0.95` | **still carried it** |

**Four of six fixed in code. Two were not.** Both survivors are vision-model misreads that the
prompt changes were meant to address — the rule that a line with no price of its own belongs to the
item above it, and the instruction never to change a price so the items add up. Neither took.

This matters more than it looks, and it is the main lesson of this release. The code defects were
real and are fixed; but the two faults a reader would most likely notice on the paper were in the
model's reading, and a prompt rule is a request, not a guarantee. Any claim that "the scanner now
reads tips correctly" is true of the pipeline and only probably true of any given receipt.

What saves it is that the app now **shows** the disagreement. Before, the items could not reach the
total because tax and gratuity had been dropped on instruction, so a genuine `$1.00` misread was
invisible inside a `$23.24` shortfall. Afterwards the items came to `$106.44` against a `$105.44`
receipt, and the review screen refused to confirm a `$1.00` difference. The human check caught what
the model got wrong, which is what it is for.

## Measurement

Estimated 4 hours, 1 working day, 400,000 tokens. Actuals **unattributable** again, for the third
consecutive release: no per-lane time or token metering exists, and five review rounds ran as
separate agents on another provider's meter. Instrumenting this was the first assigned follow-up
from v0.17.0 and was not done before this release shipped. Recorded as a miss, not as a caveat.

## What the five review rounds cost and bought

Ten reviews. Nine blocking findings. Two of the nine were regressions introduced by fixes for
earlier findings **in this same release** — a pattern now seen in two consecutive releases. Two
further findings were not defects in the code at all, but false claims in this release's own
acceptance record: that `npm run typecheck` passed when it did not, and that mutation coverage was
complete when it was not.

Rounds 1, 2, 3 and 4 each found at least one guard with no test that could fail, every time after
the author had mutation-tested and closed the previous round's gaps. The explanation is not that
the technique fails. The author chooses which lines to mutate and chooses the ones already in mind.
Only a second party chooses the others. In round 5 an independent reviewer checked the acceptance
record line by line and found every claim true — the first time that happened.

## Carried forward

See [improvements](improvements.md). The two residual misreads are assigned there with a concrete
next step rather than left as "the model is sometimes wrong".
