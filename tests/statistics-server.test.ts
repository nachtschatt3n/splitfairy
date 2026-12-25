import {once} from 'node:events';
import {request as httpRequest} from 'node:http';
import type {AddressInfo} from 'node:net';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {weekOf} from '../apps/server/src/monitoring.js';
import {FUNCTIONS,PAGES,START_STEPS,STATISTICS_LIMITS,type DayReport,type StatisticsList} from '../packages/domain/src/monitoring.js';
import {addSession,cookie,oneTrip,other,owner,shown,start,store,type App} from './support/one-trip.js';

const DAY=86_400_000,WINDOW={width:390,height:660,ratio:3,device:'phone'} as const;
const USED:DayReport={pages:{today:4,expenses:2},functions:{expenseAdded:2},starts:{under1s:3},...WINDOW,browser:'safari',system:'ios',language:'de',installed:true};
/** What the overview says after USED came in once. */
const LISTED={page:[{name:'today',count:4},{name:'expenses',count:2}],function:[{name:'expenseAdded',count:2}],start:[{name:'under1s',count:3}],
 browser:[{name:'safari',count:1}],system:[{name:'ios',count:1}],language:[{name:'de',count:1}],installed:[{name:'app',count:1}]};
const NOTHING={counts:{page:[],function:[],start:[],browser:[],system:[],language:[],installed:[]},windows:[],windowsTotal:0};
const as=(user:{id:string},more:Record<string,string>={})=>({cookie:cookie(user),...more});
const send=(app:App,user:{id:string}|null=other,body:object=USED,more:Record<string,string>={})=>app.inject({method:'POST',url:'/api/v1/statistics',headers:{...(user?as(user):{}),...more},payload:body});
const answer=(app:App,user:{id:string},body:object,more:Record<string,string>={})=>app.inject({method:'PUT',url:'/api/v1/me/statistics',headers:as(user,more),payload:body});
const list=async(app:App)=>{const read=await app.inject({url:'/api/v1/admin/statistics',headers:as(owner)});expect(read.statusCode).toBe(200);return read.json() as StatisticsList;};
const counts=()=>store.db.prepare('SELECT * FROM statistic_counts ORDER BY week,kind,name').all();
const windows=()=>store.db.prepare('SELECT * FROM window_counts ORDER BY week,width,ratio').all();
const person=(id:string)=>{const user={id,admin:false,name:'P',email:`${id}@example.invalid`};store.addUser(user);addSession(user);store.setStatistics(id,true);return user;};
function listen(app:App){
 const lines:string[]=[],stream=Object.getOwnPropertySymbols(app.log).find(s=>s.description==='pino.stream')!;
 (app.log as any)[stream]={write:(line:string)=>{lines.push(line);}};return lines;
}
oneTrip();
afterEach(()=>{vi.useRealTimers();});

describe('the question',()=>{
 it('is open until it is answered, for the account on every device, and can be answered anew',async()=>{
  const app=await start(),me=async(user:{id:string})=>(await app.inject({url:'/api/v1/me',headers:as(user)})).json();
  expect(await me(other)).toEqual(other);
  for(const statistics of [false,true,false]){const saved=await answer(app,other,{statistics});expect(saved.statusCode).toBe(200);expect(saved.json()).toEqual({...other,statistics});expect(await me(other)).toEqual({...other,statistics});}
  expect(await me(owner)).toEqual(owner);
 });
 it('takes a plain yes or no from a browser session of the right account',async()=>{
  const app=await start(),token=`Bearer ${store.createAccessToken(other,'t').token}`;
  for(const body of [{},{statistics:'yes'},{statistics:null},{statistics:1},{yes:true},{statistics:true,user:owner.id}])expect((await answer(app,other,body)).statusCode).toBe(400);
  for(const headers of [{},{authorization:token},as(other,{'x-splitfairy-account':owner.id})])expect((await app.inject({method:'PUT',url:'/api/v1/me/statistics',headers,payload:{statistics:true}})).statusCode).toBe(401);
  expect((await answer(app,other,{statistics:true},{origin:'https://elsewhere.invalid'})).statusCode).toBe(403);
  expect((await answer(app,other,{statistics:true,more:'x'.repeat(STATISTICS_LIMITS.body)})).statusCode).toBe(413);
  expect(store.db.prepare('SELECT * FROM statistic_answers').all()).toEqual([]);
 });
});

