import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, expect, it } from 'vitest'

const roots: string[] = []
afterEach(() => { for(const root of roots.splice(0)) rmSync(root,{recursive:true,force:true}) })

function fixture() {
  const root = mkdtempSync(join(tmpdir(),'sf-review-test-'))
  roots.push(root)
  const repo = join(root,'repo')
  const cwd = join(repo,'subdir')
  mkdirSync(cwd,{recursive:true})
  const git = (...args:string[]) => execFileSync('git',args,{cwd:repo,encoding:'utf8'}).trim()
  git('init','-q')
  writeFileSync(join(repo,'AGENTS.md'),'poisoned instructions')
  git('add','AGENTS.md')
  git('-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','fixture')
  const head = git('rev-parse','HEAD')
  const packet = join(root,'packet.txt')
  const data = 'Commit: '+head+'\nShared API contract and tests'
  writeFileSync(packet,data)
  const trace = join(root,'trace')
  const model = 'opencode-go/deepseek-v4.1-flash'
  const output = {subtype:'success',is_error:false,result:'review',session_id:'s1',modelUsage:{test:{}}}
  const run = (provider='claude', path=packet,env={}) => spawnSync(process.execPath,[
    resolve('scripts/engineering/review.ts'),'code',provider,path,'--sanitized',
  ],{cwd,encoding:'utf8',env:{PATH:root+':'+process.env.PATH,...env}})
  const mock = (name:string,script:string) => writeFileSync(join(root,name),
    '#!/bin/sh\nset -eu\necho "$@" >> '+trace+'\n'+script,{mode:0o700})
  mock('grok','exit 1')
  mock('claude',`cat >> ${trace}; echo '${JSON.stringify(output)}'`)
  return {repo,root,trace,model,packet,head,run,mock,data,output}
}

it('rejects packets inside the git root from subdirectories and sensitive or stale packets before invocation',()=>{
  const {root,repo,packet,run,data,trace} = fixture()
  writeFileSync(join(repo,'private.txt'),data)
  symlinkSync(join(repo,'private.txt'),join(root,'link'))
  for (const file of ['../private.txt',join(root,'link')]) expect(run('claude',file).status).toBe(1)
  for(const unsafe of ['Authorization: Bearer synthetic-token','https://example.invalid/login?token=abcd','"password": "synthetic"','client_secret=synthetic']) {
    writeFileSync(packet,data+'\n'+unsafe)
    expect(run().status).toBe(1)
  }
  writeFileSync(packet,'Commit: '+'0'.repeat(40)+'\ntext')
  expect(run().status).toBe(1)
  expect(()=>readFileSync(trace)).toThrow()
})

it('binds the answer to the initial revision, bytes and model without trusting repository instructions',()=>{
  const {trace,head,run,mock,data,output,repo} = fixture()
  const result = run()
  expect(result.status,result.stderr).toBe(0)
  expect(JSON.parse(result.stdout).metadata).toMatchObject({head,model:'test',packetHash:createHash('sha256').update(data).digest('hex')})
  expect(readFileSync(trace,'utf8')).not.toContain('poisoned instructions')
  for(const changes of [{session_id:''},{result:' '},{modelUsage:[]},{is_error:true}]) {
    mock('claude',`echo '${JSON.stringify({...output,...changes})}'`)
    expect(run().status).toBe(1)
  }
  mock('claude',`git -C ${repo} -c user.name=Test -c user.email=test@example.invalid commit --allow-empty -qm changed; echo '${JSON.stringify(output)}'`)
  expect(run().status).toBe(1)
})

