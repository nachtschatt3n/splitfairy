# Release evidence gate

The tag workflow checks the [main push workflow](https://docs.github.com/en/rest/actions/workflow-runs) for the exact commit, resolves the [registry manifest digest](https://docs.docker.com/reference/cli/docker/buildx/imagetools/inspect/) and runs the verifier from protected main under Node 24. It then [promotes by digest](https://docs.docker.com/reference/cli/docker/buildx/imagetools/create/) and verifies the resulting version. A failed gate stops promotion. A registry verification failure after publication requires immediate operator investigation and the [deployment rollback procedure](../deployment.md).

## Establish trust outside Git

Administrators must restrict registry writes to the approved workflow and protect main, workflow changes, package write access and creation or replacement of version tags. Restrict the GitHub `release` environment to protected release tags and verify the workflow on the tagged commit during internal review. Older workflows or other credentials with package write access can bypass this job. Check these controls before enabling releases. Serialize all writes to each version tag. The registry check and write are separate requests, so other writers could race them. A same-digest retry skips publication. A conflicting tag or unexpected inspection failure stops the job.

Run `node scripts/engineering/test-promotion.ts` with Buildx and jq for a disposable loopback registry check. It exercises a synthetic OCI index, a retry and a conflicting tag. Separately verify protected settings, hosted artifact retrieval, registry permissions and deployment read-back with the operator.

Release approval is internal. No signing keys, signed envelopes or GitHub reviewer accounts are needed. The protected environment stores the release record and manifest. Anyone who can replace both can assert approval, so limit administration to trusted operators. Verify independent reviews against private records. The verifier checks the supplied fields and hashes but cannot authenticate reviewers.

Configure the protected `release` environment secret `RELEASE_REVOKED_DIGESTS` as a JSON array of revoked image digests. Initialize it to `[]` only after confirming there are no outstanding revocations. To withdraw approval, cancel pending or running promotions, add the full lowercase `sha256:…` image digest, retain previous entries and clear the pending record. This blocks future gate runs for the digest under any tag. For a published image use the [rollback procedure](../operations/rollback.md). Missing or malformed lists block release.

## Prepare a candidate

1. Wait for main CI success. Get the full commit SHA and the top-level digest of `ghcr.io/nachtschatt3n/splitfairy:sha-<commit>` from the main build. Compare with the immutable `tested-<attempt>` artifact uploaded after the smoke test for the successful main push run. The job checks the archive SHA-256 and binds the commit, run, attempt and exercised digest. Missing or expired evidence requires a complete CI rerun. Confirm the registry agrees. Record the full protected main SHA as `verifier`. A later main revision requires a new manifest. Choose the authorized version. Independently confirm the GitHub repository's numeric ID, for example using `gh api repos/OWNER/REPOSITORY --jq .id`. Record it as a decimal string. The gate checks the [GitHub Actions repository ID and full tag ref](https://docs.github.com/en/actions/reference/workflows-and-actions/variables).
2. Keep the private evidence bundle outside Git. Include authors, independent reviews and finding dispositions, acceptance results, migration applicability and tests, backup and restore checks, rollback rehearsal, estimated and actual spend with variances, and release approval. Hash the fixed bundle bytes with SHA-256. A separate operator checks the authors against the commit history and identity records. Prepare a compact JSON manifest containing exactly `verifier`, `commit`, `digest`, `authors` (in the same order as the record) and `bundleDigest` (the private bundle SHA-256 prefixed by `sha256:`). Save its UTF-8 bytes without a trailing newline as manifest.json and set the protected environment secret `RELEASE_MANIFEST` to those bytes. Put the SHA-256 of manifest.json, prefixed by `sha256:`, into `evidenceDigest`. CI rehashes the manifest and compares its authors, image digest and commit. Reviewers independently check the bundle, its hash, the candidate and the complete author list. Check the full author list independently.
3. Prepare `evidence.json` outside Git. Replace placeholders with real values only after the work passes. An empty blockers array records zero unresolved blockers. Use `not-applicable` for migration only with a documented reason. Minutes and tokens are nonnegative integers. If unavailable, record `"unavailable: <specific reason>"` in the affected field and obtain explicit spend approval.

```json
{
  "schema": "splitfairy-release-v3",
  "repositoryId": "123456789",
  "issuedAt": 1800000000,
  "expiresAt": 1800003600,
  "commit": "<40 lowercase hex digits>",
  "digest": "sha256:<64 lowercase hex digits>",
  "tag": "v1.2.3",
  "authors": ["builder"],
  "blockers": [],
  "codeReview": "approved",
  "securityReview": "approved",
  "acceptance": "passed",
  "migration": "tested",
  "backupRestore": "passed",
  "rollback": "passed",
  "spend": {"minutes": 25, "tokens": 6500, "approved": true},
  "evidenceDigest": "sha256:<64 lowercase hex digits>"
}
```

Replace the illustrative timestamps with integer Unix seconds in UTC. Set `issuedAt` when preparing the final approval and `expiresAt` at most 24 hours later. Set `RELEASE_EVIDENCE` directly to the v3 JSON object. Older records must be prepared again. Use a private working directory and keep secret values out of logs.

```sh
export RELEASE_EVIDENCE="$(cat evidence.json)"
export RELEASE_MANIFEST="$(cat manifest.json)"
export RELEASE_REVOKED_DIGESTS="$(cat revocations.json)"
```

Use the current protected revocation list for `revocations.json`. Set `VERIFIER_SHA` to the trusted checkout SHA and `TESTED_DIGEST` to the verified smoke artifact digest. Set `GITHUB_SHA`, `GITHUB_REF_NAME`, `GITHUB_REPOSITORY_ID` and `IMAGE_DIGEST` independently to the expected commit, version tag, numeric repository ID and digest. Set `GITHUB_REF_TYPE=tag` and `GITHUB_REF=refs/tags/<version>` with the full tag name including the initial `v`. Run `npm run release:gate` from the trusted checkout. This local command checks the record only. Set the protected environment secret `RELEASE_EVIDENCE` to the JSON record for this release. Clear it after use. A status file edit grants no approval. Refresh the record after reviewing changes to any candidate value. Tagging still requires explicit authorization.

## Hosted configuration to check before release

Use GitHub's rules API for both branches and inspect the active tag rulesets. Require a pull request, resolved conversations, and current GitHub Actions checks named `verify` and `image` on main. Protect both main and test against deletion and force pushes. Normal pushes to test continue through the test workflow. Only administrators may create version tags. Block updates and deletions even by administrators.

Inspect `release` in GitHub Environments. Only tags matching `v*` should be eligible. Disable administrator bypass. Leave the GitHub reviewer list empty. The branch pull request requires automated checks and zero GitHub approvals. Before creating a version tag, verify the target commit already includes the evidence gate. Never test this by publishing a real version.

The image job resolves the running container's image ID after its smoke test, verifies the scanner archive checksum and fails on any high or critical Trivy finding that is not in `.trivyignore.yaml`. A failed scan blocks test publication and main digest evidence. Investigate medium, low and unknown findings separately.

An exception in `.trivyignore.yaml` needs the operator's explicit yes and an independent review. Use one only when no fixed version exists and the fault cannot be reached in the image. It names one finding, the exact package version and an expiry date, after which the scan fails again. Where possible the image build checks the reason. The scan log lists what was accepted. Remove the entry as soon as a base image with a fix exists.
