import type {FastifyInstance,FastifyRequest} from 'fastify';
import {randomUUID} from 'node:crypto';
import {CodedError} from '../../../packages/domain/src/errors.js';
import type {User} from '../../../packages/domain/src/model.js';
import {CRASH_LIMITS,crashSchema,screensAnswerSchema,SIZE_LIMITS,sizeSchema,type Crash,type CrashInput,type CrashList,type SizeCount,type SizeInput,type SizeList} from '../../../packages/domain/src/monitoring.js';
import {places,REPORT_LIMITS} from '../../../packages/domain/src/reports.js';
import type {ShippedApp} from './source-lines.js';
import {AccessError,type Store} from './store.js';

// Crash reports and screen sizes (docs/architecture/decisions/018-feedback-and-monitoring.md). Neither is stored with an account.
// Anyone can send a crash, so everything here is limited, and a change during a backup makes it start again, so both are
// collected in memory and written together.
const HOUR=3_600_000,DAY=24*HOUR,WRITE_MS=5*60_000;
const today=(now:number)=>Math.floor(now/DAY);
/** The Monday in UTC. The first day of the epoch was a Thursday. */
export const weekOf=(now:number)=>new Date((today(now)-(today(now)+3)%7)*DAY).toISOString().slice(0,10);

/** `known`: from the running build, and its first position leads to a line of the source. That is no proof, but the best there is. */
type Seen={report:CrashInput;known:boolean;count:number;first:number;last:number};
type Placed=Seen&{place:string};
type Made={all:number;unknown:number};
type Size=SizeInput&{week:string;count:number};
const keyOf=(...parts:unknown[])=>JSON.stringify(parts);
function collect<T extends Seen>(into:Map<string,T>,key:string,more:T){
 const had=into.get(key);
 into.set(key,had?{...more,known:had.known||more.known,count:had.count+more.count,first:Math.min(had.first,more.first),last:Math.max(had.last,more.last)}:more);
}

