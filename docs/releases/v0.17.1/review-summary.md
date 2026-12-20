# Code review

Pending independent review of the candidate. Record candidate, reviewer model, sanitized finding
IDs, owner, verification and status here.

The reviewer should treat the v0.17.0 round-three approval as covering v0.17.0 only. This change
touches `convertParts`, which was the subject of a blocking money-moving finding in that release:
its distribution now delegates to a shared primitive that also accepts mixed signs. The claim to
test is that its behaviour is unchanged.