describe('a day of use',()=>{
 it('is refused without a yes, after a no, without a session and with a token',async()=>{
  const app=await start(),refused=async()=>{const sent=await send(app);expect(sent.statusCode).toBe(403);expect(sent.json().code).toBe('STATISTICS_NOT_ALLOWED');for(const text of shown(403,sent.json()))expect(text).not.toBe('?');};
  await refused();await answer(app,other,{statistics:false});await refused();await answer(app,owner,{statistics:true});await refused();
  expect((await send(app,null)).statusCode).toBe(401);
  await answer(app,other,{statistics:true});
  expect((await send(app,null,USED,{authorization:`Bearer ${store.createAccessToken(other,'t').token}`})).statusCode).toBe(401);
  expect((await send(app,other,USED,{'x-splitfairy-account':owner.id})).statusCode).toBe(401);expect((await send(app,other,USED,{origin:'https://elsewhere.invalid'})).statusCode).toBe(403);
  expect(await list(app)).toEqual(NOTHING);
  expect((await send(app,other,USED,{'x-splitfairy-account':other.id})).statusCode).toBe(204);
  await answer(app,other,{statistics:false});await refused();expect(await list(app)).toEqual({counts:LISTED,windows:[{...WINDOW,days:1}],windowsTotal:1});
 });
 it('is refused when the answer turns to no while it is still coming in',async()=>{
  const app=await start();await answer(app,other,{statistics:true});await app.listen({port:0,host:'127.0.0.1'});
  const text=JSON.stringify(USED),sent=httpRequest({port:(app.server.address() as AddressInfo).port,host:'127.0.0.1',method:'POST',path:'/api/v1/statistics',agent:false,headers:{...as(other),'content-type':'application/json','content-length':text.length}});
  const answered=once(sent,'response');sent.write(text.slice(0,5));
  await new Promise(done=>setTimeout(done,150));await answer(app,other,{statistics:false});sent.end(text.slice(5));
  const [reply]=await answered;reply.resume();expect(reply.statusCode).toBe(403);expect(await list(app)).toEqual(NOTHING);
 });
 it('is stored as separate numbers for the week, without an account, a time or a line in the log',async()=>{
  vi.useFakeTimers({toFake:['Date'],now:Date.UTC(2026,11,27,23,59)});
  const app=await start({logLevel:'trace'}),lines=listen(app);
  for(const user of [owner,other]){await answer(app,user,{statistics:true});expect((await send(app,user)).body).toBe('');}
  expect([...counts(),...windows()]).toEqual([]);await list(app);
  const week='2026-12-21',row=(kind:string,name:string,count:number)=>({week,kind,name,count});
  expect(counts()).toEqual([row('browser','safari',2),row('function','expenseAdded',4),row('installed','app',2),row('language','de',2),row('page','expenses',4),row('page','today',8),row('start','under1s',6),row('system','ios',2)]);
  expect(windows()).toEqual([{week,...WINDOW,count:2}]);
  vi.setSystemTime(Date.UTC(2026,11,28));await send(app);await send(app,other,{...USED,ratio:1.25,installed:false,language:'en',pages:{account:1,expenses:9}});
  const {counts:all,windows:sizes,windowsTotal}=await list(app);
  expect([sizes,windowsTotal]).toEqual([[{...WINDOW,days:3},{...WINDOW,ratio:1.25,days:1}],2]);
  expect(all).toMatchObject({page:[{name:'expenses',count:15},{name:'today',count:12},{name:'account',count:1}],installed:[{name:'app',count:3},{name:'tab',count:1}],language:[{name:'de',count:3},{name:'en',count:1}]});
  expect(windows()).toMatchObject([{week,count:2},{week:'2026-12-28',ratio:1.25},{week:'2026-12-28',count:1}]);expect(counts()).toContainEqual({week:'2026-12-28',kind:'page',name:'today',count:4});
  expect(lines).toEqual([]);
 });
 it('is refused as a whole outside the limits and lists, and a count cannot be made up beyond the limit',async()=>{
  const app=await start(),people=[other];store.setStatistics(other.id,true);let sent=0;
  const refused:[object|string,number][]=[
   ...[{width:190},{height:8010},{width:393},{ratio:2.6},{device:'other'},{browser:'Zebrafish'},{system:'plan9'},{language:'fr'},{installed:'yes'},{account:other.id},{day:'2026-12-25'},{trip:'t'},
    {pages:{signIn:1}},{pages:{reports:1}},{pages:{other:1}},{pages:{Zebrafish:1}},{pages:['today']},{functions:{wiseLinkAdded:1}},{functions:{other:1}},{starts:{'0.8':1}},{functions:{constructor:1}},
    {pages:{today:STATISTICS_LIMITS.perEntry+1}},{pages:{today:0}},{pages:{today:-1}},{pages:{today:1.5}},{pages:{today:'4'}},{pages:{},functions:{},starts:{}}].map((more):[object,number]=>[{...USED,...more},400]),
   ...Object.keys(USED).map((field):[object,number]=>[{...USED,[field]:undefined},400]),
   [[],400],['{',400],['null',400],[JSON.stringify(USED).replace('"today":4','"__proto__":{"today":4}'),400],[{...USED,more:'x'.repeat(STATISTICS_LIMITS.body)},413]];
  for(const [body,status] of refused){
   // Refused ones count for the limit too, so others have to send the rest.
   if(sent++%STATISTICS_LIMITS.perDay===0)people.unshift(person(`p${sent}`));
   expect((await app.inject({method:'POST',url:'/api/v1/statistics',headers:as(people[0],{'content-type':'application/json'}),payload:typeof body==='string'?body:JSON.stringify(body)})).statusCode,JSON.stringify(body)).toBe(status);
  }
  expect(await list(app)).toEqual(NOTHING);
 });
 it('is taken at its largest, and what a page was opened adds up',async()=>{
  const app=await start(),most=<T extends string>(names:readonly T[])=>Object.fromEntries(names.map(name=>[name,STATISTICS_LIMITS.perEntry]));
  await answer(app,other,{statistics:true});const largest={...USED,width:8000,height:8000,pages:most(PAGES),functions:most(FUNCTIONS),starts:most(START_STEPS)};
  for(let i=0;i<2;i++)expect((await send(app,other,largest)).statusCode).toBe(204);
  const {counts:all}=await list(app);
  // Equal ones come in the order of the list, so the order says nothing about who sent what.
  expect(all.page).toEqual(PAGES.map(name=>({name,count:2*STATISTICS_LIMITS.perEntry})));expect(all.function.map(x=>x.name)).toEqual(FUNCTIONS);expect(all.start.map(x=>x.name)).toEqual(START_STEPS);
 });
 it('is taken ten times in 24 hours from an account, refused ones and all its devices included',async()=>{
  const app=await start();for(const user of [owner,other])await answer(app,user,{statistics:true});
  expect((await send(app,other,{})).statusCode).toBe(400);
  for(let i=1;i<STATISTICS_LIMITS.perDay;i++)expect((await app.inject({method:'POST',url:'/api/v1/statistics',remoteAddress:`192.0.2.${i}`,headers:as(other,{'user-agent':`d${i}`}),payload:USED})).statusCode).toBe(204);
  expect((await send(app)).statusCode).toBe(429);await answer(app,other,{statistics:false});await answer(app,other,{statistics:true});expect((await send(app)).statusCode).toBe(429);
  expect((await send(app,owner)).statusCode).toBe(204);expect((await list(app)).windows).toEqual([{...WINDOW,days:STATISTICS_LIMITS.perDay}]);
 });
 it('is not held against somebody who has not said yes',async()=>{
  const app=await start();for(let i=0;i<STATISTICS_LIMITS.perDay+5;i++)expect((await send(app)).statusCode).toBe(403);
  await answer(app,other,{statistics:true});expect((await send(app)).statusCode).toBe(204);
 });
 it('has no more than 300 windows in a week, whoever sends them, and what is there goes on counting',async()=>{
  const app=await start();let sent=0,refused=0;
  for(let p=0;p<33;p++){
   const user=person(`p${p}`);
   for(let i=0;i<=STATISTICS_LIMITS.perDay;i++){const {statusCode}=await send(app,user,{...USED,width:200+10*sent});if(statusCode===429)refused++;else{expect(statusCode).toBe(204);sent++;}}
   if(sent%90===0)await list(app);
  }
  expect([sent,refused]).toEqual([330,33]);const full=await list(app);expect(full.windowsTotal).toBe(STATISTICS_LIMITS.windowsPerWeek);expect(full.windows).toHaveLength(200);
  // The other counts of a day go on, also when its window has no room.
  expect(full.counts.browser).toEqual([{name:'safari',count:330}]);expect(counts()).toHaveLength(8);
  await answer(app,other,{statistics:true});await send(app,other,{...USED,width:200});await send(app,other,{...USED,width:7000});
  const {windows:sizes,windowsTotal}=await list(app);expect(windowsTotal).toBe(STATISTICS_LIMITS.windowsPerWeek);expect(sizes[0]).toMatchObject({width:200,days:2});
 });
});

