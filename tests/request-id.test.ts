import {request as httpRequest} from 'node:http';
import {connect,type AddressInfo} from 'node:net';
import {expect,it,vi} from 'vitest';
import type {Config} from '../apps/server/src/app.js';
import {cookie,oneTrip,other,owner,start,store,trip} from './support/one-trip.js';

const MARK='Zebrafish Lagoon 1234.56 alice@example.invalid';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
oneTrip();
/** A server whose finished log lines are kept, with anything a serializer or a child logger adds. */
async function logged(more:Partial<Config>={}){
 const app=await start({logLevel:'trace',...more}),lines:any[]=[];
 const stream=Object.getOwnPropertySymbols(app.log).find(s=>s.description==='pino.stream')!;
 (app.log as any)[stream]={write:(line:string)=>{lines.push(JSON.parse(line));}};
 return {app,lines};
}
const line=(id:unknown,method:string|null,route:string,status:number)=>({level:50,time:expect.any(Number),pid:expect.any(Number),hostname:expect.any(String),event:'request_failed',id,method,route,status,ms:expect.any(Number),msg:'request answered with a server error'});
const mine={cookie:cookie(owner)};
const listen=async(app:Awaited<ReturnType<typeof start>>)=>{await app.listen({port:0,host:'127.0.0.1'});return (app.server.address() as AddressInfo).port;};

it('gives every answer of the API its own ID, whatever the client sends',async()=>{
 const {app,lines}=await logged(),sent='00000000-0000-4000-8000-000000000000',ids=new Set<string>();
 const calls:[string,string,number,Record<string,string>?,object?][]=[
  ['GET','/api/v1/config',200],['GET','/api/v1/trips',200,mine],['GET',`/api/v1/trips/${trip}`,200,mine],['HEAD',`/api/v1/trips/${trip}`,200,mine],['GET','/api/v1/trips',401],
  ['GET',`/api/v1/trips/${trip}`,403,{cookie:cookie(other)}],['POST','/api/v1/trips',400,mine,{}],['GET','/api/v1/nothing',404],['POST','/api/v1/crash',204,{},{error:'Error'}],
  ['POST','/api/v1/crash',413,{},{error:'x'.repeat(500)}],['POST','/api/v1/trips',403,{...mine,origin:'https://elsewhere.invalid'},{}],['GET','/api/v1/me',401,{...mine,'x-splitfairy-account':'someone'}]];
 for(const [method,url,status,headers,payload] of calls){
  const response=await app.inject({method:method as 'GET',url,headers:{...headers,'x-request-id':sent,'request-id':sent},payload});
  expect(response.statusCode,url).toBe(status);expect(response.headers['x-request-id'],`${method} ${url}`).toMatch(UUID);ids.add(String(response.headers['x-request-id']));
 }
 expect(ids.size).toBe(calls.length);expect(ids).not.toContain(sent);
 for(const url of ['/healthz','/readyz'])expect((await app.inject({url})).headers['x-request-id']).toBeUndefined();
 // Refusals are no faults: the crash report alone has a line, and that one has no ID.
 expect(lines.map(l=>l.event)).toEqual(['client_crash']);expect(lines[0]).not.toHaveProperty('id');
});

it('gives one to the live updates, to a broken address and to a refusal by the rate limit',async()=>{
 const {app,lines}=await logged(),base=`http://127.0.0.1:${await listen(app)}`;
 const stop=new AbortController(),live=await fetch(`${base}/api/v1/trips/${trip}/events`,{headers:mine,signal:stop.signal});
 expect(live.status).toBe(200);expect(live.headers.get('content-type')).toBe('text/event-stream');expect(live.headers.get('x-request-id')).toMatch(UUID);
 stop.abort();await expect(live.text()).rejects.toThrow();
 const broken=await fetch(`${base}/api/v1/trips/%zz`);expect(broken.status).toBe(400);expect(broken.headers.get('x-request-id')).toMatch(UUID);
 // Never two of them, although both the socket and the framework name the request.
 const twice=await fetch(`${base}/api/v1/config`);expect(twice.headers.get('x-request-id')).toMatch(UUID);
 let limited;for(let i=0;i<11;i++)limited=await app.inject({method:'POST',url:'/api/v1/crash',payload:{error:'Error'}});
 expect(limited!.statusCode).toBe(429);expect(limited!.headers['x-request-id']).toMatch(UUID);
 expect(lines.filter(l=>l.event==='request_failed')).toEqual([]);
});

it('writes one line for a request that failed: the ID of the answer and the pattern, nothing of the trip',async()=>{
 const {app,lines}=await logged();
 vi.spyOn(store,'getTrip').mockImplementation(()=>{throw new Error(MARK);});
 const failed=await app.inject({url:`/api/v1/trips/${trip}?q=${encodeURIComponent(MARK)}`,headers:{...mine,'user-agent':MARK}});
 expect(failed.statusCode).toBe(500);expect(failed.json()).toEqual({error:'Internal server error',code:'INTERNAL'});
 expect(lines).toEqual([line(failed.headers['x-request-id'],'GET','/api/v1/trips/:tripId',500)]);
 expect(JSON.stringify(lines)).not.toMatch(new RegExp(`Zebrafish|1234|alice|${trip}|owner|127\\.0`));
 expect(lines[0].ms).toBeGreaterThanOrEqual(0);
});

