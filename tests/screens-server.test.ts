import {once} from 'node:events';
import {request as httpRequest} from 'node:http';
import type {AddressInfo} from 'node:net';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {weekOf} from '../apps/server/src/monitoring.js';
import {SIZE_LIMITS,type SizeList} from '../packages/domain/src/monitoring.js';
import {addSession,cookie,oneTrip,other,owner,start,store,type App} from './support/one-trip.js';

const DAY=86_400_000,SIZE={width:390,height:660,ratio:3,device:'phone'};
const as=(user:{id:string},more:Record<string,string>={})=>({cookie:cookie(user),...more});
const send=(app:App,user:{id:string}|null=other,body:object=SIZE,more:Record<string,string>={})=>app.inject({method:'POST',url:'/api/v1/screens',headers:{...(user?as(user):{}),...more},payload:body});
const answer=(app:App,user:{id:string},body:object,more:Record<string,string>={})=>app.inject({method:'PUT',url:'/api/v1/me/screens',headers:as(user,more),payload:body});
const list=async(app:App)=>{const read=await app.inject({url:'/api/v1/admin/screens',headers:as(owner)});expect(read.statusCode).toBe(200);return read.json() as SizeList;};
const rows=()=>store.db.prepare('SELECT * FROM screen_counts ORDER BY week').all();
oneTrip();
afterEach(()=>{vi.useRealTimers();});

describe('the question',()=>{
 it('is open until it is answered, for the account on every device, and can be answered anew',async()=>{
  const app=await start(),me=async(user:{id:string})=>(await app.inject({url:'/api/v1/me',headers:as(user)})).json();
  expect(await me(other)).toEqual(other);
  for(const screens of [false,true,false]){const saved=await answer(app,other,{screens});expect(saved.statusCode).toBe(200);expect(saved.json()).toEqual({...other,screens});expect(await me(other)).toEqual({...other,screens});}
  expect(await me(owner)).toEqual(owner);
 });
 it('takes a plain yes or no from a browser session of the right account',async()=>{
  const app=await start(),token=`Bearer ${store.createAccessToken(other,'t').token}`;
  for(const body of [{},{screens:'yes'},{screens:null},{screens:true,user:owner.id}])expect((await answer(app,other,body)).statusCode).toBe(400);
  for(const headers of [{},{authorization:token},as(other,{'x-splitfairy-account':owner.id})])expect((await app.inject({method:'PUT',url:'/api/v1/me/screens',headers,payload:{screens:true}})).statusCode).toBe(401);
  expect((await answer(app,other,{screens:true},{origin:'https://elsewhere.invalid'})).statusCode).toBe(403);
  expect((await answer(app,other,{screens:true,more:'x'.repeat(300)})).statusCode).toBe(413);
  expect(store.db.prepare('SELECT * FROM screen_answers').all()).toEqual([]);
 });
});

