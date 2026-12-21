# Code review pending

Independent review bound to candidate `b65b07e29bc9eb9632e1af4d85bbcfdd06d9664a`, running in an
isolated clone with no network, no cluster access and no push. Record model, findings, fixes,
regression results and blockers here.

Directed specifically at: whether `tripView` drops any field a caller needs — a silently missing field
is the exact class of defect this release fixes, so introducing one would be the worst outcome;
whether omitting `trip.activity` by default breaks an existing caller; whether `summary` can disagree
with the expenses returned; whether caller-controlled `sections` can crash the tool or reach a field
outside the list; whether each of the six new tests can actually fail; and whether compact
serialisation is safe for every other MCP tool, since `text()` is shared.
