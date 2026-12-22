# v0.23.0 retrospective pending

Review the code and tests for lanes N, Q and R.

Record what shipped — the commit and image digest — in [metrics](metrics.json).

The question worth answering: the receipt inbox looked like an exact fit for this feature and was not
one, and the reason was invisible from the type definitions — the inbox is filtered by status and never
by author, and `dismissed` is a tombstone nothing reads. Ask what else in this codebase looks reusable
from its types and is not from its queries. Verify actions from the previous release and assign
follow-ups in [improvements](improvements.md).