describe('a size',()=>{
 it('is refused without a yes, after a no, without a session and with a token',async()=>{
  const app=await start(),refused=async()=>{const sent=await send(app);expect(sent.statusCode).toBe(403);expect(sent.json().code).toBe('SCREENS_NOT_ALLOWED');};
  await refused();await answer(app,other,{screens:false});await refused();await answer(app,owner,{screens:true});await refused();
  expect((await send(app,null)).statusCode).toBe(401);
  await answer(app,other,{screens:true});
  expect((await send(app,null,SIZE,{authorization:`Bearer ${store.createAccessToken(other,'t').token}`})).statusCode).toBe(401);
  expect((await send(app,other,SIZE,{'x-splitfairy-account':owner.id})).statusCode).toBe(401);expect((await send(app,other,SIZE,{origin:'https://elsewhere.invalid'})).statusCode).toBe(403);
  expect(await list(app)).toEqual({sizes:[],total:0});
  expect((await send(app,other,SIZE,{'x-splitfairy-account':other.id})).statusCode).toBe(204);
  await answer(app,other,{screens:false});await refused();expect((await list(app)).sizes).toEqual([{...SIZE,days:1}]);
 });
 it('is refused when the answer turns to no while it is still coming in',async()=>{
  const app=await start();await answer(app,other,{screens:true});await app.listen({port:0,host:'127.0.0.1'});
  const text=JSON.stringify(SIZE),sent=httpRequest({port:(app.server.address() as AddressInfo).port,host:'127.0.0.1',method:'POST',path:'/api/v1/screens',agent:false,headers:{...as(other),'content-type':'application/json','content-length':text.length}});
  const answered=once(sent,'response');sent.write(text.slice(0,5));
  await new Promise(done=>setTimeout(done,150));await answer(app,other,{screens:false});sent.end(text.slice(5));
  const [reply]=await answered;reply.resume();expect(reply.statusCode).toBe(403);expect((await list(app)).total).toBe(0);
 });
 it('is stored as a number for the week, without an account or a time',async()=>{
  vi.useFakeTimers({toFake:['Date'],now:Date.UTC(2026,11,27,23,59)});
  const app=await start({logLevel:'trace'}),lines:string[]=[],stream=Object.getOwnPropertySymbols(app.log).find(s=>s.description==='pino.stream')!;
  (app.log as any)[stream]={write:(line:string)=>{lines.push(line);}};
  for(const user of [owner,other]){await answer(app,user,{screens:true});expect((await send(app,user)).body).toBe('');}
  expect(rows()).toEqual([]);await list(app);expect(rows()).toEqual([{week:'2026-12-21',...SIZE,count:2}]);
  vi.setSystemTime(Date.UTC(2026,11,28));await send(app);await send(app,other,{...SIZE,ratio:1.25});
  expect(await list(app)).toEqual({sizes:[{...SIZE,days:3},{...SIZE,ratio:1.25,days:1}],total:2});
  expect(rows()).toMatchObject([{week:'2026-12-21',count:2},{week:'2026-12-28',ratio:1.25},{week:'2026-12-28',count:1}]);expect(lines).toEqual([]);
 });
 it('is refused outside the limits and lists',async()=>{
  const app=await start();await answer(app,other,{screens:true});
  for(const more of [{width:190},{height:8010},{width:393},{ratio:2.6},{device:'other'},{account:other.id},{day:'2026-12-25'}])expect((await send(app,other,{...SIZE,...more})).statusCode,JSON.stringify(more)).toBe(400);
  expect((await send(app,other,{...SIZE,more:'x'.repeat(256)})).statusCode).toBe(413);expect((await list(app)).total).toBe(0);
 });
 it('has no more than 300 combinations in a week, whoever sends them, and those that are there go on counting',async()=>{
  const app=await start(),people=Array.from({length:12},(_,i)=>({id:`p${i}`,admin:false,name:'P',email:`p${i}@example.invalid`}));let sent=0,refused=0;
  for(const person of people){
   store.addUser(person);addSession(person);store.setScreens(person.id,true);
   for(let i=0;i<31;i++){const {statusCode}=await send(app,person,{...SIZE,width:200+10*sent});if(statusCode===429)refused++;else{expect(statusCode).toBe(204);sent++;}}
   if(sent%90===0)await list(app);
  }
  expect([sent,refused]).toEqual([360,12]);expect((await list(app)).total).toBe(SIZE_LIMITS.perWeek);expect((await list(app)).sizes).toHaveLength(200);
  await answer(app,other,{screens:true});await send(app,other,{...SIZE,width:200});await send(app,other,{...SIZE,width:7000});
  const {sizes,total}=await list(app);expect(total).toBe(SIZE_LIMITS.perWeek);expect(sizes[0]).toMatchObject({width:200,days:2});
 });
 it('is gone after 90 days',async()=>{
  const add=(week:string)=>store.db.prepare("INSERT INTO screen_counts VALUES(?,390,660,3,'phone',1)").run(week),old=weekOf(Date.now()-98*DAY),kept=weekOf(Date.now()-82*DAY);
  add(old);add(kept);await list(await start());expect(rows()).toMatchObject([{week:kept}]);
 });
 it('waits for the end of a backup and is written when the server stops',async()=>{
  let busy:Promise<void>|undefined=Promise.resolve();const app=await start({backup:()=>busy});await answer(app,other,{screens:true});
  await send(app);expect((await list(app)).total).toBe(0);busy=undefined;expect((await list(app)).total).toBe(1);await send(app);await app.close();expect(rows()).toMatchObject([{count:2}]);
 });
});

it('counts weeks from Monday in UTC',()=>{
 for(const [day,week] of [['2026-12-25T10:00:00Z','2026-12-21'],['2026-12-27T23:59:59Z','2026-12-21'],['2026-12-28T00:00:00Z','2026-12-28'],['2027-01-01T00:00:00Z','2026-12-28']])expect(weekOf(Date.parse(day))).toBe(week);
});
it('shows the sizes to the administrator with a browser session alone',async()=>{
 const app=await start(),get=(headers:Record<string,string>)=>app.inject({url:'/api/v1/admin/screens',headers});
 for(const headers of [{},{authorization:`Bearer ${store.createAccessToken(owner,'t').token}`},as(owner,{'x-splitfairy-account':other.id})] as Record<string,string>[])expect((await get(headers)).statusCode).toBe(401);
 expect((await get(as(other))).statusCode).toBe(403);expect((await get(as(owner))).statusCode).toBe(200);
});
