// Run directly under Node 24 in CI. No candidate code or dependencies are needed.
import { createHash, createPublicKey, verify } from 'node:crypto'

function requireGate(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new GateError(reason)
}
class GateError extends Error {}

function fields(value: unknown, keys: string): asserts value is Record<string, unknown> {
  const expected = keys.split(' ')
  requireGate(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key)),
    'Missing or unexpected fields. Expected ' + keys)
}
function matches(value: unknown, format: RegExp): value is string {
  return typeof value === 'string' && format.test(value)
}
function decode(value: unknown) {
  requireGate(typeof value === 'string', 'Missing public key or signature')
  const bytes = Buffer.from(value, 'base64')
  requireGate(bytes.toString('base64') === value, 'Invalid base64')
  return bytes
}

const id = /^[a-z0-9][a-z0-9-]{0,62}$/
const digest = /^sha256:[a-f0-9]{64}$/
function validate() {
  const { RELEASE_REVOKED_DIGESTS, GITHUB_REF_TYPE, GITHUB_REF, GITHUB_REPOSITORY_ID } = process.env
  const { RELEASE_EVIDENCE, RELEASE_TRUST, GITHUB_SHA, IMAGE_DIGEST, GITHUB_REF_NAME } = process.env
  requireGate(RELEASE_EVIDENCE && RELEASE_TRUST, 'Missing release envelope or trusted signer configuration')
  const envelope: unknown = JSON.parse(RELEASE_EVIDENCE)
  const trust: unknown = JSON.parse(RELEASE_TRUST)
  fields(envelope, 'payload signatures')
  const { payload, signatures } = envelope
  fields(signatures, 'code security release')
  fields(trust, 'code security release')
  requireGate(typeof payload === 'string', 'Missing signed JSON')

  const ids = new Set<string>()
  const keys = new Set<string>()
  for (const role of ['code', 'security', 'release']) {
    const signer = trust[role]
    fields(signer, 'id key')
    requireGate(matches(signer.id, id), 'Invalid signer ID')
    ids.add(signer.id)
    const key = createPublicKey({ key: decode(signer.key), format: 'der', type: 'spki' })
    requireGate(key.asymmetricKeyType === 'ed25519' &&
      verify(null, Buffer.from(payload), key, decode(signatures[role])), 'Invalid signature for ' + role)
    keys.add(key.export({ format: 'jwk' }).x!)
  }
  requireGate(keys.size === 3 && ids.size === 3, 'Three independent signers required')

  const record: unknown = JSON.parse(payload)
  fields(record, 'schema repositoryId issuedAt expiresAt commit digest tag authors blockers codeReview securityReview acceptance migration backupRestore rollback spend evidenceDigest')
  requireGate(JSON.stringify(record) === payload && record.schema === 'splitfairy-release-v2', 'Invalid release encoding or schema')
  requireGate(matches(record.commit, /^[a-f0-9]{40}$/) && record.commit === GITHUB_SHA &&
    matches(record.digest, digest) && record.digest === IMAGE_DIGEST &&
    matches(record.tag, /^v\d+\.\d+\.\d+$/) && record.tag === GITHUB_REF_NAME, 'Candidate mismatch')
  requireGate(GITHUB_REF_TYPE === 'tag' && GITHUB_REF === 'refs/tags/' + record.tag, 'Expected the signed tag ref')
  requireGate(matches(record.repositoryId, /^[1-9][0-9]*$/) && record.repositoryId === GITHUB_REPOSITORY_ID,
    'Repository mismatch')
  const { issuedAt, expiresAt } = record
  const now = Math.floor(Date.now() / 1000)
  requireGate(typeof issuedAt === 'number' && Number.isSafeInteger(issuedAt) &&
    typeof expiresAt === 'number' && Number.isSafeInteger(expiresAt) &&
    issuedAt <= now && now < expiresAt && expiresAt - issuedAt <= 86_400, 'Invalid or expired approval window')
  requireGate(RELEASE_REVOKED_DIGESTS, 'Missing release revocation list')
  const revoked: unknown = JSON.parse(RELEASE_REVOKED_DIGESTS)
  requireGate(Array.isArray(revoked) && revoked.every(value => matches(value, digest)), 'Invalid release revocation list')
  requireGate(!revoked.includes(record.digest), 'Image approval revoked')
  requireGate(Array.isArray(record.authors) && record.authors.length > 0 &&
    record.authors.every(author => matches(author, id) && !ids.has(author)), 'Authors must be independent of signers')
  requireGate(Array.isArray(record.blockers) && record.blockers.length === 0, 'Unresolved blockers')
  requireGate(record.codeReview === 'approved' && record.securityReview === 'approved' &&
    record.acceptance === 'passed' && matches(record.evidenceDigest, digest), 'Missing review or acceptance evidence')
  const manifestBytes = process.env.RELEASE_MANIFEST
  requireGate(manifestBytes && record.evidenceDigest === 'sha256:' + createHash('sha256').update(manifestBytes).digest('hex'),
    'Missing or changed evidence manifest')
  const manifest: unknown = JSON.parse(manifestBytes)
  fields(manifest, 'verifier commit digest authors bundleDigest')
  requireGate(matches(manifest.verifier, /^[a-f0-9]{40}$/) && manifest.verifier === process.env.VERIFIER_SHA,
    'Protected verifier has changed')
  requireGate(record.digest === process.env.TESTED_DIGEST, 'Image differs from successful smoke test')
  requireGate(manifest.commit === record.commit && manifest.digest === record.digest &&
    JSON.stringify(manifest.authors) === JSON.stringify(record.authors) && matches(manifest.bundleDigest, digest),
    'Evidence manifest does not match candidate or authors')
  requireGate((record.migration === 'tested' || record.migration === 'not-applicable') &&
    record.backupRestore === 'passed' && record.rollback === 'passed', 'Incomplete recovery evidence')
  const { spend } = record
  fields(spend, 'minutes tokens approved')
  requireGate(spend.approved === true && [spend.minutes, spend.tokens].every(value =>
    (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) ||
    (typeof value === 'string' && /^unavailable: \S.+/.test(value))), 'Incomplete or unapproved spend')
}

try {
  validate()
  console.log('Release signatures and evidence verified')
} catch (error) {
  console.error(error instanceof GateError ? error.message : 'Malformed release evidence or trusted public key')
  process.exitCode = 1
}