/** Writes everything in one step, or nothing. `before` is how many crashes were new today; the answer is the same after this. */
function write({db}:Store,crashes:Iterable<Placed>,sizes:Iterable<Size>,build:string|null,before:Made,now=Date.now()):Made{
 const count=(sql:string,...values:(string|number)[])=>(db.prepare(sql).get(...values) as {n:number}).n;
 db.exec('BEGIN IMMEDIATE');
 try{
  db.prepare('DELETE FROM client_crashes WHERE last<?').run(now-CRASH_LIMITS.days*DAY);
  db.prepare('DELETE FROM screen_counts WHERE week<?').run(new Date(now-SIZE_LIMITS.days*DAY).toISOString().slice(0,10));
  // After a restart the table is all that is left to count.
  const made={all:Math.max(before.all,count('SELECT count(*) n FROM client_crashes WHERE first>=?',today(now)*DAY)),
   unknown:Math.max(before.unknown,count('SELECT count(*) n FROM client_crashes WHERE known=0 AND first>=?',today(now)*DAY))};
  // A crash that may be invented takes no place that one of ours needs.
  for(const {report,known,count:times,first,last,place} of [...crashes].sort((a,b)=>Number(b.known)-Number(a.known))){
   const about=[JSON.stringify(report.at),report.screen,report.browser,report.system],flag=Number(known);
   if(db.prepare(`UPDATE client_crashes SET count=count+?,last=max(last,?),last_build=CASE WHEN known>? THEN last_build ELSE ? END,known=max(known,?),positions=?,screen=?,browser=?,system=? WHERE kind=? AND class=? AND place=?`)
    .run(times,last,flag,report.build,flag,...about,report.kind,report.class,place).changes)continue;
   if(made.all>=CRASH_LIMITS.newPerDay||!known&&made.unknown>=CRASH_LIMITS.unknownPerDay)continue;
   if(count('SELECT count(*) n FROM client_crashes')>=CRASH_LIMITS.rows&&!db.prepare(`DELETE FROM client_crashes WHERE id=(SELECT id FROM client_crashes WHERE known=0 OR (? AND last_build IS NOT ?)
     ORDER BY known,count>1,last LIMIT 1)`).run(flag,build).changes)continue;
   db.prepare(`INSERT INTO client_crashes(id,kind,class,place,known,count,first,last,first_build,last_build,positions,screen,browser,system) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(randomUUID(),report.kind,report.class,place,flag,times,first,last,report.build,report.build,...about);
   made.all++;if(!known)made.unknown++;
  }
  for(const {week,width,height,ratio,device,count:times} of sizes){
   const size=[week,width,height,ratio,device];
   if(db.prepare('UPDATE screen_counts SET count=count+? WHERE week=? AND width=? AND height=? AND ratio=? AND device=?').run(times,...size).changes)continue;
   if(count('SELECT count(*) n FROM screen_counts WHERE week=?',week)<SIZE_LIMITS.perWeek)db.prepare('INSERT INTO screen_counts(week,width,height,ratio,device,count) VALUES(?,?,?,?,?,?)').run(...size,times);
  }
  db.exec('COMMIT');return made;
 }catch(error){db.exec('ROLLBACK');throw error;}
}

type Row=Pick<Crash,'id'|'kind'|'class'|'count'|'screen'|'browser'|'system'>&{place:string;positions:string;first:number;last:number;first_build:string|null;last_build:string|null};
function listCrashes({db}:Store):CrashList{
 const rows=db.prepare('SELECT * FROM client_crashes ORDER BY last DESC,id LIMIT ?').all(REPORT_LIMITS.listed) as Row[];
 return {total:(db.prepare('SELECT count(*) n FROM client_crashes').get() as {n:number}).n,
  crashes:rows.map(row=>({id:row.id,kind:row.kind,class:row.class,place:row.place||null,count:row.count,firstAt:new Date(row.first).toISOString(),lastAt:new Date(row.last).toISOString(),
   firstBuild:row.first_build,lastBuild:row.last_build,at:places(JSON.parse(row.positions)),screen:row.screen,browser:row.browser,system:row.system}))};
}
function listSizes({db}:Store):SizeList{
 const sizes=db.prepare('SELECT width,height,ratio,device,sum(count) days FROM screen_counts GROUP BY width,height,ratio,device ORDER BY days DESC,width,height,ratio,device').all() as SizeCount[];
 return {sizes:sizes.slice(0,REPORT_LIMITS.listed).map(size=>({...size})),total:sizes.length};
}

export function registerMonitoring(app:FastifyInstance,{store,sessionUser,shipped,backup,timer}:{store:Store;/** Throws for anyone without a browser session. */sessionUser:(request:FastifyRequest)=>User;shipped:ShippedApp;
 /** The backup that is running, if any. */backup?:()=>Promise<unknown>|undefined;/** Off in tests. */timer:boolean}){
 let waiting=new Map<string,Seen>(),sizes=new Map<string,Size>(),made={day:0,all:0,unknown:0},cleaned=0;
 const placed=new Map<string,Placed>();
 // One after the other: what is being looked up must not be missed by whoever deletes it.
 let last:Promise<unknown>=Promise.resolve();
 const inTurn=<T>(work:()=>Promise<T>):Promise<T>=>{const run=last.then(work);last=run.catch(()=>{});return run;};

 /** Finds the source of what came in. Also possible while a backup runs, because it changes nothing. */
 async function locate(){
  const batch=[...waiting.values()];waiting=new Map();
  const lines=await shipped.lines(batch.flatMap(({known,report})=>known?report.at:[]));
  for(const entry of batch){
   let {report,known}=entry,place=report.at[0]??'';
   if(known){
    const at=report.at.filter(position=>lines.get(position)!==null);
    if(!at.length&&report.kind!=='screen')continue;
    report={...report,at};place=at.length?lines.get(at[0])??at[0]:'';known=at.length>0&&place!==at[0];
   }
   // Only now is it known what the line may say. One for each crash, however often it came, so nobody can flood the log.
   // app.log, not request.log: the line must not carry an ID of the request.
   app.log.warn({event:'client_crash',kind:report.kind,class:report.class,screen:report.screen,build:report.build,count:entry.count},'crash reported');
   collect(placed,keyOf(report.kind,report.class,place),{...entry,report,known,place});
  }
 }
 /** While a backup runs everything goes on waiting. A server that stops has stopped the backup too, and waits for its end. */
 const flush=(closing=false)=>inTurn(async()=>{
  await locate();
  if(closing)await backup?.()?.catch(()=>{});else if(backup?.())return;
  const now=Date.now();
  if(!placed.size&&!sizes.size&&(closing||now-cleaned<HOUR))return;
  try{
   made={day:today(now),...write(store,placed.values(),sizes.values(),shipped.build,made.day===today(now)?made:{all:0,unknown:0},now)};
   placed.clear();sizes=new Map();cleaned=now;
  }catch{app.log.warn('crash reports and screen sizes not written, trying again');}
 });
 void flush();
 if(timer){const every=setInterval(()=>void flush(),WRITE_MS);every.unref();app.addHook('onClose',async()=>clearInterval(every));}
 // First before the server waits for open connections, which may take longer than it is given, and then for what still came in.
 app.addHook('preClose',()=>flush(true));app.addHook('onClose',()=>flush(true));

 function take(report:CrashInput){
  const ours=shipped.build!==null&&report.build===shipped.build;
  if(ours){report={...report,at:report.at.filter(shipped.has)};if(!report.at.length&&report.kind!=='screen')return;}
  const known=ours&&report.at.length>0,key=keyOf(known,report.kind,report.class,report.at[0]),now=Date.now();
  // Invented ones cannot fill the room of the others.
  const full=[...waiting.values(),...placed.values()].filter(entry=>entry.known===known).length>=CRASH_LIMITS.rows;
  if(waiting.has(key)||!full)collect(waiting,key,{report,known,count:1,first:now,last:now});
 }
 // Public: the app can crash before sign-in. The older /api/v1/crash stays for tabs that still run an older app.
 app.post('/api/v1/crashes',{bodyLimit:CRASH_LIMITS.body,config:{rateLimit:{max:CRASH_LIMITS.perWindow,timeWindow:CRASH_LIMITS.windowMinutes*60_000}}},async(request,reply)=>{
  take(crashSchema.parse(request.body));return reply.status(204).send();
 });

 const person=async(request:FastifyRequest)=>{sessionUser(request);};
 app.put('/api/v1/me/screens',{bodyLimit:SIZE_LIMITS.body,onRequest:person},async request=>{
  const {screens}=screensAnswerSchema.parse(request.body),{id}=sessionUser(request);store.setScreens(id,screens);return store.userById(id);
 });
 const allowed=async(request:FastifyRequest)=>{if(sessionUser(request).screens!==true)throw Object.assign(new CodedError('SCREENS_NOT_ALLOWED'),{statusCode:403});};
 // The limiter counts in memory only.
 app.post('/api/v1/screens',{bodyLimit:SIZE_LIMITS.body,onRequest:allowed,config:{rateLimit:{max:SIZE_LIMITS.perDay,timeWindow:DAY,keyGenerator:request=>sessionUser(request).id}}},async(request,reply)=>{
  // The answer may have changed while the body came in.
  await allowed(request);
  const size=sizeSchema.parse(request.body),week=weekOf(Date.now()),key=keyOf(week,size.width,size.height,size.ratio,size.device),had=sizes.get(key);
  if(had||sizes.size<SIZE_LIMITS.perWeek)sizes.set(key,{...size,week,count:(had?.count??0)+1});
  return reply.status(204).send();
 });

 // Only the administrator, in the browser: no route here takes an access token, and there is no tool for assistants.
 const administrator=(request:FastifyRequest)=>{if(!sessionUser(request).admin)throw new AccessError();};
 app.get('/api/v1/admin/crashes',async request=>{administrator(request);await flush();administrator(request);return listCrashes(store);});
 app.get('/api/v1/admin/screens',async request=>{administrator(request);await flush();administrator(request);return listSizes(store);});
 app.delete('/api/v1/admin/crashes/:id',async request=>{
  administrator(request);
  return inTurn(async()=>{
   await locate();administrator(request);
   const {id}=request.params as {id:string},row=store.db.prepare('SELECT kind,class,place FROM client_crashes WHERE id=?').get(id) as {kind:string;class:string;place:string}|undefined;
   if(!row)throw Object.assign(new CodedError('CRASH_NOT_FOUND'),{statusCode:404});
   store.db.prepare('DELETE FROM client_crashes WHERE id=?').run(id);
   // What still waits belongs to the same crash, and would bring it back.
   placed.delete(keyOf(row.kind,row.class,row.place));return {ok:true};
  });
 });
}
