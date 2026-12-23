import {createHash} from 'node:crypto';
import {spawn,type ChildProcess} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {afterEach,beforeEach,expect,it} from 'vitest';
import {backupWatch,errorCode,failedReceipts,lastBackup} from '../apps/server/src/backup-schedule.js';
import {Store} from '../apps/server/src/store.js';

const HOUR=3_600_000,DAY=24*HOUR;
const start=Date.parse('2026-06-10T00:00:00.000Z');
const uuid='00000000-0000-4000-8000-000000000000';
let work:string,dataDir:string,root:string;
beforeEach(()=>{work=mkdtempSync(join(tmpdir(),'sf-monitor-'));dataDir=join(work,'data');root=join(dataDir,'backups');mkdirSync(root,{recursive:true});});
afterEach(()=>rmSync(work,{recursive:true,force:true}));
const snapshot=(at:number)=>mkdirSync(join(root,`${new Date(at).toISOString().replaceAll(':','')}-${uuid}`));
function watcher(){
 const lines:any[]=[];
 return {lines,check:backupWatch(dataDir,root,{error:(fields:object)=>{lines.push(fields);}})};
}

it('reads the newest published snapshot and ignores staging, foreign and future names',async()=>{
 expect(await lastBackup(root,start)).toBeNull();
 expect(await lastBackup(join(root,'absent'),start)).toBeNull();
 snapshot(start-30*HOUR);snapshot(start-5*HOUR);snapshot(start+HOUR);
 mkdirSync(join(root,`.incomplete-splitfairy-${uuid}`));mkdirSync(join(root,'notes'));
 writeFileSync(join(root,`${new Date(start-HOUR).toISOString().replaceAll(':','')}-${uuid}`),'a file is no snapshot');
 expect(await lastBackup(root,start)).toBe(start-5*HOUR);
 rmSync(root,{recursive:true});mkdirSync(join(root,'2026-06-08'),{recursive:true});
 expect(await lastBackup(root,start)).toBe(Date.parse('2026-06-08'));
});

it('reports an overdue backup once per crossing and once per day, also across restarts',async()=>{
 snapshot(start);
 const first=watcher();
 await first.check(start+26*HOUR);
 expect(first.lines).toEqual([]);
 await first.check(start+26*HOUR+1);
 expect(first.lines).toEqual([{event:'backup_overdue',lastBackup:'2026-06-10T00:00:00.000Z',ageHours:26}]);
 for(let minute=1;minute<=60;minute++)await first.check(start+26*HOUR+minute*60_000);
 expect(first.lines).toHaveLength(1);
 // A restarted server neither repeats the report within the day nor forgets the next one.
 const second=watcher();
 await second.check(start+50*HOUR);
 expect(second.lines).toEqual([]);
 await second.check(start+50*HOUR+1);
 expect(second.lines).toEqual([{event:'backup_overdue',lastBackup:'2026-06-10T00:00:00.000Z',ageHours:50}]);
 // A new backup ends the condition. The next crossing reports at once, also after a restart.
 snapshot(start+50*HOUR+2);
 await second.check(start+51*HOUR);
 expect(second.lines).toHaveLength(1);
 const third=watcher();
 await third.check(start+76*HOUR+3);
 expect(third.lines).toEqual([{event:'backup_overdue',lastBackup:new Date(start+50*HOUR+2).toISOString(),ageHours:26}]);
});

it('starts to count again when the clock was set back before the first snapshot',async()=>{
 const {lines,check}=watcher();
 await check(start+100*HOUR);
 await check(start);await check(start+26*HOUR);expect(lines).toEqual([]);
 await check(start+26*HOUR+1);expect(lines).toEqual([expect.objectContaining({event:'backup_overdue'})]);
});

it('gives a new installation 26 hours, and restarts do not extend them',async()=>{
 await watcher().check(start);
 await watcher().check(start+20*HOUR);
 const late=watcher();
 await late.check(start+26*HOUR);
 expect(late.lines).toEqual([]);
 await late.check(start+26*HOUR+1);
 expect(late.lines).toEqual([{event:'backup_overdue',lastBackup:null,ageHours:26}]);
});

it('reports at once when the snapshots of an old installation are gone',async()=>{
 snapshot(start);await watcher().check(start);
 rmSync(root,{recursive:true});
 const {lines,check}=watcher();
 await check(start+3*DAY);
 expect(lines).toEqual([{event:'backup_overdue',lastBackup:null,ageHours:72}]);
});

it('survives a damaged or unwritable state file without repeating itself every minute',async()=>{
 snapshot(start);
 writeFileSync(join(dataDir,'.backup-watch.json'),'{"since":');
 const damaged=watcher();
 await damaged.check(start+DAY*2);
 expect(damaged.lines.map(l=>l.event)).toEqual(['backup_overdue']);
 // A directory in its place cannot be read or written, whatever user runs the test.
 rmSync(join(dataDir,'.backup-watch.json'));mkdirSync(join(dataDir,'.backup-watch.json'));
 const {lines,check}=watcher();
 for(let minute=0;minute<5;minute++)await check(start+DAY*2+minute*60_000);
 expect(lines.map(l=>l.event).sort()).toEqual(['backup_overdue','backup_state_failed']);
});

