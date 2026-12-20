# Improvement owners

Carried from the v0.17.0 retrospective and still open: instrument spend; gate the trip-settings
"Turn off" control for foreign entry; the pre-existing backup retention reporting defect; and the
uncommitted Playwright worker cap.

New from this release. The local macOS test environment now diverges from CI in two known places —
`flock` and `sha256sum` — and each divergence first presented as a mysterious failure. Someone owns
either documenting the required GNU tools or making those tests skip explicitly on macOS, so a real
failure is never lost among environmental ones.