it('writes it for the failures with words of their own too, and names the address of a person by its pattern',async()=>{
 const {app,lines}=await logged({sendMail:async()=>{throw Object.assign(new Error(MARK),{statusCode:502});},placesUrl:'http://127.0.0.1:1/',freeSpace:async()=>0});
 const invited=await app.inject({method:'POST',url:`/api/v1/trips/${trip}/invites`,headers:mine,payload:{email:'zoe@example.invalid'}});
 const places=await app.inject({url:'/api/v1/places?q=Zebrafish',headers:mine});
 const full=await app.inject({method:'POST',url:`/api/v1/trips/${trip}/photos`,headers:mine,payload:{image:'x',stayId:'s'}});
 vi.spyOn(store,'members').mockImplementation(()=>{throw new Error(MARK);});
 const member=await app.inject({method:'DELETE',url:`/api/v1/trips/${trip}/members/zoe%40example.invalid`,headers:mine});
 expect([invited,places,full,member].map(r=>r.statusCode)).toEqual([502,502,507,500]);
 expect(lines.filter(l=>l.event!=='storage_low')).toEqual([line(invited.headers['x-request-id'],'POST','/api/v1/trips/:tripId/invites',502),line(places.headers['x-request-id'],'GET','/api/v1/places',502),
  line(full.headers['x-request-id'],'POST','/api/v1/trips/:tripId/photos',507),line(member.headers['x-request-id'],'DELETE','/api/v1/trips/:tripId/members/:email',500)]);
 expect(JSON.stringify(lines)).not.toMatch(/Zebrafish|zoe|example\.invalid/);
});

it('writes nothing when the address lookup is switched off, which is a choice',async()=>{
 const {app,lines}=await logged(),answer=await app.inject({url:'/api/v1/places?q=Zebrafish',headers:mine});
 expect(answer.statusCode).toBe(503);expect(answer.json().code).toBe('ADDRESS_LOOKUP_OFF');expect(lines).toEqual([]);
});

it('says nothing of Wise in the log when a request to its links fails',async()=>{
 const {app,lines}=await logged();store.db.exec('DROP TABLE wise_links');
 const read=await app.inject({url:'/api/v1/me/wise-links',headers:mine}),remove=await app.inject({method:'DELETE',url:'/api/v1/me/wise-links/x',headers:mine});
 expect([read.statusCode,remove.statusCode]).toEqual([500,500]);
 expect(lines).toEqual([line(read.headers['x-request-id'],null,'other',500),line(remove.headers['x-request-id'],null,'other',500)]);
 expect(JSON.stringify(lines)).not.toMatch(/wise/i);
});

it('writes the line also when the sender has gone before the request failed',async()=>{
 let fail=(_error:Error)=>{},reached=()=>{};const waiting=new Promise<void>(resolve=>{reached=resolve;});
 const {app,lines}=await logged({sendMail:()=>new Promise((_,reject)=>{fail=reject;reached();})}),port=await listen(app),payload=JSON.stringify({email:'zoe@example.invalid'});
 const request=httpRequest({port,host:'127.0.0.1',method:'POST',path:`/api/v1/trips/${trip}/invites`,headers:{...mine,'content-type':'application/json','content-length':payload.length}});
 const open=()=>new Promise(resolve=>app.server.getConnections((_error,count)=>resolve(count)));lines.length=0;
 request.on('error',()=>{});request.end(payload);await waiting;expect(await open()).toBe(1);
 request.destroy();await vi.waitFor(async()=>expect(await open()).toBe(0));fail(new Error(MARK));
 await vi.waitFor(()=>expect(lines).toEqual([line(expect.stringMatching(UUID),'POST','/api/v1/trips/:tripId/invites',500)]));
});

it('gives an ID to the refusals of a server that is stopping',async()=>{
 const app=await start(),port=await listen(app);let release=()=>{};const closing=new Promise<void>(resolve=>{release=resolve;});
 const socket=connect(port,'127.0.0.1');let text='';socket.on('data',data=>{text+=data;});socket.on('error',()=>{});
 socket.write('GET /api/v1/config HTTP/1.1\r\nHost: x\r\n\r\n');await vi.waitFor(()=>expect(text).toContain('signupOpen'));
 // The connection stays open while a request is being answered, and takes another one.
 const original=app.server.close.bind(app.server);vi.spyOn(app.server,'close').mockImplementation(((done:()=>void)=>{void closing.then(()=>original(done));return app.server;}) as never);
 vi.spyOn(app.server,'closeIdleConnections').mockImplementation(()=>{});
 const closed=app.close();await new Promise(resolve=>setImmediate(resolve));text='';
 socket.write('GET /api/v1/config HTTP/1.1\r\nHost: x\r\n\r\n');
 try{await vi.waitFor(()=>expect(text).toContain('Service Unavailable'));expect(text).toMatch(/^HTTP\/1\.1 503/);expect(text).toMatch(/x-request-id: [0-9a-f-]{36}\r\n/i);}
 finally{release();socket.destroy();await closed;}
});

it('writes nothing about a refused request from elsewhere, also when its body is broken',async()=>{
 const {app,lines}=await logged(),base=`http://127.0.0.1:${await listen(app)}`;
 for(const path of [`/trips/${trip}/members/alice%40example.invalid`,'/me/wise-links/w1'])for(const origin of ['https://elsewhere.invalid','no address']){
  const response=await fetch(`${base}/api/v1${path}`,{method:'DELETE',headers:{...mine,origin,'content-type':'application/json'}});
  expect(response.status,path+origin).toBe(403);expect((await response.json()).code).toBe(origin==='no address'?'ORIGIN_INVALID':'CROSS_ORIGIN_WRITE');
 }
 await new Promise(done=>setTimeout(done,50));
 expect(lines.filter(l=>!/^Server listening/.test(l.msg))).toEqual([]);
});
