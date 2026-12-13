import {existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const required = [
  [Number(process.versions.node.split('.')[0]) >= 24, 'Node >=24'],
  [existsSync('node_modules/.bin/tsx') && existsSync('node_modules/.bin/vitest'), 'local dependencies'],
  [existsSync('AGENTS.md') && existsSync('docs/roadmap/current-state.md'), 'repository root'],
  [spawnSync('git',['rev-parse','--verify','HEAD'],{stdio:'ignore'}).status === 0, 'Git checkout'],
] as const;
for(const [ok, label] of required) {
  console.log(ok ? 'OK' : 'Missing', label);
  if(!ok) process.exitCode = 1;
}
for(const tool of ['claude','grok','agy','docker']) {
  const available=spawnSync(tool,['--version'],{stdio:'ignore',timeout:5000}).status===0;
  console.log(tool,available?'installed (authentication unverified)':'unavailable');
}
for(const tool of ['flock','jq','zip','unzip']) {
  const available=spawnSync(tool,[tool==='unzip'?'-v':'--version'],{stdio:'ignore',timeout:5000}).status===0;
  console.log(tool,available?'installed':'unavailable');
  if(!available)process.exitCode=1;
}