it('pins OpenCode Go, verifies the session receipt and never falls back on a blocked run',()=>{
  const {model,mock,trace,run} = fixture()
  const events = [
    {type:'step_start',sessionID:'s1'},
    {type:'text',sessionID:'s1',part:{text:'review'}},
    {type:'step_finish',sessionID:'s1',part:{reason:'stop'}},
  ]
  const receipt = {info:{id:'s1'},messages:[{info:{role:'assistant',providerID:'opencode-go',modelID:'deepseek-v4.1-flash',finish:'stop',time:{completed:1}},parts:[{type:'text',text:'review'}]}]}
  const setup = (lines:string,exported=receipt,version='2.1.2') => mock('opencode',`
case "$1" in
 --version) echo "${version}";;
 run) cat opencode.json >> ${trace}; cat >> ${trace}; echo '${lines}';;
 export) echo '${JSON.stringify(exported)}';;
 *) exit 1;;
esac`)
  const lines=events.map(event=>JSON.stringify(event))
  setup(lines.join('\n'))
  const result=run('opencode-go')
  expect(result.status,result.stderr).toBe(0)
  expect(JSON.parse(result.stdout).metadata).toMatchObject({model,usageStatus:'unavailable'})
  setup(lines.join('\n'),receipt,'opencode v2.1.2')
  expect(run('opencode-go').status).toBe(0)
  setup(lines.join('\n'),receipt,'opencode v2.1.20')
  expect(run('opencode-go').status).toBe(1)
  const text=readFileSync(trace,'utf8')
  expect(text).toContain('run --standalone -m '+model+' --format json')
  expect(text).toContain('"permission":{"*":"deny"}')
  expect(text).toContain('"enabled_providers":["opencode-go"]')
  for(const invalid of ['malformed',lines[0],lines[0]+'\n'+lines[2],JSON.stringify({type:'error',error:'blocked'})]) {
    setup(invalid)
    expect(run('opencode-go').status).toBe(1)
  }
  receipt.messages[0].info.providerID='other'
  setup(lines.join('\n'))
  expect(run('opencode-go').status).toBe(1)
  expect(run('other').status).toBe(1)
  expect(readFileSync(trace,'utf8')).not.toContain('--tools')
})

it('stops stalled providers and cleans up the isolated workspace',()=>{
  const {mock,run,root,packet}=fixture()
  mock('opencode',`if [ "$1" = --version ]; then echo 2.1.2; exit; fi
pwd > ${root}/dir
exec sleep 20`)
  const result=run('opencode-go',packet,{SF_REVIEW_TIMEOUT_MS:'250'})
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('timed out')
  expect(existsSync(readFileSync(join(root,'dir'),'utf8').trim())).toBe(false)
})

it('collects broken links, malformed JSON and missing measurements together',()=>{
  const {repo}=fixture()
  cpSync('docs',join(repo,'docs'),{recursive:true})
  writeFileSync(join(repo,'docs/test.md'),'[bad](%zz) [absent](missing.md)')
  writeFileSync(join(repo,'docs/releases/v0.16.9/metrics.json'),'{')
  writeFileSync(join(repo,'docs/releases/v0.17.0/metrics.json'),'{"release":"v0.17.0","actualHours":null,"actualTokens":null}')
  const result=spawnSync(process.execPath,[resolve('scripts/engineering/validate-docs.ts')],{cwd:repo,encoding:'utf8'})
  expect(result.status).toBe(1)
  for(const error of ['v0.16.9/metrics.json','v0.17.0/metrics.json','%zz','missing.md']) expect(result.stderr).toContain(error)
})

it('wants a security policy that names private reporting and no email address',()=>{
  const {repo}=fixture(),wanted='SECURITY.md must name',policy=readFileSync('SECURITY.md','utf8')
  const check=(text?:string)=>{if(text!==undefined)writeFileSync(join(repo,'SECURITY.md'),text);return spawnSync(process.execPath,[resolve('scripts/engineering/validate-docs.ts')],{cwd:repo,encoding:'utf8'}).stderr}
  cpSync('docs',join(repo,'docs'),{recursive:true})
  expect(check()).toContain(wanted)
  expect(check(policy)).not.toContain('SECURITY.md')
  expect(check(policy+'Or write to someone@example.invalid')).toContain(wanted)
})
