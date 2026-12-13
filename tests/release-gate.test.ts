import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { readFileSync, mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs'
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
const verifier='d'.repeat(40)
const manifest = JSON.stringify({verifier,commit,digest,authors:['builder'],bundleDigest:'sha256:'+'c'.repeat(64)})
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
      VERIFIER_SHA: verifier, TESTED_DIGEST: digest, GITHUB_SHA: commit, GITHUB_REF_NAME: tag, IMAGE_DIGEST: digest,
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
    { VERIFIER_SHA: 'e'.repeat(40) }, { TESTED_DIGEST: 'sha256:'+'f'.repeat(64) },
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
    expect(workflow).toMatch(/sha256sum --check[\s\S]+TESTED_DIGEST[\s\S]+VERIFIER_SHA[\s\S]+node scripts\/engineering\/release-gate\.ts[\s\S]+bash scripts\/engineering\/promote\.sh/)
    expect(readFileSync('scripts/engineering/promote.sh','utf8')).toContain('imagetools create --prefer-index=false --tag "$version" "${IMAGE}@${IMAGE_DIGEST}"')
  })
})

it('allows an identical retry and refuses different or ambiguous existing versions',()=>{
  const root=mkdtempSync(join(tmpdir(),'sf-version-'))
  try {
    writeFileSync(join(root,'docker'),`#!/bin/bash
set -eu
case "$3" in
  inspect) echo "{\\"digest\\":\\"$EXISTING\\"}";;
  create) echo attempted >> "$HOME/created";;
  *) exit 1;;
esac`,{mode:0o700})
    const run=(existing:string)=>spawnSync('bash',['scripts/engineering/promote.sh'],{
      env:{PATH:root+':'+process.env.PATH,HOME:root,IMAGE:'example.invalid/image',IMAGE_DIGEST:digest,GITHUB_REF_NAME:tag,EXISTING:existing},
      encoding:'utf8',
    })
    expect(run(digest).status).toBe(0)
    expect(run('sha256:'+'1'.repeat(64)).status).not.toBe(0)
    expect(run('').status).not.toBe(0)
    expect(existsSync(join(root,'created'))).toBe(false)
  } finally {rmSync(root,{recursive:true,force:true})}
})

it('checks the actual archive digest, run attempt and candidate before exporting smoke evidence',()=>{
  const root=mkdtempSync(join(tmpdir(),'sf-artifact-'))
  try {
    const workflow=readFileSync('.github/workflows/ci.yml','utf8')
    const script=workflow.split('Require successful CI for this main push')[1].split('run: |')[1].split('      - uses:')[0]
    writeFileSync(join(root,'gh'),`#!/bin/bash
set -eu
case "$2" in
  */workflows/*) echo '{"workflow_runs":[{"head_sha":"${commit}","head_branch":"main","event":"push","conclusion":"success","id":9,"run_attempt":2}]}' ;;
  */runs/9/artifacts?name=tested-2) echo '{"total_count":1,"artifacts":[{"id":7,"name":"tested-2","expired":false,"digest":"'"$HASH"'"}]}' ;;
  */artifacts/7/zip) cat archive.zip ;;
  *) exit 1 ;;
esac`,{mode:0o700})
    const run=(changes={},hash?:string)=>{
      writeFileSync(join(root,'tested.json'),JSON.stringify({commit,digest,run:'9',attempt:'2',...changes}))
      expect(spawnSync('zip',['-q','archive.zip','tested.json'],{cwd:root}).status).toBe(0)
      const actual='sha256:'+createHash('sha256').update(readFileSync(join(root,'archive.zip'))).digest('hex')
      return spawnSync('bash',['-c',script],{
        cwd:root,encoding:'utf8',env:{PATH:root+':'+process.env.PATH,GITHUB_REPOSITORY:'test/repo',GITHUB_SHA:commit,
          GITHUB_ENV:'env',GITHUB_STEP_SUMMARY:'summary',HASH:hash??actual},
      })
    }
    const result=run()
    expect(result.status,result.stderr).toBe(0)
    expect(run({attempt:'1'}).status).not.toBe(0)
    expect(run({commit:'e'.repeat(40)}).status).not.toBe(0)
    expect(run({},digest).status).not.toBe(0)
    expect(readFileSync(join(root,'env'),'utf8')).toBe('TESTED_DIGEST='+digest+'\n')
  } finally { rmSync(root,{recursive:true,force:true}) }
})

it('publishes the tested digest only from a green current test push, separate from stable tags',()=>{
  const workflow=readFileSync('.github/workflows/ci.yml','utf8')
  expect(workflow).toContain('branches: [main, test]')
  const stage=workflow.split('\n  publish-test:\n')[1]?.split('\n  release:\n')[0]
  expect(stage).toContain('needs: [verify, image]')
  expect(stage).toContain("if: github.event_name == 'push' && github.ref == 'refs/heads/test'")
  expect(stage).toContain('IMAGE_DIGEST: ${{ needs.image.outputs.tested_digest }}')
  expect(workflow).toContain('tested_digest: ${{ steps.candidate.outputs.digest }}')
  const script=stage.split('run: |')[1]
  const root=mkdtempSync(join(tmpdir(),'sf-test-publish-'))
  try{
    writeFileSync(join(root,'gh'),'#!/bin/bash\necho "$HEAD_SHA"\n',{mode:0o700})
    writeFileSync(join(root,'docker'),`#!/bin/bash
case "$3" in
 create) echo "$@" >> published;;
 inspect) echo "{\\"digest\\":\\"$REMOTE_DIGEST\\"}";;
 *) exit 1;;
esac`,{mode:0o700})
    const sha='a'.repeat(40),digest='sha256:'+'1'.repeat(64)
    const run=(changes={})=>spawnSync('bash',['-c',script],{cwd:root,env:{
      PATH:root+':'+process.env.PATH,GITHUB_REPOSITORY:'owner/app',GITHUB_SHA:sha,GITHUB_RUN_ID:'12345',
      HEAD_SHA:sha,IMAGE:'ghcr.io/owner/app',IMAGE_DIGEST:digest,REMOTE_DIGEST:digest,GITHUB_STEP_SUMMARY:'summary',...changes,
    }}).status
    expect(run({HEAD_SHA:'b'.repeat(40)})).not.toBe(0)
    expect(run({IMAGE_DIGEST:''})).not.toBe(0)
    expect(existsSync(join(root,'published'))).toBe(false)
    expect(run()).toBe(0)
    expect(readFileSync(join(root,'published'),'utf8').trim()).toBe(
      `buildx imagetools create --prefer-index=false --tag ghcr.io/owner/app:test-12345-${sha} ghcr.io/owner/app@${digest}`)
    expect(run({REMOTE_DIGEST:'sha256:'+'2'.repeat(64)})).not.toBe(0)
  }finally{rmSync(root,{recursive:true,force:true})}
})