it('reduces errors to a short code without their message',()=>{
 const error=(message:string,extra={})=>Object.assign(new Error(message),extra);
 expect(errorCode(error('Backup terminated with 3'))).toBe('Backup terminated with 3');
 expect(errorCode(error('Backup terminated with SIGKILL'))).toBe('Backup terminated with SIGKILL');
 expect(errorCode(error('550 alice@example.invalid refused',{code:'EENVELOPE'}))).toBe('EENVELOPE');
 expect(errorCode(error('Backup terminated with alice@example.invalid'))).toBe('Other');
 for(const value of [error('alice@example.invalid'),error('x',{code:'alice@example.invalid'}),error('x',{code:550}),null,undefined,'text'])expect(errorCode(value)).toBe('Other');
});

it('counts each new receipt failure once and leaves earlier ones alone',()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE trips(id TEXT PRIMARY KEY,data TEXT)');
 const save=(id:string,receipts?:object[])=>db.prepare('INSERT OR REPLACE INTO trips VALUES(?,?)').run(id,JSON.stringify({id,receipts}));
 save('old',[{id:'r',status:'failed',version:2}]);save('bare');
 const count=failedReceipts(db);
 expect(count()).toBe(0);
 save('a',[{id:'r',status:'failed',version:1},{id:'s',status:'failed',version:1},{id:'t',status:'review',version:1}]);
 expect(count()).toBe(2);expect(count()).toBe(0);
 // Retried: the same receipt failing again is another failure.
 save('a',[{id:'r',status:'processing',version:2},{id:'s',status:'failed',version:1}]);expect(count()).toBe(0);
 save('a',[{id:'r',status:'failed',version:3},{id:'s',status:'failed',version:1}]);expect(count()).toBe(1);
 db.close();
});

// The real server process. Its minute ticks are shortened and its clock is set to noon, so the test
// does not depend on the hour it runs at. The backup worker is a stand-in found through the working directory.
const noon=Date.parse('2026-06-10T10:00:00.000Z');
const preload='data:text/javascript,'+encodeURIComponent(`const every=setInterval,Real=Date,shift=${noon}-Real.now();
globalThis.setInterval=(f,ms,...a)=>every(f,ms>=5000&&ms<=60000?100:ms,...a);
globalThis.Date=class extends Real{constructor(...a){if(a.length)super(...a);else super(Real.now()+shift);}static now(){return Real.now()+shift;}};`);
const children:ChildProcess[]=[];
afterEach(()=>{for(const child of children.splice(0))child.kill('SIGKILL');});
const address='alice@example.invalid';
function serve(worker:string){
 mkdirSync(join(work,'dist/server/scripts'),{recursive:true});writeFileSync(join(work,'dist/server/scripts/backup.js'),worker);
 const child=spawn(process.execPath,['--import',preload,'--import',pathToFileURL(resolve('node_modules/tsx/dist/loader.mjs')).href,resolve('apps/server/src/index.ts')],{cwd:work,stdio:['ignore','pipe','pipe'],env:{
  ADMIN_EMAIL:address,AUTH_SECRET:'synthetic monitoring test configuration',DATA_DIR:dataDir,PORT:'0',SMTP_HOST:'127.0.0.1',SMTP_PORT:'1',OLLAMA_URL:'http://127.0.0.1:1',
 }});
 children.push(child);
 let output='',errors='';child.stdout!.on('data',d=>{output+=d;});child.stderr!.on('data',d=>{errors+=d;});
 const lines=()=>output.split('\n').slice(0,-1).filter(l=>l.startsWith('{')).map(l=>JSON.parse(l));
 const events=(name:string)=>lines().filter(l=>l.event===name);
 const until=async(what:string,ready:()=>unknown)=>{
  const end=Date.now()+30_000;
  while(!ready()){if(Date.now()>end)throw new Error(`No ${what} in: ${output}${errors}`);await new Promise(r=>setTimeout(r,50));}
 };
 return {events,until,output:()=>output,
  async url(){let found:string|undefined;await until('listening address',()=>found=output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]);return found!;},
  async stop(){const closed=new Promise<number|null>(r=>child.once('close',r));child.kill('SIGTERM');return closed;}};
}

