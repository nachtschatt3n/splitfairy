# Security review

**Approved** at pre-squash commit `c4e9896`. The independent check of the later fixes, up to pre-squash commit `a5ce571`, found that they change nothing this review relied on: no server, domain or dependency file changed. It was not a second full security review.

The stored language is written and returned only for the signed-in account, and it is removed on sign-out. Sign-in, roles and limits are the same as in v0.20.0 on every route. Names and titles are escaped in the emails of both languages. Error codes tell a caller without access nothing that the English text does not. No dependency changed, and the production dependencies have no known vulnerability.

Two low findings, both fixed: a common first name was left in test fixtures and is now a neutral one, and the documents of v0.20.0 were one commit behind.

Not covered: no new attacks were tried beyond the existing tests. Real email programs, a real mail server and a production proxy were not used. Pictures were not searched for personal data.
