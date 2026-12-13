# Defensive review

Use a separate session from implementation and quality review. Verify trip permissions on all channels, invite lifecycle, cache ownership, historical integrity, exports, logs, attachments, database recovery, secret handling and deployment roles. Include npm audit, secret and image scan evidence. Keep detailed reports private. Critical and high findings block release, medium needs a fix or explicit recorded acceptance. Confirm each correction and rerun affected checks on the final candidate.

Label each dependency audit with the UTC date, exact Git revision and dependency scope (production only or full lockfile). Mark missing details unknown and rerun before release. CI keeps Playwright results in the job log and excludes raw browser reports, screenshots and traces from uploaded artifacts.
