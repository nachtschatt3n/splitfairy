# Defensive review

Use a separate session from implementation and quality review. Verify trip permissions on all channels, invite lifecycle, cache ownership, historical integrity, exports, logs, attachments, database recovery, secret handling and deployment roles. Include npm audit, secret and image scan evidence. Keep detailed reports private. Critical and high findings block release, medium needs a fix or explicit recorded acceptance. Confirm each correction and rerun affected checks on the final candidate.