it('the running server reports failed, overdue, successful and interrupted backups and stays ready',{timeout:150_000},async()=>{
 snapshot(noon-3*DAY);
 const failing=serve('process.exit(3)');
 const url=await failing.url();
 await failing.until('failed backup',()=>failing.events('backup_failed').length);
 await failing.until('overdue report',()=>failing.events('backup_overdue').length);
 expect(failing.events('backup_failed')[0]).toMatchObject({level:50,reason:'Backup terminated with 3',msg:'backup failed'});
 expect(failing.events('backup_overdue')[0]).toMatchObject({level:50,lastBackup:new Date(noon-3*DAY).toISOString(),ageHours:72});
 const ready=await fetch(url+'/readyz');
 expect(ready.status).toBe(200);expect(await ready.json()).toEqual({ok:true});
 await new Promise(r=>setTimeout(r,500));
 expect(failing.events('backup_failed')).toHaveLength(1);
 expect(failing.events('backup_overdue')).toHaveLength(1);
 expect(await failing.stop()).toBe(0);

 const name=`${new Date(noon).toISOString().replaceAll(':','')}-${uuid}`;
 const working=serve(`require('node:fs').mkdirSync(${JSON.stringify(join(root,name))})`);
 await working.until('successful backup',()=>working.events('backup_succeeded').length);
 expect(working.events('backup_succeeded')[0]).toMatchObject({level:30,day:'2026-06-10',msg:'daily backup completed'});
 expect(readFileSync(join(dataDir,'.last-backup-day'),'utf8')).toBe('2026-06-10');
 expect(await working.stop()).toBe(0);
 expect(working.events('backup_overdue')).toEqual([]);

 rmSync(join(dataDir,'.last-backup-day'));
 const marker=join(work,'started');
 const hanging=serve(`require('node:fs').writeFileSync(${JSON.stringify(marker)},'');setInterval(()=>{},1000)`);
 await hanging.until('running backup',()=>existsSync(marker));
 expect(await hanging.stop()).toBe(0);
 expect(hanging.events('backup_interrupted')).toHaveLength(1);
 expect(hanging.events('backup_failed')).toEqual([]);
});

it('the running server reports receipt and mail failures without trip data',{timeout:90_000},async()=>{
 const server=serve('');
 const url=await server.url();
 await server.until('start',()=>server.output().includes('Splitfairy started'));
 const db=new DatabaseSync(join(dataDir,'splitfairy.sqlite'));db.exec('PRAGMA busy_timeout=5000');
 const store=new Store(db),user=store.userByEmail(address)??{id:'owner',admin:true,name:'Owner',email:address};
 if(!store.userByEmail(address))store.addUser(user);
 const trip=store.createTrip(user,'Synthetic secret trip','2026-06-01','2026-06-03');
 // No image is stored for this receipt, so reading it fails.
 const row=JSON.parse((db.prepare('SELECT data FROM trips WHERE id=?').get(trip.id) as {data:string}).data);
 row.receipts=[{id:'synthetic-receipt',status:'queued',version:1,pages:1,createdAt:new Date(noon).toISOString()}];
 db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(row),trip.id);
 db.close();
 await server.until('receipt failure',()=>server.events('receipt_failed').length);
 expect(server.events('receipt_failed')[0]).toMatchObject({level:40,count:1});
 const response=await fetch(url+'/api/v1/auth/request',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:address})});
 // The person is told nothing, because the answer would show that the address has access. The log has it.
 expect(response.status).toBe(200);
 await server.until('mail failure',()=>server.events('mail_failed').length);
 expect(server.events('mail_failed')).toHaveLength(1);
 expect(server.events('mail_failed')[0]).toMatchObject({level:40,reason:'ESOCKET'});
 expect(await server.stop()).toBe(0);
 expect(server.events('receipt_failed')).toHaveLength(1);
 for(const secret of [address,trip.id,'synthetic-receipt','Synthetic secret trip'])expect(server.output()).not.toContain(secret);
});

it('stops at once and closes the database while an app has a trip open',{timeout:90_000},async()=>{
 const store=new Store(new DatabaseSync(join(dataDir,'splitfairy.sqlite'))),user={id:'u',email:address,name:'Alice',admin:true};
 store.addUser(user);const {id}=store.createTrip(user,'Lake','2026-06-01','2026-06-08');
 store.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update('synthetic').digest('hex'),'u',noon+DAY);store.db.close();
 const server=serve(''),url=await server.url();
 const live=await Promise.all([1,2].map(()=>fetch(`${url}/api/v1/trips/${id}/events`,{headers:{cookie:'splitfairy_session=synthetic'}})));
 const readers=live.map(r=>r.body!.getReader());for(const r of readers)expect(new TextDecoder().decode((await r.read()).value)).toContain('retry');
 expect(existsSync(join(dataDir,'splitfairy.sqlite-wal'))).toBe(true);
 const asked=Date.now();
 expect(await server.stop()).toBe(0);
 // The process gives up by itself after 15 seconds, with exit code 1.
 expect(Date.now()-asked).toBeLessThan(12_000);
 for(const r of readers)expect((await r.read()).done).toBe(true);
 // SQLite removes this file when the last connection is closed properly.
 expect(existsSync(join(dataDir,'splitfairy.sqlite-wal'))).toBe(false);
});
