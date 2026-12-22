import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';

const FIGURES='receipt-memory: VmHWM 200 MB: within 448 MB';
/** Runs the check with a stand-in for docker that notes each call. The measuring itself needs a real container, so only CI does it. */
function check({state='OOM-killed false, exit code 0',figures=FIGURES,broken='nothing'}={}){
 const root=mkdtempSync(join(tmpdir(),'splitfairy-container-'));
 try{
  writeFileSync(join(root,'docker'),`#!/bin/bash
echo "$*" >> "$CALLS"
case "$1" in
  run) [[ "$*" != *" $BROKEN"* ]] ;;
  inspect) echo "$STATE" ;;
  logs) echo "$FIGURES" ;;
esac
`,{mode:0o700});
  const {status,stdout}=spawnSync('bash',['scripts/container/receipt-memory.sh','sha256:image'],{encoding:'utf8',timeout:30_000,
   env:{...process.env,PATH:`${root}:${process.env.PATH}`,CALLS:join(root,'calls'),STATE:state,FIGURES:figures,BROKEN:broken}});
  return {status,stdout,calls:readFileSync(join(root,'calls'),'utf8').trim().split('\n')};
 }finally{rmSync(root,{recursive:true,force:true});}
}

it('measures each scenario in a fresh container with the limits of production, and only there',()=>{
 const {status,stdout,calls}=check();expect(status).toBe(0);
 const limited=calls.filter(call=>call.includes('--memory='));
 expect(limited).toHaveLength(4);
 for(const call of limited)expect(call).toMatch(/^run -d --name splitfairy-memory .*--memory=512m --memory-swap=512m --cpus=1 .*receipt-memory\.mjs:ro .*sha256:image node receipt-memory\.mjs serve$/);
 expect(calls.filter(call=>/ (seed|drive)( |$)/.test(call)).map(call=>call.split('receipt-memory.mjs ').at(-1))).toEqual(['seed ordinary','drive','seed long','drive','seed busy','drive','seed costly','drive']);
 expect(stdout.split('\n').filter(line=>line===FIGURES)).toHaveLength(4);
},60_000);
it.each([
 ['an OOM kill',{state:'OOM-killed true, exit code 137'}],
 ['a peak over the bound',{state:'OOM-killed false, exit code 1'}],
 ['missing figures',{figures:'Splitfairy started'}],
 ['an upload or a worker that fails',{broken:'drive'}],
 ['pages that could not be made',{broken:'seed busy'}],
])('fails on %s',(_,options)=>{
 const {status,calls}=check(options);expect(status).toBe(1);
 expect(calls.some(call=>call.includes('seed busy'))).toBe(true);
},60_000);
it('leaves the smoke-tested container alone and runs before its scan',()=>{
 for(const call of check().calls)expect(call).not.toMatch(/(^| )splitfairy( |:|$)/);
 expect(readFileSync('.github/workflows/ci.yml','utf8')).toMatch(/docker stop -t 10 splitfairy\n[\s\S]+timeout-minutes: \d+\n[\s\S]+docker inspect --format '\{\{\.Image\}\}' splitfairy\)\n +bash scripts\/container\/receipt-memory\.sh "\$tested"\n[\s\S]+trivy/);
},60_000);
