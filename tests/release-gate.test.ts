import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const roles = ['code', 'security', 'release'] as const
const pairs = roles.map(() => generateKeyPairSync('ed25519'))
const trust = Object.fromEntries(roles.map((role, i) => [role, {
  id: role + '-reviewer',
  key: pairs[i].publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
}]))
const commit = 'a'.repeat(40)
const digest = 'sha256:' + 'b'.repeat(64)
const tag = 'v1.2.3'
const now = Math.floor(Date.now() / 1000)
const repositoryId = '123456789'
const manifest = JSON.stringify({commit,digest,authors:['builder'],bundleDigest:'sha256:'+'c'.repeat(64)})
const evidence = {
  schema: 'splitfairy-release-v2', commit, digest, tag,
  repositoryId, issuedAt: now - 60, expiresAt: now + 3600,
  authors: ['builder'], blockers: [],
  codeReview: 'approved', securityReview: 'approved', acceptance: 'passed',
  migration: 'tested', backupRestore: 'passed', rollback: 'passed',
  spend: { minutes: 25, tokens: 6500, approved: true },
  evidenceDigest: 'sha256:' + createHash('sha256').update(manifest).digest('hex'),
}
function signed(changes = {}) {
  const payload = JSON.stringify({ ...evidence, ...changes })
  const signatures = Object.fromEntries(roles.map((role, i) =>
    [role, sign(null, Buffer.from(payload), pairs[i].privateKey).toString('base64')]))
  return { payload, signatures }
}
function gate(envelope = signed(), keys = trust, env = {}) {
  return spawnSync(process.execPath, ['scripts/engineering/release-gate.ts'], {
    env: {
      GITHUB_REF_TYPE: 'tag', GITHUB_REF: 'refs/tags/' + tag, GITHUB_REPOSITORY_ID: repositoryId,
      RELEASE_MANIFEST: manifest, RELEASE_REVOKED_DIGESTS: '[]',
      GITHUB_SHA: commit, GITHUB_REF_NAME: tag, IMAGE_DIGEST: digest,
      RELEASE_TRUST: JSON.stringify(keys), RELEASE_EVIDENCE: JSON.stringify(envelope), ...env,
    }, encoding: 'utf8',
  })
}

describe('release promotion', () => {
  it('accepts a fully signed candidate with distinct independent reviewers', () => {
    const result = gate()
    expect(result.status, result.stderr).toBe(0)
    expect(gate(signed({ migration: 'not-applicable' })).status).toBe(0)
  })

  it.each([
    { commit: 'd'.repeat(40) }, { digest: 'sha256:' + 'e'.repeat(64) }, { tag: 'v1.2.4' },
    { schema: 'splitfairy-release-v1' }, { repositoryId: undefined }, { repositoryId: 123456789 },
    { issuedAt: now + 600 }, { expiresAt: now }, { expiresAt: now + 86400 },
    { issuedAt: now - 0.5 }, { expiresAt: String(now + 600) }, { issuedAt: undefined }, { expiresAt: undefined },
    { authors: ['code-reviewer'] }, { authors: [] }, { blockers: ['open'] },
    { codeReview: 'pending' }, { securityReview: 'rejected' }, { acceptance: 'failed' },
    { migration: undefined }, { backupRestore: 'pending' }, { rollback: 'untested' },
    { spend: {} }, { spend: { ...evidence.spend, approved: false } },
    { spend: { ...evidence.spend, tokens: -1 } }, { evidenceDigest: 'placeholder' }, { authors: ['other-builder'] },
    { unexpected: true },
  ])('rejects signed incomplete or mismatched evidence %j', changes => {
    expect(gate(signed(changes)).status).toBe(1)
  })

  it.each([
    { GITHUB_REF_TYPE: 'branch', GITHUB_REF: 'refs/heads/' + tag },
    { GITHUB_REF_TYPE: 'branch' },
    { GITHUB_REF: 'refs/heads/' + tag },
    { GITHUB_REF: 'refs/tags/v1.2.4' },
    { GITHUB_REPOSITORY_ID: '999' },
    { RELEASE_MANIFEST: '' },
    { RELEASE_MANIFEST: manifest + ' ' },
    { RELEASE_REVOKED_DIGESTS: JSON.stringify([digest]) },
    { RELEASE_REVOKED_DIGESTS: '["malformed"]' },
    { RELEASE_REVOKED_DIGESTS: '{}' },
  ])('rejects wrong release context or revocation policy %j', env => {
    expect(gate(undefined, undefined, env).status).toBe(1)
  })

  it('rejects tampering and missing evidence, trust or signatures', () => {
    const edited = signed({ acceptance: 'failed' })
    edited.payload = JSON.stringify(evidence)
    expect(gate(edited).status).toBe(1)
    for (const role of roles) {
      const bad = signed()
      delete bad.signatures[role]
      expect(gate(bad).status).toBe(1)
    }
    for (const key of ['RELEASE_TRUST', 'RELEASE_EVIDENCE', 'IMAGE_DIGEST', 'GITHUB_SHA', 'GITHUB_REF_NAME', 'GITHUB_REF', 'GITHUB_REF_TYPE', 'GITHUB_REPOSITORY_ID', 'RELEASE_REVOKED_DIGESTS']) {
      expect(gate(undefined, undefined, { [key]: '' }).status).toBe(1)
    }
  })

  it('rejects duplicate signers even with valid signatures', () => {
    const duplicate = signed()
    duplicate.signatures.security = duplicate.signatures.code
    expect(gate(duplicate, { ...trust, security: { ...trust.security, key: trust.code.key } }).status).toBe(1)
    expect(gate(undefined, { ...trust, security: { ...trust.security, id: trust.code.id } }).status).toBe(1)
  })

  it('gates promotion on main CI and signed evidence and promotes by digest', () => {
    const workflow = readFileSync('.github/workflows/ci.yml', 'utf8')
    expect(workflow).toContain('RELEASE_REVOKED_DIGESTS: ${{ secrets.RELEASE_REVOKED_DIGESTS }}')
    expect(workflow).toContain('branch=main&event=push&head_sha=${GITHUB_SHA}')
    expect(workflow).toMatch(/node scripts\/engineering\/release-gate\.ts[\s\S]+imagetools create .*"\$\{IMAGE\}@\$\{IMAGE_DIGEST\}"/)
  })
})
