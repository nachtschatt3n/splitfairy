# Security evidence

The 2026-12-13 production dependency audit (npm audit --omit=dev) on baf4b8f reported 13 advisories, including one critical and three high. Track remediation independently from code review. No signed clearance, container scan or production verification is asserted.

Grok security review timed out twice. Antigravity quota was unavailable. A separate Claude session reviewed selected device and release files. It reported four medium and five low issues. This fallback does not satisfy the different-provider requirement.

- M1, M2 and L1 led to 9d181be. Expiry locks the device, clears snapshots and keeps unfinished work. Storage change listeners and transactional checks guard device settings. Validate concurrent tabs on a physical device.
- M3 led to e708c83. Conflict review includes changed fields and per-person amounts. Verify same-family redistribution in a usability rehearsal.
- M4 and L4 led to 8a68ece. Version 2 approvals expire within 24 hours, bind the repository and full tag and require revocation configuration.
- L2 concerns metadata on camera fallback. The server validates and re-encodes receipt images. Check local original retention separately. L3 now parks refused photos before later edits. For L5, 5a063d7 checks a protected manifest against the signed digest and author list. Three regression cases failed before the change and passed afterwards. Independent verification of authorship and the private bundle remains an operator responsibility.

See [integration](../integration.md) for updated dependency counts. None of these fixes has an independent final disposition.
