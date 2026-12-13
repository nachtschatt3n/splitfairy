# 008. Independent release reviews

**Status** Accepted engineering requirement.

Require independent code and security reviews for each release. Record reviewer scope, findings, resolution and the reviewed commit in release evidence. Keep raw reviews in private storage and commit only sanitized evidence.

The owner removed mandatory key signatures for release promotion. Record the internal decision in the protected [release environment](../../engineering/release-gate.md). The release gate checks evidence, timing, recovery and image provenance. Independent code and security reviews remain part of the release process.
