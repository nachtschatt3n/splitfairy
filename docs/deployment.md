# Deployment and release

The public application repository publishes `ghcr.io/nachtschatt3n/splitfairy`. `cberg-home-nextgen` owns all Kubernetes manifests and secrets. No application workflow holds Kubernetes credentials.

1. Pull request CI runs two jobs in parallel. **verify** checks documentation and agent instructions, then runs typecheck, unit/API tests, the production build, and the browser tests. **image** builds the container and smoke-tests it: readiness, the PWA shell, a backup run, and a clean exit on SIGTERM.
2. Every push to `main` runs the same two jobs. The image is published as a candidate tagged `sha-<commit>`. Main runs are never cancelled, so every main commit stays releasable. Nothing deploys from `main`.
3. Wait for successful main CI. Follow the [release gate procedure](engineering/release-gate.md) to verify the protected release evidence. Only with explicit release authorization, tag the exact main commit with `v<major>.<minor>.<patch>`. The tag workflow verifies the main push, commit, version, candidate digest and approvals. It promotes the approved digest without rebuilding.
4. In `cberg-home-nextgen` (`kubernetes/apps/my-software-production/splitfairy/app/image-automation.yaml`), an ImagePolicy selects the newest tag matching `^v\d+\.\d+\.\d+$`. Flux ImageUpdateAutomation rewrites the HelmRelease tag marker and commits to `main`, then Flux deploys. `sha-*` and pre-release tags are ignored.
5. Confirm HTTPRoute, readiness, receipt extraction, SMTP delivery, Longhorn binding, alerts and log ingestion after the first release. Verify the real Gemma endpoint from the private network.

Rollback means reverting the GitOps image digest to a prior version with a compatible database schema. Never restore an older image after a destructive migration without restoring its matching backup. Keep schema changes additive within a release series.

## Test branch and promotion

Push the reviewed application commit to the long-lived `test` branch. Use ordinary fast-forward updates or merge a pull request into that branch. Keep Kubernetes credentials and all environment configuration in the infrastructure repository.

1. A test push publishes a temporary `candidate-test-<run>-<attempt>` image. The image job pulls its digest and exercises startup, backup and shutdown. Flux ignores this temporary tag.
2. After both verification and the image job succeed, the publish-test job checks the branch tip, tags the same digest as `test-<run-id>-<full-commit>` and verifies it in GHCR. A manual run checks the build only. A failed branch run leaves the previous deployed version in place.
3. The development Flux policy selects the largest matching run ID. It updates the separate splitfairy-test HelmRelease in my-software-development. Check the GitOps commit, workload readiness, image digest and HTTPS route before testing. Use synthetic identities, a dedicated volume, and the isolated mail inbox. Never copy production data or secrets. Hosted CI has no access to the private cluster.
4. Sign in, exercise a USD trip, verify invitation and revocation between two test accounts, and check offline recovery. Record the tested SHA, image digest and result. If the test deployment regresses, revert the change on test and let CI publish a new run. Check schema compatibility before reusing data.
5. After acceptance, review a pull request from test into main. Check the source diff and repeat acceptance if the merge changes the application. Main builds its own SHA candidate. Verify that exact main digest against the release requirements above. A passing test run alone cannot publish a production release.

Keep the production Flux policy restricted to stable version tags. Never point it at test, publish a version tag for a rehearsal or retag a test image as a release.

## Runtime image

The Linux image runs Node directly as UID and GID 1000 on distroless Debian 13.
Keep the data volume writable by that identity. Use HTTP probes and direct
commands such as `docker exec splitfairy node dist/server/scripts/backup.js`.
There is no shell, npm or tar in the runtime. Use mounted storage for backup
transfers. The image's small `flock` executable only supports the descriptor
lock used by the backup script (`flock -n 3`).

Refresh both Dockerfile digests when updating Node or Debian. BuildKit runs
the runtime check against the assembled image, including SQLite, sharp and
backup lock contention. Scan the same image used by the smoke test before
promotion. For a local image, run `trivy image --scanners vuln --severity HIGH,CRITICAL --ignorefile .trivyignore.yaml --exit-code 1 splitfairy:local`.
Exceptions follow the [release gate](engineering/release-gate.md).
Do not set `LOCPATH` or mount locale data in a deployment: the present exception relies on their absence.
