# Security review

**Approved** at pre-squash commit `c111f03`, by the same independent reviewer. No concerns were found.

- Only the ID of a window and the path of the open page go into the history, as before.
- No data, access rule, request or server code changes.
- The changed test for receipt drafts is stricter than before: it checks that no draft of the lost trip is left on the device.

The accepted finding in the base image stays, see the [release gate](../../engineering/release-gate.md).
