# Security review

**Approved** at pre-squash commit `18472c8`, after changes required at pre-squash commits `02a8a0b` and `511a939`.

The first round found that a member of a trip could still use more memory than the server has, and could keep others waiting. The second found that voiding was not held to the size limit of a trip and that the limit counted characters instead of bytes. All are fixed, each with a test.

Sign-in and membership are checked before a large body is read, on every route. The backup events carry codes, counts and times only. No dependency changed, and the production dependencies have no known vulnerability.

Not covered: the second and third rounds read the fixes and ran the existing tests, but did not try new ways around them. The image decoders and the production proxy were not examined.
