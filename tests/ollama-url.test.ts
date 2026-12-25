import {execFileSync,spawn,type ChildProcess} from 'node:child_process';
import {existsSync,mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import sharp from 'sharp';
import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {Store} from '../apps/server/src/store.js';
import {ERRORS} from '../packages/domain/src/errors.js';

// Nothing here may reach a network. The processes run with a `fetch` that notes the address and fails.
let work:string,asked:string,child:ChildProcess|undefined;
beforeEach(()=>{work=mkdtempSync(join(tmpdir(),'sf-ollama-'));asked=join(work,'asked');});
afterEach(()=>{child?.kill('SIGKILL');child=undefined;rmSync(work,{recursive:true,force:true});});
function run(script:string,env:Record<string,string>){
 const preload='data:text/javascript,'+encodeURIComponent(`import {appendFileSync} from 'node:fs';
globalThis.fetch=async to=>{appendFileSync(${JSON.stringify(asked)},to+'\\n');throw new Error('no network in this test');};
const every=setInterval;globalThis.setInterval=(f,ms,...a)=>every(f,ms===5000?50:ms,...a);`);
 // Only what is named here: the shell that runs the tests may have an address of its own.
 child=spawn(process.execPath,['--import',preload,'--import',pathToFileURL(resolve('node_modules/tsx/dist/loader.mjs')).href,resolve(script)],{cwd:work,stdio:['ignore','pipe','pipe'],env:{PATH:process.env.PATH!,TMPDIR:work,...env}});
 let output='';for(const stream of [child.stdout!,child.stderr!])stream.on('data',d=>{output+=d;});
 return {output:()=>output,closed:new Promise<number|null>(done=>child!.once('close',done))};
}
const addresses=()=>existsSync(asked)?readFileSync(asked,'utf8').trim().split('\n'):[];

describe('the server',()=>{
 it.each([['no address',{},[]],['an empty one',{OLLAMA_URL:''},[]],['one of its own',{OLLAMA_URL:'http://model.example.invalid:11434'},['http://model.example.invalid:11434/api/chat']]] as [string,Record<string,string>,string[]][])
 ('starts with %s, asks no other, and leaves the receipt for a person',{timeout:60_000},async(_name,env,expected)=>{
  const dataDir=join(work,'data'),user={id:'u',email:'olive@example.invalid',name:'Olive',admin:true};mkdirSync(dataDir);
  const db=new DatabaseSync(join(dataDir,'splitfairy.sqlite')),store=new Store(db);db.exec('PRAGMA busy_timeout=5000');store.addUser(user);
  const trip=store.createTrip(user,'Lake','2026-03-02','2026-03-05');
  trip.receipts.push({id:'r',status:'queued',items:[],total:null,merchant:'',date:'',error:null,version:1,authorId:'u'});store.saveTrip(trip);
  mkdirSync(join(dataDir,'receipts',trip.id),{recursive:true});
  writeFileSync(join(dataDir,'receipts',trip.id,'r.jpg'),await sharp({create:{width:60,height:80,channels:3,background:'#fff'}}).jpeg().toBuffer());
  const server=run('apps/server/src/index.ts',{ADMIN_EMAIL:user.email,AUTH_SECRET:'synthetic configuration without a model',DATA_DIR:dataDir,PORT:'0',...env});
  const receipt=()=>store.getTrip(user,trip.id).receipts[0];
  await expect.poll(()=>receipt().status,{timeout:40_000,message:'the receipt fails'}).toBe('failed');
  expect(receipt().error).toBe(ERRORS.RECEIPT_READ_FAILED);expect(addresses()).toEqual(expected);
  await expect.poll(server.output,{timeout:10_000}).toContain('Splitfairy started');
  db.close();child!.kill('SIGTERM');expect(await server.closed).toBe(0);
 });
});
it.each(['scripts/ai-smoke.ts','scripts/engineering/score-receipts.ts'])('%s asks for OLLAMA_URL and contacts nobody without it',{timeout:60_000},async script=>{
 const started=run(script,{});
 expect(await started.closed).toBe(1);expect(started.output()).toContain('Set OLLAMA_URL');expect(addresses()).toEqual([]);
});
it('has no private address in the code',()=>{
 const files=execFileSync('git',['ls-files','apps','packages','scripts'],{encoding:'utf8'}).split('\n').filter(f=>/\.(ts|tsx|mjs|cjs|sh)$/.test(f));
 expect(files.length).toBeGreaterThan(50);
 expect(files.filter(f=>/\b(10\.\d+|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d+\.\d+\b/.test(readFileSync(f,'utf8')))).toEqual([]);
});