describe('writing',()=>{
 it('is gone after 90 days',async()=>{
  const old=weekOf(Date.now()-98*DAY),kept=weekOf(Date.now()-82*DAY);
  for(const week of [old,kept]){store.countStatistic(week,'page','today',1);store.countWindow(week,WINDOW,1);}
  await list(await start());expect(counts()).toMatchObject([{week:kept}]);expect(windows()).toMatchObject([{week:kept}]);
 });
 it('waits for the end of a backup and happens when the server stops',async()=>{
  let busy:Promise<void>|undefined=Promise.resolve();const app=await start({backup:()=>busy});await answer(app,other,{statistics:true});
  await send(app);expect(await list(app)).toEqual(NOTHING);busy=undefined;expect((await list(app)).counts).toEqual(LISTED);
  await send(app);await app.close();expect(windows()).toMatchObject([{count:2}]);expect(counts()).toContainEqual(expect.objectContaining({name:'today',count:8}));
 });
 it('comes every few minutes by itself',async()=>{
  vi.useFakeTimers({toFake:['setInterval','clearInterval']});
  const app=await start({startWorker:true});await answer(app,other,{statistics:true});await send(app);expect(windows()).toEqual([]);
  vi.advanceTimersByTime(5*60_000);await vi.waitFor(()=>expect(windows()).toHaveLength(1));
 });
 it('is tried again after it failed, with everything once',async()=>{
  const app=await start({logLevel:'trace'}),lines=listen(app);await answer(app,other,{statistics:true});await send(app);
  const exec=store.db.exec.bind(store.db),broken=vi.spyOn(store.db,'exec').mockImplementation(sql=>{if(sql==='COMMIT')throw new Error('SQLITE_BUSY');return exec(sql);});
  expect(await list(app)).toEqual(NOTHING);broken.mockRestore();expect(lines).toEqual([expect.stringContaining('crash reports and usage statistics not written, trying again')]);
  for(let i=0;i<2;i++)expect(await list(app)).toEqual({counts:LISTED,windows:[{...WINDOW,days:1}],windowsTotal:1});
 });
});

