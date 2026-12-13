# Release evidence gate

The tag workflow checks the [main push workflow](https://docs.github.com/en/rest/actions/workflow-runs) for the exact commit, resolves the [registry manifest digest](https://docs.docker.com/reference/cli/docker/buildx/imagetools/inspect/) and runs the verifier from protected main under Node 24. It then [promotes by digest](https://docs.docker.com/reference/cli/docker/buildx/imagetools/create/) and verifies the resulting version. A failed gate stops promotion. A registry verification failure after publication requires immediate operator investigation and the [deployment rollback procedure](../deployment.md).

## Establish trust outside Git

Administrators must restrict registry writes to the approved workflow and protect main, workflow changes, package write access and creation or replacement of version tags. Restrict the GitHub `release` environment to protected release tags and verify the workflow on the tagged commit during internal review. Keep approval identities and keys under internal control. Older workflows or other credentials with package write access can bypass this job. Check these controls before enabling releases. Serialize all writes to each version tag. The registry check and write are separate requests, so other writers could race them. A same-digest retry skips publication. A conflicting tag or unexpected inspection failure stops the job.

Run `node scripts/engineering/test-promotion.ts` with Buildx and jq for a disposable loopback registry check. It exercises a synthetic OCI index, a retry and a conflicting tag. Separately verify protected settings, hosted artifact retrieval, registry permissions and deployment read-back with the operator.

Assign three distinct reviewers independent of all authors. Use stable lowercase pseudonymous IDs. Verify identities and public key fingerprints separately. Each reviewer keeps a separate Ed25519 private key offline. For example, each can generate a key and export its public key in a private directory outside the repository.

```sh
umask 077
openssl genpkey -algorithm ED25519 -aes-256-cbc -out reviewer.pem
openssl pkey -in reviewer.pem -pubout -outform DER | openssl base64 -A
```

Set the protected environment secret `RELEASE_TRUST` to a JSON object with exactly three properties, `code`, `security` and `release`. Each value has the form `{"id":"reviewer-a","key":"<base64 SPKI DER>"}`. Keep trust administration separate from evidence preparation. Rotate compromised keys and invalidate pending evidence. Never give CI private keys.

Configure the protected `release` environment secret `RELEASE_REVOKED_DIGESTS` as a JSON array of revoked image digests. Initialize it to `[]` only after confirming there are no outstanding revocations. To withdraw approval, cancel pending or running promotions, add the full lowercase `sha256:…` image digest, retain previous entries and clear the pending envelope. This blocks future gate runs for the digest under any tag. For a published image use the [rollback procedure](../operations/rollback.md). Missing or malformed lists block release.

## Prepare and sign a candidate

1. Wait for main CI success. Get the full commit SHA and the top-level digest of `ghcr.io/nachtschatt3n/splitfairy:sha-<commit>` from the main build. Compare with the immutable `tested-<attempt>` artifact uploaded after the smoke test for the successful main push run. The job checks the archive SHA-256 and binds the commit, run, attempt and exercised digest. Missing or expired evidence requires a complete CI rerun. Confirm the registry agrees. Record the full protected main SHA as `verifier`. A later main revision requires a new signed manifest. Choose the authorized version. Independently confirm the GitHub repository's numeric ID, for example using `gh api repos/OWNER/REPOSITORY --jq .id`. Sign it as a decimal string. The gate checks the [GitHub Actions repository ID and full tag ref](https://docs.github.com/en/actions/reference/workflows-and-actions/variables).
2. Keep the private evidence bundle outside Git. Include authors, independent reviews and finding dispositions, acceptance results, migration applicability and tests, backup and restore checks, rollback rehearsal, estimated and actual spend with variances, and release approval. Hash the fixed bundle bytes with SHA-256. A separate operator checks the authors against the commit history and identity records. Prepare a compact JSON manifest containing exactly `verifier`, `commit`, `digest`, `authors` (in signed order) and `bundleDigest` (the private bundle SHA-256 prefixed by `sha256:`). Save its UTF-8 bytes without a trailing newline as manifest.json and set the protected environment secret `RELEASE_MANIFEST` to those bytes. Put the SHA-256 of manifest.json, prefixed by `sha256:`, into `evidenceDigest`. CI rehashes the manifest and compares its authors, image digest and commit. Reviewers independently check the bundle, its hash, the candidate and the complete author list. The verifier checks signed assertions, identity separation and binding. It cannot establish the truth of private records or detect omitted authors.
3. Prepare `draft.json` outside Git. Replace placeholders with real values only after the work passes. An empty blockers array records zero unresolved blockers. Use `not-applicable` for migration only with a documented reason. Minutes and tokens are nonnegative integers. If unavailable, record `"unavailable: <specific reason>"` in the affected field and obtain explicit spend approval.

```json
{
  "schema": "splitfairy-release-v2",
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

Replace the illustrative timestamps with integer Unix seconds in UTC. Set `issuedAt` when preparing the final approval and `expiresAt` at most 24 hours later. All signatures must cover this window. The gate accepts an approval from its issue time until strictly before expiry. Expired and v1 envelopes require fresh review and signatures.

Each reviewer checks the exact same compact UTF-8 bytes with no trailing newline. Each signs locally using their own key and returns only the signature for their role, for example `code.sig`.

```sh
node -e 'process.stdout.write(JSON.stringify(require("./draft.json")))' > payload
openssl pkeyutl -sign -rawin -inkey reviewer.pem -in payload -out code.sig
```

Combine the signatures in the private directory. Use a separately verified copy of the public trust configuration for local validation.

```sh
node --input-type=module <<'JS' > envelope.json
import { readFileSync } from 'node:fs'
const payload = readFileSync('payload', 'utf8')
const signatures = Object.fromEntries(['code', 'security', 'release'].map(role =>
  [role, readFileSync(role + '.sig').toString('base64')]))
console.log(JSON.stringify({ payload, signatures }))
JS
export RELEASE_EVIDENCE="$(cat envelope.json)" RELEASE_TRUST="$(cat trust.json)"
export RELEASE_MANIFEST="$(cat manifest.json)"
export RELEASE_REVOKED_DIGESTS="$(cat revocations.json)"
```

Use the current protected revocation list for `revocations.json`. Set `VERIFIER_SHA` to the trusted checkout SHA and `TESTED_DIGEST` to the verified smoke artifact digest. Set `GITHUB_SHA`, `GITHUB_REF_NAME`, `GITHUB_REPOSITORY_ID` and `IMAGE_DIGEST` independently to the expected commit, version tag, numeric repository ID and digest. Set `GITHUB_REF_TYPE=tag` and `GITHUB_REF=refs/tags/<version>` with the full tag name including the initial `v`. Run `npm run release:gate` from the trusted checkout. This local command checks the envelope only. Set the protected environment secret `RELEASE_EVIDENCE` to the envelope for this release. Clear it after use. A status file edit grants no approval. If any signed value changes, repeat the review and collect all three signatures again. Tagging still requires explicit authorization.

## Hosted configuration to check before release

Use GitHub's rules API for both branches and inspect the active tag rulesets. Require a pull request, resolved conversations, and current GitHub Actions checks named `verify` and `image` on main. Protect both main and test against deletion and force pushes. Normal pushes to test continue through the test workflow. Only administrators may create version tags. Block updates and deletions even by administrators.

Inspect `release` in GitHub Environments. Only tags matching `v*` should be eligible. Disable administrator bypass. Leave the GitHub reviewer list empty. Collect the three independent internal signatures described above and verify them in the release job. The branch pull request requires automated checks and zero GitHub approvals. Before creating a version tag, verify the target commit already includes the signed release workflow. Never test this by publishing a real version.

The image job resolves the running container's image ID after its smoke test, verifies the scanner archive checksum and fails on any high or critical Trivy finding. A failed scan blocks test publication and main digest evidence. Investigate medium, low and unknown findings separately.
