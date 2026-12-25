import {execFileSync,spawnSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdirSync,mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {mkdir,mkdtemp,readdir,realpath,rm,symlink} from 'node:fs/promises';
import {connect,type AddressInfo} from 'node:net';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {afterAll,afterEach,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {createApp,type Config} from '../apps/server/src/app.js';
import {Store} from '../apps/server/src/store.js';
import {CRASH_LIMITS,type Crash,type CrashInput} from '../packages/domain/src/monitoring.js';
import {readTechnical} from '../packages/domain/src/reports.js';
import {createBackup,databaseName} from '../scripts/backup.js';
import {restoreBackup} from '../scripts/restore.js';
import {cookie,dataDir,oneTrip,other,owner,start,store,type App} from './support/one-trip.js';
import {ensureFlock,missing} from './support/tools.js';

const noFlock=missing(ensureFlock(),'flock (util-linux)');
const during=vi.hoisted(()=>({copy:async()=>{}}));
vi.mock('node:fs/promises',async original=>{const fs=await original<typeof import('node:fs/promises')>();return {...fs,async cp(...args:Parameters<typeof fs.cp>){await fs.cp(...args);await during.copy();}};});

const DAY=86_400_000,MARK='Zebrafish Lagoon 1234.56 alice@example.invalid';
/** The build that this server serves. Line 1 leads to today.tsx:1, 2 to today.tsx:10, 3 to wise.tsx:10 and 4 to a library. Line 5 has no source. */
const BUILD='Run_-1',OURS=`index-${BUILD}.js`,MAP={version:3,file:OURS,names:[],sources:['apps/web/src/today.tsx','apps/web/src/wise.tsx','node_modules/lib/index.js'],mappings:'AAAA;AASA;ACAA;ACAA;'};
const at=(line:number,column=1,file=OURS)=>`${file}:${line}:${column}`;
let dist:string;
function publish(map:unknown=MAP){
 for(const folder of ['web/assets','maps'])mkdirSync(join(dist,folder),{recursive:true});
 writeFileSync(join(dist,'web/index.html'),`<script type="module" crossorigin src="/assets/${OURS}"></script>`);
 for(const name of [OURS,'other-Ab.js'])writeFileSync(join(dist,'web/assets',name),'');
 writeFileSync(join(dist,'maps',`${OURS}.map`),typeof map==='string'?map:JSON.stringify(map));
}
beforeEach(()=>{dist=realpathSync(mkdtempSync(join(tmpdir(),'sf-dist-')));publish();});
afterEach(()=>{rmSync(dist,{recursive:true});during.copy=async()=>{};});

const crash=(more:Partial<CrashInput>|object={}):object=>({kind:'error',class:'TypeError',at:[at(2)],screen:'today',build:BUILD,browser:'safari',system:'ios',...more});
/** Each from another address, unless one is given. */
let address=0;
const send=(app:App,body:unknown=crash(),remoteAddress=`2001:db8::${(++address).toString(16)}`,headers:Record<string,string>={})=>app.inject({method:'POST',url:'/api/v1/crashes',remoteAddress,headers:{'content-type':'application/json',...headers},payload:typeof body==='string'?body:JSON.stringify(body)});
const as=(user:{id:string},more:Record<string,string>={})=>({cookie:cookie(user),...more});
const list=async(app:App)=>{const answer=await app.inject({url:'/api/v1/admin/crashes',headers:as(owner)});expect(answer.statusCode).toBe(200);return answer.json() as {crashes:Crash[];total:number};};
const remove=(app:App,id:string,headers=as(owner))=>app.inject({method:'DELETE',url:`/api/v1/admin/crashes/${id}`,headers});
const count=(db=store.db)=>(db.prepare('SELECT count(*) n FROM client_crashes').get() as {n:number}).n;
const run=(more:Partial<Config>={})=>start({dist,...more});
function listen(app:App){
 const lines:any[]=[],stream=Object.getOwnPropertySymbols(app.log).find(s=>s.description==='pino.stream')!;
 (app.log as any)[stream]={write:(line:string)=>{lines.push(JSON.parse(line));}};return lines;
}
const fill=(rows:number,more:Partial<{known:number;count:number;last:number;build:string|null;name:string;first:number}>={})=>{
 const {known=1,count:times=1,last=Date.now()-2*DAY,first=last,build=BUILD,name='old'}=more;
 for(let i=0;i<rows;i++)store.db.prepare(`INSERT INTO client_crashes VALUES(?,'error','Error',?,'[]',?,?,?,?,?,?,'today','other','other')`).run(`${name}${i}`,`${name}${i}.js:1:1`,known,times,first,last+i,build,build);
};
oneTrip();

describe('a report',()=>{
 it('is stored once with its line in the source, and every further one only counts',async()=>{
  const app=await run();
  for(const kind of ['screen','error','promise'])expect((await send(app,crash({kind}))).statusCode).toBe(204);
  const last=await send(app,crash({at:[at(2,7),at(4)],screen:'expenses',browser:'chrome',system:'android'}));expect(last.body).toBe('');
  expect(count()).toBe(0);
  const {crashes,total}=await list(app);expect(total).toBe(3);expect(crashes.map(x=>x.kind).sort()).toEqual(['error','promise','screen']);
  const error=crashes.find(x=>x.kind==='error')!;
  expect(error).toEqual({id:expect.stringMatching(/^[0-9a-f-]{36}$/),kind:'error',class:'TypeError',place:'apps/web/src/today.tsx:10',count:2,firstAt:expect.any(String),lastAt:expect.any(String),firstBuild:BUILD,lastBuild:BUILD,at:[at(2,7),at(4)],screen:'expenses',browser:'chrome',system:'android'});
  expect(Math.abs(Date.parse(error.lastAt)-Date.now())).toBeLessThan(60_000);
  await send(app);expect((await list(app)).crashes.find(x=>x.kind==='error')).toMatchObject({id:error.id,count:3,firstAt:error.firstAt,screen:'today'});
 });
 it('writes one line for equal ones, and neither the line nor the database has a word of it that is not on a list',async()=>{
  const app=await run({logLevel:'trace'}),lines=listen(app);
  await send(app,crash({class:MARK,screen:MARK,browser:MARK,system:MARK,at:[MARK,at(2)]}),'192.0.2.7',{'user-agent':MARK,referer:`https://example.invalid/${MARK}`,cookie:cookie(owner)});
  await send(app,crash({class:MARK,screen:MARK}));expect(lines).toEqual([]);await list(app);
  expect(lines).toEqual([{level:40,time:expect.any(Number),pid:expect.any(Number),hostname:expect.any(String),event:'client_crash',kind:'error',class:'Other',screen:'other',build:BUILD,count:2,msg:'crash reported'}]);
  const stored=JSON.stringify(store.db.prepare('SELECT * FROM client_crashes').all());
  expect(stored).not.toMatch(/Zebrafish|1234\.56|alice|192\.0\.2|owner/);expect(lines).toHaveLength(1);
 });
 it('is refused with another field, kind or shape, from another site, and above 1 KB',async()=>{
  const app=await run({logLevel:'trace'}),lines=listen(app);
  for(const body of [crash({message:MARK}),crash({kind:'worker'}),crash({at:MARK}),crash({at:[]}),{},[],null,'x'])expect((await send(app,body)).statusCode,JSON.stringify(body)).toBe(400);
  expect((await send(app,crash(),'192.0.2.1',{origin:'https://elsewhere.invalid'})).statusCode).toBe(403);
  const sized=(size:number)=>{const text=JSON.stringify(crash());return text+' '.repeat(size-text.length);};
  expect((await send(app,sized(1025))).statusCode).toBe(413);expect(lines).toEqual([]);
  expect((await send(app,sized(1024))).statusCode).toBe(204);expect((await list(app)).total).toBe(1);
 });
 it('is taken thirty times in 15 minutes from one address, refused ones included',async()=>{
  const app=await run();expect((await send(app,{},'192.0.2.1')).statusCode).toBe(400);
  for(let i=1;i<CRASH_LIMITS.perWindow;i++)expect((await send(app,crash(),'192.0.2.1')).statusCode).toBe(204);
  expect((await send(app,crash(),'192.0.2.1')).statusCode).toBe(429);expect((await send(app,crash(),'192.0.2.2')).statusCode).toBe(204);
  expect((await list(app)).crashes[0].count).toBe(CRASH_LIMITS.perWindow);
 });
 it('leaves the old route alone, which only logs',async()=>{
  const app=await run({logLevel:'trace'}),lines=listen(app);
  expect((await app.inject({method:'POST',url:'/api/v1/crash',payload:{error:'TypeError'}})).statusCode).toBe(204);
  expect(lines).toMatchObject([{event:'client_crash',error:'TypeError',msg:'crash screen shown'}]);expect((await list(app)).total).toBe(0);
 });
});

describe('the place',()=>{
 it('is taken only from files of the running build, and stays raw for another build',async()=>{
  const app=await run({logLevel:'trace'}),lines=listen(app);
  await send(app,crash({at:[at(1,1,'invented-Ab.js')]}));await list(app);expect(lines).toEqual([]);
  await send(app,crash({kind:'screen',at:[at(1,1,'invented-Ab.js')]}));await send(app,crash({at:[at(1,1,'invented-Ab.js'),at(2)]}));
  await send(app,crash({build:'Older',at:[at(3,9,'index-Older.js')]}));await send(app,crash({build:null,at:[at(2)]}));
  const {crashes}=await list(app);
  expect(crashes.map(x=>[x.kind,x.place,x.at,x.lastBuild]).sort()).toEqual([
   ['error','apps/web/src/today.tsx:10',[at(2)],BUILD],['error','index-Older.js:3:9',['index-Older.js:3:9'],'Older'],['error',at(2),[at(2)],null],['screen',null,[],BUILD]]);
  expect(store.db.prepare('SELECT place FROM client_crashes WHERE known=1').all()).toEqual([{place:'apps/web/src/today.tsx:10'}]);
 });
 it('names a line of a library, and stays raw where the map has nothing for that line',async()=>{
  const app=await run();for(const line of [4,5,900])await send(app,crash({at:[at(line)]}));
  expect((await list(app)).crashes.map(x=>x.place).sort()).toEqual([at(5),at(900),'node_modules/lib/index.js:10']);
 });
 it('says nothing about Wise, also when it is in the main file',async()=>{
  const app=await run({logLevel:'trace'}),lines=listen(app);
  await send(app,crash({at:[at(3)]}));await send(app,crash({at:[at(3,4),at(2)]}));await send(app,crash({kind:'screen',at:[at(3)]}));
  const {crashes}=await list(app);expect(crashes.map(x=>[x.kind,x.place,x.at]).sort()).toEqual([['error','apps/web/src/today.tsx:10',[at(2)]],['screen',null,[]]]);
  // The first has no line in the log either. Beside the overview, it would tell what kind of code failed.
  expect(lines.map(line=>line.kind).sort()).toEqual(['error','screen']);
  expect(JSON.stringify([lines,store.db.prepare('SELECT * FROM client_crashes').all()])).not.toMatch(/wise|:3:/i);
 });
 it.each<[string,unknown]>([['is broken','{'],['is empty',{}],['has broken mappings',{...MAP,mappings:7}],['has a strange path',{...MAP,sources:['<b>',null,{}]}],['is missing',null]])('stays raw when the map %s',async(_label,map)=>{
  if(map===null)rmSync(join(dist,'maps'),{recursive:true});else publish(map);
  const app=await run();for(const line of [1,2])expect((await send(app,crash({at:[at(line)]}))).statusCode).toBe(204);
  expect((await list(app)).crashes.map(x=>x.place).sort()).toEqual([at(1),at(2)]);
 });
 it('says nothing about Wise in feedback either, which carries the account',async()=>{
  const app=await run(),error=(...places:string[])=>({class:'TypeError',at:places});
  const technical=readTechnical({build:BUILD,errors:[error(at(3)),error(at(3,4),at(2)),error(at(2)),error(),error('index-Older.js:3:9')]});
  expect((await app.inject({method:'POST',url:'/api/v1/feedback',headers:as(other),payload:{submission:randomUUID(),kind:'problem',text:'The page is empty.',technical}})).statusCode).toBe(201);
  const {reports}=(await app.inject({url:'/api/v1/admin/feedback',headers:as(owner)})).json();
  expect(reports[0].technical).toEqual({...technical,errors:[error(at(2)),error(at(2)),error(),error('index-Older.js:3:9')]});
 });
 it('needs no build at all',async()=>{
  for(const none of [undefined,join(dist,'nowhere')]){const app=await run({dist:none});await send(app);}
  expect((await list(await run({dist:undefined}))).crashes).toMatchObject([]);
 });
 it('is looked up once',async()=>{
  const app=await run();await send(app);expect((await list(app)).total).toBe(1);
  rmSync(join(dist,'maps'),{recursive:true});await send(app);expect((await list(app)).crashes).toMatchObject([{place:'apps/web/src/today.tsx:10',count:2}]);
 });
});

describe('invented reports',()=>{
 it('add no more than fifty rows a day, also after some were deleted and in several goes, and known ones go on counting',async()=>{
  vi.useFakeTimers({toFake:['Date'],now:Date.UTC(2026,11,25,12)});
  const app=await run();await send(app);await list(app);
  for(let round=0;round<3;round++){
   for(let i=0;i<60;i++)await send(app,crash({build:`B${round}`,at:[at(i+1,round+1,'index-x.js')]}));
   const {total,crashes}=await list(app);expect(total).toBeLessThanOrEqual(51);
   if(round===0)for(const {id} of crashes.filter(x=>x.lastBuild==='B0').slice(0,20))expect((await remove(app,id)).statusCode).toBe(200);
  }
  expect(count()).toBe(31);await send(app);expect((await list(app)).crashes.find(x=>x.lastBuild===BUILD)!.count).toBe(2);
  // After a restart the rows that are left are counted.
  const again=await run();for(let i=0;i<50;i++)await send(again,crash({build:'C',at:[at(i+1,1,'index-c.js')]}));expect((await list(again)).total).toBe(51);
  vi.setSystemTime(Date.UTC(2026,11,26,0,1));
  await send(app,crash({kind:'promise'}));expect((await list(app)).total).toBe(52);
 });
 it.each(['with','before'])('do not keep a crash of the running build out when they arrive %s it',async when=>{
  const app=await run();for(let i=0;i<CRASH_LIMITS.rows+20;i++)await send(app,crash({build:'B',at:[at(i+1,1,'index-x.js')]}));
  if(when==='before')await list(app);
  await send(app);const {total,crashes}=await list(app);expect(total).toBe(51);expect(crashes.some(x=>x.place==='apps/web/src/today.tsx:10')).toBe(true);
 });
 it('are not known because they name the running build, when the source has no such line',async()=>{
  const app=await run();for(let i=0;i<60;i++)await send(app,crash({at:[at(900+i)]}));
  await list(app);await send(app);const {total,crashes}=await list(app);expect(total).toBe(51);expect(crashes.some(x=>x.place==='apps/web/src/today.tsx:10')).toBe(true);
 });
 it('take the place of others like them, first of those seen once, but never of a known one',async()=>{
  const app=await run(),unknown={known:0,build:'B'};
  fill(495);fill(2,{...unknown,name:'often',count:5,last:Date.now()-9*DAY});fill(3,{...unknown,name:'once'});
  const ids=()=>(store.db.prepare("SELECT id FROM client_crashes WHERE known=0 AND length(id)<10 ORDER BY id").all() as {id:string}[]).map(x=>x.id);
  await send(app,crash({build:'B',at:[at(1,1,'index-x.js')]}));await list(app);expect(ids()).toEqual(['often0','often1','once1','once2']);
  for(let i=0;i<30;i++)await send(app,crash({build:'B',at:[at(i+5,1,'index-x.js')]}));await list(app);
  expect(count()).toBe(CRASH_LIMITS.rows);expect(store.db.prepare('SELECT count(*) n FROM client_crashes WHERE known=1').get()).toEqual({n:495});
 });
 it('give way to a real one when the table is full, which pushes out known ones of older builds only',async()=>{
  const app=await run();fill(499);fill(1,{name:'before',build:'Older'});
  await send(app,crash({build:'B',at:[at(1,1,'index-x.js')]}));await list(app);expect(store.db.prepare("SELECT 1 FROM client_crashes WHERE id='before0'").get()).toBeTruthy();
  await send(app);expect((await list(app)).crashes[0].place).toBe('apps/web/src/today.tsx:10');expect(store.db.prepare("SELECT 1 FROM client_crashes WHERE id='before0'").get()).toBeUndefined();
  await send(app,crash({kind:'promise'}));await list(app);expect(count()).toBe(CRASH_LIMITS.rows);expect(store.db.prepare("SELECT count(*) n FROM client_crashes WHERE kind='promise'").get()).toEqual({n:0});
 });
 it('cannot make a known crash look like one of another build',async()=>{
  const app=await run();await send(app);await list(app);await send(app,crash({build:'Forged'}));
  const {crashes}=await list(app);expect(crashes.map(x=>[x.place,x.count,x.lastBuild]).sort()).toEqual([['apps/web/src/today.tsx:10',1,BUILD],[at(2),1,'Forged']]);
 });
});

describe('writing',()=>{
 it('is gone after 90 days, and a crash that still happens stays',async()=>{
  fill(1,{name:'gone',last:Date.now()-91*DAY});fill(1,{name:'kept',first:Date.now()-200*DAY,last:Date.now()-89*DAY});
  expect((await list(await run())).crashes.map(x=>x.id)).toEqual(['kept0']);
 });
 it('happens when the server stops, also when a backup has just been stopped with it',async()=>{
  const app=await run();await send(app);await app.close();expect(count()).toBe(1);
  let stopped=()=>{};const done=new Promise<void>((_,reject)=>{stopped=()=>reject(new Error('Backup terminated with SIGKILL'));});done.catch(()=>{});
  const next=await run({backup:()=>done});await send(next);const closing=next.close();
  await new Promise(r=>setTimeout(r,50));expect(store.db.prepare('SELECT count FROM client_crashes').get()).toEqual({count:1});
  stopped();await closing;expect(store.db.prepare('SELECT count FROM client_crashes').get()).toEqual({count:2});
 });
 it('comes every few minutes by itself',async()=>{
  vi.useFakeTimers({toFake:['setInterval','clearInterval']});
  const app=await run({startWorker:true});await send(app);expect(count()).toBe(0);
  vi.advanceTimersByTime(5*60_000);await vi.waitFor(()=>expect(count()).toBe(1));
 });
 it('is tried again after it failed, and loses nothing',async()=>{
  const app=await run();await send(app);
  const exec=store.db.exec.bind(store.db),broken=vi.spyOn(store.db,'exec').mockImplementation(sql=>{if(sql==='COMMIT')throw new Error('SQLITE_BUSY');return exec(sql);});
  expect((await list(app)).total).toBe(0);broken.mockRestore();await send(app);
  expect((await list(app)).crashes).toMatchObject([{count:2}]);
 });
 it('does not bring back what the administrator has deleted, also during a backup',async()=>{
  let busy:Promise<void>|undefined;const app=await run({backup:()=>busy});
  await send(app);const [{id}]=(await list(app)).crashes;await send(app);expect((await remove(app,id)).json()).toEqual({ok:true});expect((await list(app)).total).toBe(0);
  await send(app);const [next]=(await list(app)).crashes;busy=new Promise(()=>{});
  await send(app,crash({at:[at(2,5)]}));await list(app);await send(app,crash({kind:'promise'}));expect((await remove(app,next.id)).statusCode).toBe(200);
  busy=undefined;expect((await list(app)).crashes.map(x=>x.kind)).toEqual(['promise']);
  await send(app);expect((await list(app)).crashes).toHaveLength(2);
 });
});

describe('access',()=>{
 it('is for the administrator with a browser session alone',async()=>{
  const app=await run();await send(app);const [{id}]=(await list(app)).crashes,token=`Bearer ${store.createAccessToken(owner,'t').token}`;
  for(const [method,url] of [['GET','/api/v1/admin/crashes'],['DELETE',`/api/v1/admin/crashes/${id}`]] as const){
   for(const headers of [{},{authorization:token},{cookie:'splitfairy_session=wrong'},as(owner,{'x-splitfairy-account':other.id})]){const answer=await app.inject({method,url,headers});expect(answer.statusCode).toBe(401);expect(answer.body).not.toContain('today');}
   expect((await app.inject({method,url,headers:as(other)})).statusCode).toBe(403);
  }
  expect((await remove(app,id,as(owner,{origin:'https://elsewhere.invalid'}))).statusCode).toBe(403);
  expect((await remove(app,'nothing',as(other))).statusCode).toBe(403);
  const gone=await remove(app,'nothing');expect(gone.statusCode).toBe(404);expect(gone.json().code).toBe('CRASH_NOT_FOUND');
  expect(count()).toBe(1);expect((await remove(app,id)).statusCode).toBe(200);expect(count()).toBe(0);
 });
 it('lists the last seen first, two hundred at most',async()=>{
  fill(250);const {crashes,total}=await list(await run());expect(total).toBe(250);expect(crashes).toHaveLength(200);expect(crashes[0].id).toBe('old249');
 });
});

/** A server on a file, as in production. The session of both people is in it. */
async function onDisk(data:string,more:Partial<Config>={},create:typeof createApp=createApp,Kind:typeof Store=Store){
 await mkdir(join(data,'files'),{recursive:true});
 const db=new DatabaseSync(join(data,databaseName)),disk=new Kind(db);
 for(const user of [owner,other]){disk.addUser(user);db.prepare('INSERT OR REPLACE INTO sessions VALUES(?,?,?)').run(createHash('sha256').update(user.id).digest('hex'),user.id,Date.now()+DAY);}
 const app:App=await create({store:disk,dataDir:data,adminEmail:owner.email,secret:'a very long integration test secret',startWorker:false,sendMail:async()=>{},dist,...more});
 return {db,disk,app,close:async()=>{await app.close();db.close();}};
}
const used={pages:{today:2},functions:{expenseAdded:1},starts:{under1s:1},width:390,height:660,ratio:3,device:'phone',browser:'safari',system:'ios',language:'de',installed:true};
/** One account sends at most ten a day. */
const sendDay=(app:App,user:{id:string}=other)=>app.inject({method:'POST',url:'/api/v1/statistics',headers:as(user),payload:used});

describe('a backup',()=>{
 let work='';
 beforeEach(async()=>{work=await realpath(await mkdtemp(join(tmpdir(),'sf-crash-backup-')));});
 afterEach(()=>rm(work,{recursive:true,force:true}));
 it.skipIf(noFlock)('does not fail because of reports that arrive while it runs, and they are kept',async()=>{
  let job:Promise<unknown>|undefined;const data=join(work,'data'),server=await onDisk(data,{backup:()=>job}),{app,disk}=server;
  try{
   for(const user of [owner,other])disk.setStatistics(user.id,true);await send(app);expect((await list(app)).crashes[0].count).toBe(1);
   let reached=0;
   during.copy=async()=>{reached++;for(let i=0;i<20;i++){expect((await send(app)).statusCode).toBe(204);expect((await sendDay(app,i%2?owner:other)).statusCode).toBe(204);}expect((await list(app)).crashes[0].count).toBe(1);};
   job=createBackup(data,join(work,'backups'));const snapshot=await job as string;job=undefined;expect(reached).toBeGreaterThan(0);
   expect((await list(app)).crashes[0].count).toBe(21);expect(server.db.prepare('SELECT count FROM window_counts').get()).toEqual({count:20});expect(server.db.prepare("SELECT count FROM statistic_counts WHERE name='today'").get()).toEqual({count:40});
   await restoreBackup(snapshot,join(work,'restored'),data);const copy=new DatabaseSync(join(work,'restored',databaseName));expect(count(copy)).toBe(1);copy.close();
   // Without knowing about the backup, the same reports do make it fail. So the test above can fail.
   during.copy=async()=>{await send(app);await list(app);};
   await expect(createBackup(data,join(work,'backups'))).rejects.toThrow(/changed/);expect(await readdir(join(work,'backups'))).toHaveLength(1);
  }finally{await server.close();}
 });
 it('is not disturbed when there is nothing to write',async()=>{
  const data=join(work,'data'),server=await onDisk(data),look=new DatabaseSync(join(data,databaseName)),version=()=>look.prepare('PRAGMA data_version').get()!.data_version;
  try{
   vi.useFakeTimers({toFake:['Date'],now:Date.now()});await list(server.app);const before=version();
   vi.setSystemTime(Date.now()+2*3_600_000);await list(server.app);expect(version()).toBe(before);
   await send(server.app);await list(server.app);expect(version()).not.toBe(before);
  }finally{vi.useRealTimers();look.close();await server.close();}
 });
});

/** The release a rollback goes back to, run from its tag. Until that tag is here, the reviewed commit it is made from stands in for it. */
const RELEASE='v1.2.0',CANDIDATE='8415216';
const commitOf=(ref:string)=>{try{return execFileSync('git',['rev-parse','--verify','--quiet',`${ref}^{commit}`],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();}catch{return null;}};
const commit=commitOf(`refs/tags/${RELEASE}`)??commitOf(CANDIDATE);
if(!commit&&process.env.CI)throw new Error(`CI must provide the ${RELEASE} tag`);

describe.skipIf(missing(commit,`the ${RELEASE} tag`))(`${RELEASE} on a database with crashes and counts, run from its own code`,{timeout:30_000},()=>{
 let work='',old:any;
 beforeAll(async()=>{
  work=await realpath(await mkdtemp(join(tmpdir(),'sf-crash-old-')));
  const source=join(work,'old');await mkdir(source);
  execFileSync('tar',['-x','-C',source],{input:execFileSync('git',['archive',commit!,'apps','packages','scripts','package.json','tsconfig.json'],{maxBuffer:1e8})});
  await symlink(await realpath(resolve('node_modules')),join(source,'node_modules'));
  const load=(path:string)=>import(join(source,path));
  old={...await load('apps/server/src/store.ts'),...await load('apps/server/src/app.ts'),...await load('scripts/backup.ts'),...await load('scripts/restore.ts')};
 },60_000);
 afterAll(()=>rm(work,{recursive:true,force:true}));
 const tables=(db:DatabaseSync)=>['client_crashes','statistic_counts','window_counts','statistic_answers'].map(table=>db.prepare(`SELECT * FROM ${table}`).all());
 async function filled(data:string){
  const server=await onDisk(data);server.disk.setStatistics(other.id,true);await send(server.app);await sendDay(server.app);await list(server.app);
  await server.app.inject({url:'/api/v1/admin/statistics',headers:as(owner)});return server;
 }
 it('works as before, leaves them alone, and this version goes on with them',async()=>{
  const data=join(work,'data'),server=await filled(data),before=tables(server.db);expect(before.map(x=>x.length)).toEqual([1,7,1,1]);await server.close();
  const previous=await onDisk(data,{},old.createApp,old.Store),{app}=previous;
  for(const [method,url] of [['POST','/api/v1/crashes'],['GET','/api/v1/admin/crashes'],['PUT','/api/v1/me/statistics'],['POST','/api/v1/statistics'],['GET','/api/v1/admin/statistics']] as const)expect((await app.inject({method,url,headers:as(owner),payload:method==='GET'?undefined:crash()})).statusCode).toBe(404);
  expect((await app.inject({url:'/api/v1/me',headers:as(other)})).json()).toEqual(other);
  expect((await app.inject({method:'PUT',url:'/api/v1/me',headers:as(other),payload:{name:'Renamed'}})).statusCode).toBe(200);
  expect((await app.inject({method:'POST',url:'/api/v1/feedback',headers:as(other),payload:{submission:'00000000-0000-4000-8000-000000000001',kind:'idea',text:'More'}})).statusCode).toBe(201);
  const made=await app.inject({method:'POST',url:'/api/v1/trips',headers:as(owner),payload:{name:'Coast',start:'2026-10-01',end:'2026-10-03'}});expect(made.statusCode).toBe(201);
  expect((await app.inject({method:'DELETE',url:`/api/v1/trips/${made.json().id}`,headers:as(owner)})).statusCode).toBe(200);
  previous.disk.prune();expect(tables(previous.db)).toEqual(before);await previous.close();
  const again=await onDisk(data);
  try{
   expect(tables(again.db)).toEqual(before);await send(again.app);expect((await list(again.app)).crashes).toMatchObject([{count:2}]);
   expect((await again.app.inject({url:'/api/v1/me',headers:as(other)})).json()).toMatchObject({statistics:true});
  }finally{await again.close();}
 });
 it('is upgraded with everything it has, and nobody has answered yet',async()=>{
  const data=join(work,'upgrade'),before=await onDisk(data,{},old.createApp,old.Store),{app}=before;
  const made=(await app.inject({method:'POST',url:'/api/v1/trips',headers:as(owner),payload:{name:'Coast',start:'2026-10-01',end:'2026-10-03'}})).json();
  const report={submission:'00000000-0000-4000-8000-000000000001',kind:'idea',text:'More'};expect((await app.inject({method:'POST',url:'/api/v1/feedback',headers:as(other),payload:report})).statusCode).toBe(201);
  // The helper makes new sessions for each server.
  const names=(before.db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name<>'sessions' ORDER BY name").all() as {name:string}[]).map(x=>x.name);
  const all=(db:DatabaseSync)=>names.map(name=>[name,db.prepare('SELECT sql FROM sqlite_schema WHERE name=?').get(name),db.prepare(`SELECT * FROM ${name}`).all()]);
  const had=all(before.db);await before.close();
  for(const name of ['client_crashes','statistic_counts','window_counts','statistic_answers'])expect(names).not.toContain(name);
  const server=await onDisk(data);
  try{
   expect(all(server.db)).toEqual(had);expect(tables(server.db)).toEqual([[],[],[],[]]);
   expect((await server.app.inject({url:'/api/v1/me',headers:as(other)})).json()).toEqual(other);expect((await sendDay(server.app)).statusCode).toBe(403);
   expect((await server.app.inject({url:`/api/v1/trips/${made.id}`,headers:as(owner)})).statusCode).toBe(200);
   expect((await server.app.inject({method:'PUT',url:'/api/v1/me/statistics',headers:as(other),payload:{statistics:true}})).statusCode).toBe(200);expect((await sendDay(server.app)).statusCode).toBe(204);
  }finally{await server.close();}
 });
 it('reads the new tables in its review of memberships',async()=>{
  const data=join(work,'review'),server=await filled(data);await server.close();
  const review=spawnSync(process.execPath,[join(work,'old/scripts/review-memberships.ts'),'--db',join(data,databaseName),'--inventory',join(work,'review.json')],{encoding:'utf8'});
  expect(review.status,review.stderr).toBe(0);
 });
 it.skipIf(noFlock)('makes and restores backups with them',async()=>{
  const data=join(work,'more'),server=await filled(data);
  try{
   const ours=await createBackup(data,join(work,'backups')),theirs=await old.createBackup(data,join(work,'old-backups'));
   await old.restoreBackup(ours,join(work,'from-ours'),data);await restoreBackup(theirs,join(work,'from-theirs'),data);
   for(const folder of ['from-ours','from-theirs']){const copy=new DatabaseSync(join(work,folder,databaseName));try{expect(tables(copy)).toEqual(tables(server.db));}finally{copy.close();}}
  }finally{await server.close();}
 });
});
it('is stored when the server stops, also while somebody keeps an unused connection open',async()=>{
 const app=await run();await app.listen({port:0,host:'127.0.0.1'});
 const unused=connect((app.server.address() as AddressInfo).port,'127.0.0.1');await once(unused,'connect');
 await send(app);let stopped=false;const stop=app.close().then(()=>{stopped=true;});
 try{await vi.waitFor(()=>expect(count()).toBe(1));expect(stopped).toBe(false);}finally{unused.destroy();await stop;}
});