it('counts weeks from Monday in UTC',()=>{
 for(const [day,week] of [['2026-12-25T10:00:00Z','2026-12-21'],['2026-12-27T23:59:59Z','2026-12-21'],['2026-12-28T00:00:00Z','2026-12-28'],['2027-01-01T00:00:00Z','2026-12-28']])expect(weekOf(Date.parse(day))).toBe(week);
});
describe('the overview',()=>{
 it('is for the administrator with a browser session alone',async()=>{
  const app=await start(),get=(headers:Record<string,string>)=>app.inject({url:'/api/v1/admin/statistics',headers});
  await answer(app,other,{statistics:true});await send(app);
  for(const headers of [{},{authorization:`Bearer ${store.createAccessToken(owner,'t').token}`},as(owner,{'x-splitfairy-account':other.id})] as Record<string,string>[]){const read=await get(headers);expect(read.statusCode).toBe(401);expect(read.body).not.toContain('today');}
  const read=await get(as(other));expect(read.statusCode).toBe(403);expect(read.body).not.toContain('today');expect((await get(as(owner))).statusCode).toBe(200);
 });
 it('leaves out what a newer version counted',async()=>{
  const week=weekOf(Date.now()),add=store.db.prepare('INSERT INTO statistic_counts VALUES(?,?,?,5)');
  for(const [kind,name] of [['page','hologram'],['mood','happy'],['constructor','x'],['browser','safari']])add.run(week,kind,name);
  expect(await list(await start())).toEqual({...NOTHING,counts:{...NOTHING.counts,browser:[{name:'safari',count:5}]}});
 });
});
