import {existsSync, readFileSync, readdirSync} from 'node:fs';
import {dirname,resolve,relative} from 'node:path';
const read=(path:string)=>readFileSync(path,'utf8');
const errors:string[]=[];
const entryPoints=['CLAUDE.md','GEMINI.md','GROK.md','CONTRIBUTING.md'];
const required:Record<string,string>={
  '':'README',
  product:'vision requirements user-journeys glossary',
  architecture:'overview domain-model accounting authorization offline-sync receipt-processing api decisions/README',
  engineering:'guardrails agent-workflow development parallel-development coding-standards testing external-reviews security-review estimation token-accounting retrospective definition-of-done release-gate',
  security:'principles privacy permissions data-classification',
  testing:'strategy financial-reference-cases permission-matrix offline-scenarios device-matrix acceptance-rehearsal',
  operations:'deployment monitoring backup restore rollback incident-response',
  roadmap:'master-plan current-state backlog dependencies scorecard',
  harness:'overview capabilities known-limitations improvement-backlog lessons-learned benchmarks',
  releases:'README templates/handover templates/release',
};
for(const [dir, names] of Object.entries(required)) for(const name of names.split(' ')) {
  const path=resolve('docs',dir,name+'.md');
  if(!existsSync(path)||read(path).trim().length<80)errors.push('Missing or empty '+relative('.',path));
}
for(const file of entryPoints) if(!existsSync(file)||!read(file).includes('(AGENTS.md)'))errors.push('Missing canonical instructions in '+file);
for(const term of ['guardrails.md','agent-workflow.md','current-state.md','master-plan.md','definition-of-done.md','engineering:preflight'])if(!read('AGENTS.md').includes(term))errors.push('AGENTS.md missing '+term);
const releases=readdirSync('docs/releases').filter(f=>/^v\d+\.\d+\.\d+$/.test(f));
if(!releases.length)errors.push('No release records');
for(const version of releases) {
  for(const name of ['plan.md','progress.md','acceptance.md','review-summary.md','security-summary.md','retrospective.md','improvements.md','estimates.json','metrics.json']){
    const file='docs/releases/'+version+'/'+name;
    if(!existsSync(file)||!read(file).trim())errors.push('Missing '+file);
    else if(name.endsWith('.json') && JSON.parse(read(file)).release!==version)errors.push('Wrong release in '+file);
    else if(name==='plan.md'&&(!/\b[A-Z]\d\d/.test(read(file))||!read(file).includes('acceptance.md')))errors.push('Need feature and acceptance in '+file);
  }
}
const files=['AGENTS.md',...entryPoints,...readdirSync('docs',{recursive:true,encoding:'utf8'}).filter(f=>f.endsWith('.md')).map(f=>'docs/'+f)];
for(const file of files.filter(existsSync)) {
  for(const match of read(file).replace(/```[\s\S]*?```/g,'').matchAll(/\]\(([^\s)#]+)/g)){
    const target=match[1];
    if(!/^(https?:|mailto:)/.test(target)&&!existsSync(resolve(dirname(file),decodeURIComponent(target))))errors.push(file+' broken link '+target);
  }
}
if(process.argv.includes('--agents')){
  const canonical=read(entryPoints[0]);
  for(const file of entryPoints)if(read(file)!==canonical) errors.push('Divergent startup instructions in '+file);
}
if(errors.length){console.error(errors.join('\n'));process.exitCode=1;}
else console.log(files.length+' documents checked across '+releases.length+' releases');
