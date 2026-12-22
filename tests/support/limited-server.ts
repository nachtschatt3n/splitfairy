import {readFileSync} from 'node:fs';
/** The real server in a process of its own, with the heap that Node chooses in the production container of 512 MB.
 *  Run as a program it is that server: it says where it listens and answers any message with its peak memory. */
import {fork} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {request as httpRequest,type ClientRequest} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import type {Trip} from '../../packages/domain/src/model.js';

/** The image's settings for glibc, which decide how much freed memory the server keeps on Linux. */
const allocator=Object.fromEntries([...readFileSync(new URL('../../Dockerfile',import.meta.url),'utf8').matchAll(/\b(MALLOC_\w+)=(\d+)/g)].map(([,name,value])=>[name,value]));
if(!Object.keys(allocator).length)throw new Error('No allocator settings in the Dockerfile');

export type Member={trip:string;token:string};
const file=fileURLToPath(import.meta.url);
/** `members` accounts with a trip of their own, all with these `people` in one family. */
export async function limitedServer(members=1,people:Trip['people']=[]){
 const dir=await mkdtemp(join(tmpdir(),'splitfairy-limited-'));let errors='';
 const child=fork(file,[dir,String(members),JSON.stringify(people)],{execArgv:['--max-old-space-size=256','--max-semi-space-size=8','--import','tsx'],env:{...process.env,...allocator,MallocLargeCache:'0'},silent:true});
 child.stderr!.on('data',part=>{errors+=part;});
 const next=()=>new Promise<any>((resolve,reject)=>{
  const died=()=>reject(new Error('The server died: '+errors.split('\n').find(line=>/FATAL|Error/.test(line))));
  if(child.exitCode!==null||child.signalCode)return died();
  child.once('exit',died).once('message',message=>{child.off('exit',died);resolve(message);});
 });
 const {port,accounts}=await next() as {port:number;accounts:Member[]};
 const open=(path:string,length:number,member?:Member,method='POST'):ClientRequest=>httpRequest({port,host:'127.0.0.1',method,path,agent:false,
  headers:{'content-type':'application/json',accept:'application/json, text/event-stream','content-length':length,...(member?{authorization:member.token}:{})}}).on('error',()=>{});
 const answered=(call:ClientRequest)=>new Promise<{status:number;text:string}>((resolve,reject)=>{
  call.on('response',response=>{const parts:Buffer[]=[];response.on('data',part=>parts.push(part)).on('end',()=>resolve({status:response.statusCode!,text:Buffer.concat(parts).toString()})).on('error',reject);}).on('error',reject);
 });
 return {accounts,open,answered,
  post:(path:string,body:string|Buffer,member?:Member)=>answered(open(path,Buffer.byteLength(body),member).end(body)),
  get:(path:string,member:Member)=>answered(open(path,0,member,'GET').end()),
  /** Peak memory of the server so far, in MB. Fails if it is gone. */
  peak:async()=>{const answer=next();child.send('peak',()=>{});return await answer as number;},
  stop:async()=>{if(child.exitCode===null&&!child.signalCode){const gone=new Promise(r=>child.once('exit',r));child.kill('SIGKILL');await gone;}await rm(dir,{recursive:true,force:true});}};
}

if(process.argv[1]===file){
 const [dir,members,people]=process.argv.slice(2),{createApp}=await import('../../apps/server/src/app.js'),{Store}=await import('../../apps/server/src/store.js');
 const store=new Store(new DatabaseSync(join(dir,'splitfairy.sqlite')));
 const app=await createApp({store,adminEmail:'m0@example.com',secret:'a very long integration test secret',sendMail:async()=>{},dataDir:dir,startWorker:false});
 const accounts=Array.from({length:Number(members)},(_,i)=>{
  const user={id:'m'+i,email:`m${i}@example.com`,name:'Member',admin:true};store.addUser(user);
  const trip=store.createTrip(user,'Lake week','2026-10-01','2026-10-08');
  trip.families=[{id:'cedar',name:'Cedar',version:1}];trip.people=JSON.parse(people);
  store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),trip.id);
  return {trip:trip.id,token:'Bearer '+store.createAccessToken(user,'test').token};
 });
 await app.listen({port:0,host:'127.0.0.1'});
 process.on('message',async()=>{
  // On Linux maxRSS can carry over from the parent process; VmHWM starts at zero with this one.
  const own=process.platform==='linux'?(await readFile('/proc/self/status','utf8')).match(/VmHWM:\s*(\d+)/)?.[1]:undefined;
  process.send!(Math.round(Number(own??process.resourceUsage().maxRSS)/1024));
 }).on('disconnect',()=>process.exit());
 process.send!({port:(app.server.address() as {port:number}).port,accounts});
}
