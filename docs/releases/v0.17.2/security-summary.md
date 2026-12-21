# Security review pending

Independent review bound to candidate `b65b07e29bc9eb9632e1af4d85bbcfdd06d9664a`, running in an
isolated clone with no network, no cluster access and no push. Record model, findings, fixes,
regression results and blockers here.

Directed specifically at: whether rebuilding the trip object preserves every access decision the REST
layer made, since `get_trip` previously returned `view.trip` untouched; whether `summary.counts`
discloses the size of a family-scoped section such as gear to someone outside that family, given gear
carries `visibility: everyone|family` and counts do not; whether omitting the activity log by default
hides an action from someone entitled to see it; prototype pollution or key injection through
caller-controlled `sections`; whether the `id` alias or the new error path bypasses the access check or
reveals whether a trip id exists; and whether any new path exposes a token, an email or a session value.
