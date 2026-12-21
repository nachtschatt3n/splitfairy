# Code review

**Approved**, no blocking or important finding. The reviewer found no way to record a wrong amount, get a new foreign amount past a cleared rate, or damage a recorded one. Two test gaps were noted: a change of the rate alone, now covered, and a few form branches, still open.

The reviewed branch was then merged with v0.17.4. Every application file is byte-identical to one of the two reviewed versions.

An adversarial money review during development found no way to record a wrong amount and four smaller defects, all corrected on this branch. It was separate from the independent review.
