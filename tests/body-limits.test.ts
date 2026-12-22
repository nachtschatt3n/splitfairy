import {createHash} from 'node:crypto';
import {mkdtemp,readdir,rm} from 'node:fs/promises';
import {request as httpRequest,type ClientRequest} from 'node:http';
import {connect,type AddressInfo,type Socket} from 'node:net';
import {DatabaseSync} from 'node:sqlite';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterAll,beforeAll,expect,it,vi} from 'vitest';
import {createApp} from '../apps/server/src/app.js';
import {MAX_RECEIPT_PAGES} from '../apps/server/src/receipt.js';
import {Store} from '../apps/server/src/store.js';
import type {Trip} from '../packages/domain/src/model.js';

// Over a real socket: only there can a test tell a refusal from a body that was read first. The largest bodies
// are tens of megabytes to build, send and answer, so there is a time budget for a slow runner.
vi.setConfig({testTimeout:120_000,hookTimeout:60_000});

const owner={id:'owner',email:'owner@example.com',name:'Owner',admin:true},member={id:'member',email:'member@example.com',name:'Member',admin:false};
const uuid=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const people=Array.from({length:100},(_,i)=>({id:uuid(i),name:'P'+i,familyId:uuid(1000),weight:1,email:'',version:1}));
const store=new Store(new DatabaseSync(':memory:')),received=new Map<number,()=>number>();
let app:Awaited<ReturnType<typeof createApp>>,dataDir='',port=0,trip:Trip,token='',other='';
const cookie='splitfairy_session=synthetic';
beforeAll(async()=>{
 store.addUser(owner);store.addUser(member);
 store.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update('synthetic').digest('hex'),owner.id,Date.now()+3600_000);
 trip=store.createTrip(owner,'Lake week','2026-10-01','2026-10-08');
 store.db.prepare('INSERT INTO memberships(trip_id,email,role) VALUES(?,?,?)').run(trip.id,member.email,'member');
 trip.families=[{id:uuid(1000),name:'Cedar',version:1}];trip.people=people;
 trip.stays=[{id:'cabin',name:'Cabin',from:'2026-10-01',to:'2026-10-08',version:1} as never];
 store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),trip.id);
 token='Bearer '+store.createAccessToken(owner,'test').token;other='Bearer '+store.createAccessToken(member,'test').token;
 dataDir=await mkdtemp(join(tmpdir(),'splitfairy-bodies-'));
 app=await createApp({store,adminEmail:owner.email,secret:'a very long integration test secret',sendMail:async()=>{},dataDir,startWorker:false,authRateLimitFactor:100});
 app.server.on('connection',socket=>{received.set(socket.remotePort!,()=>socket.bytesRead);});
 await app.listen({port:0,host:'127.0.0.1'});port=(app.server.address() as AddressInfo).port;
});
afterAll(async()=>{app.server.closeAllConnections();await app.close();store.db.close();await rm(dataDir,{recursive:true,force:true});});

const path=(route:string)=>`/api/v1/trips/${trip.id}/${route}`;
const open=(url:string,length:number,authorization='',method='POST')=>httpRequest({port,host:'127.0.0.1',method,path:url,headers:{'content-type':'application/json',accept:'application/json, text/event-stream','content-length':length,...(authorization?{authorization}:{})}}).on('error',()=>{});
const answered=(call:ClientRequest)=>new Promise<{status:number;text:string}>((resolve,reject)=>{
 call.on('response',response=>{let text='';response.setEncoding('utf8').on('data',part=>{text+=part;}).on('end',()=>resolve({status:response.statusCode!,text}));}).on('error',reject);
});
const post=(url:string,body:string,authorization='')=>answered(open(url,Buffer.byteLength(body),authorization).end(body));
/** Sends the headers and the first bytes of a body that never comes, and waits for the answer. */
const announce=async(url:string,length:number,authorization='',method='POST')=>{const call=open(url,length,authorization,method);call.write('{');const {status}=await answered(call);call.destroy();return status;};
/** JSON as a client writes it that escapes every character outside ASCII: six bytes for each. */
const escaped=(value:unknown)=>JSON.stringify(value).replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
const command=(id:string,entity:string,value:unknown)=>({mutationId:id,entity,action:'save',expectedVersion:0,value});
/** The largest expense the app can make: a receipt of 500 items, each with adjustments for all of 100 people. */
const expense=(id:string,items=500)=>{
 const amount=200_000,weights=people.map(p=>({id:p.id,weight:1})),personFixed=people.map(p=>({personId:p.id,amount:1500}));
 const lines=Array.from({length:items},(_,i)=>({id:uuid(5000+i),label:'ü'.repeat(300),amount,splits:[{amount,eventId:null,mode:'adjust',weights,fixed:[],personFixed}]}));
 return command(id,'expense',{id,title:'ü'.repeat(160),date:'2026-10-02',category:'food',total:amount*items,payers:[{familyId:uuid(1000),amount:amount*items}],lines,notes:'ü'.repeat(2000),receiptIds:[],status:'posted',version:0});
};
const uploads=['receipts','photos','files'];

it.each(['request','verify','magic','magic/peek','logout'])('refuses an oversized body to auth/%s without waiting for it',async route=>{
 expect(await announce('/api/v1/auth/'+route,1_000_000)).toBe(413);
});
it('stops reading an oversized body that does not say how long it is',async()=>{
 const socket:Socket=connect(port,'127.0.0.1').on('error',()=>{});
 await new Promise<void>(resolve=>socket.once('connect',resolve));
 const local=socket.localPort!,closed=new Promise<void>(resolve=>socket.once('close',()=>resolve()));
 let reply='';socket.setEncoding('utf8').on('data',part=>{reply+=part;});
 socket.write('POST /api/v1/auth/request HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n');
 const part='x'.repeat(4000),chunk=part.length.toString(16)+'\r\n'+part+'\r\n';
 let sent=0;while(!reply&&sent<500){socket.write(chunk);sent++;await new Promise(r=>setTimeout(r,5));}
 expect(reply).toMatch(/^HTTP\/1\.1 413 /);expect(sent).toBeLessThan(500);
 expect(received.get(local)!()).toBeLessThan(1_000_000);
 socket.destroy();await closed;
});
it('takes the longest sign-in, trip, invitation and settings bodies, with every character escaped',async()=>{
 const email='a'.repeat(64)+'@'+Array(3).fill('b'.repeat(60)).join('.')+'.example',name='ü'.repeat(80);
 const send=(url:string,value:unknown,auth='')=>{const body=escaped(value);expect(body.length).toBeLessThan(2000);return post(url,body,auth);};
 expect((await send('/api/v1/auth/request',{email})).status).toBe(200);
 // Read in full and answered on its merits: there is no such code.
 expect((await send('/api/v1/auth/verify',{email,code:'123456'.padEnd(40),name})).status).toBe(401);
 expect((await send('/api/v1/trips',{name:'ü'.repeat(160),start:'2026-10-01',end:'2026-10-08',theme:'countryside',currency:'EUR'},token)).status).toBe(201);
 expect((await send(path('invites'),{email,role:'organizer'},token)).status).toBe(200);
 // These receipts do not exist, which only somebody who read the body can know.
 expect((await send(path('receipts/merge'),{ids:Array.from({length:MAX_RECEIPT_PAGES},(_,i)=>uuid(i))},token)).text).toContain('Receipt not found');
});
it('saves the largest expense the app can make',async()=>{
 const body=escaped(expense('largest'));expect(body.length).toBeGreaterThan(7_000_000);
 const {status}=await post(path('commands'),body,token);expect(status).toBe(200);
 expect(store.getTrip(owner,trip.id).expenses.find(e=>e.id==='largest')!.lines).toHaveLength(500);
});
it('still takes every queued change that was accepted before, up to 16 MB',async()=>{
 const body=JSON.stringify(command('padded','shopping',{id:'padded',text:'Bread',eventId:null,done:false})).padEnd(16_000_000);
 expect((await post(path('commands'),body,token)).status).toBe(200);
 expect(await announce(path('commands'),16_000_001,token)).toBe(413);
});
it('holds back large commands, and only those, while the room is taken',async()=>{
 // Leaves two bytes of this person's room, for a request whose answer shows that the stalled one was let in.
 const stalled=open(path('receipts'),15_999_998,token);stalled.write('{');
 expect((await post(path('receipts'),'{}',token)).status).toBe(400);
 const before=store.getTrip(owner,trip.id).expenses.length,body=JSON.stringify(expense('waiting',100));expect(body.length).toBeGreaterThan(1_000_000);
 const waiting=post(path('commands'),body,token);
 expect((await post(path('commands'),JSON.stringify(command('small','shopping',{id:'small',text:'Milk',eventId:null,done:false})),token)).status).toBe(200);
 await new Promise(r=>setTimeout(r,500));expect(store.getTrip(owner,trip.id).expenses).toHaveLength(before);
 stalled.destroy();expect((await waiting).status).toBe(200);
});
it('stores a stay file of 10 MB, and lets one more wait until there is room',async()=>{
 const data=Buffer.alloc(10_000_000,'a'),body=JSON.stringify({stayId:'cabin',name:'ü'.repeat(200),data:data.toString('base64')});
 const stalled=open(path('receipts'),15_000_000,other);stalled.write('{');
 expect((await post(path('receipts'),'{}',other)).status).toBe(400);
 let status=0;const sent=post(path('files'),body,token).then(answer=>{status=answer.status;return answer;});
 await new Promise(r=>setTimeout(r,500));expect(status).toBe(0);
 stalled.destroy();const saved=await sent;expect(saved.status).toBe(201);expect(JSON.parse(saved.text).size).toBe(data.length);
 const file=await app.inject({url:path('files/'+JSON.parse(saved.text).id),headers:{authorization:token}});expect(file.rawPayload.equals(data)).toBe(true);
});
it('refuses a stay file over 10 MB by its size',async()=>{
 const body=JSON.stringify({stayId:'cabin',name:'a.txt',data:Buffer.alloc(10_000_001,'a').toString('base64')}),before=await readdir(join(dataDir,'files',trip.id)).catch(()=>[]);
 const answer=await post(path('files'),body,token);expect(answer.status).toBe(400);expect(answer.text).toContain('10 MB');
 expect(await readdir(join(dataDir,'files',trip.id)).catch(()=>[])).toEqual(before);
});
it.each([...uploads,'commands'])('refuses a large body to %s from somebody not signed in before it is read',async route=>{
 expect(await announce(path(route),15_000_000)).toBe(401);
 expect(await announce(path(route),15_000_000,'Bearer sfp_wrong')).toBe(401);
});
it('decides who is calling /mcp before it reads the body, and after the rate limit',async()=>{
 expect(await announce('/mcp',900_000)).toBe(401);
 expect(await announce('/mcp',900_000,'Bearer sfp_wrong')).toBe(401);
 expect(await announce('/mcp',1_000_001,token)).toBe(413);
 let last=0;for(let i=0;i<240&&last!==429;i++)last=(await app.inject({method:'POST',url:'/mcp',payload:{},remoteAddress:'192.0.2.1'})).statusCode;
 expect(last).toBe(401);
 expect((await app.inject({method:'POST',url:'/mcp',payload:{},remoteAddress:'192.0.2.1'})).statusCode).toBe(429);
});
it('takes the largest item over /mcp, with every character escaped',async()=>{
 const id=(n:number)=>String(n).padStart(100,'ü'),guests=Array.from({length:100},(_,i)=>({id:id(i),weight:99.999}));
 const schedule=Array.from({length:50},(_,i)=>({id:id(i),familyId:id(1000),personId:null,arriveDate:'2026-10-01',arriveTime:'10:00',departDate:'2026-10-08',departTime:'10:00'}));
 const item={name:'ü'.repeat(120),address:'ü'.repeat(300),from:'2026-10-01',to:'2026-10-08',note:'ü'.repeat(4000),url:'https://example.com/'+'a'.repeat(480),guests,schedule,expenseId:id(1)};
 const body=escaped({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'save_item',arguments:{trip_id:trip.id,entity:'stay',item}}});
 expect(body.length).toBeGreaterThan(100_000);expect(body.length).toBeLessThan(300_000);
 // The people do not exist, so the store refuses the stay. It got that far.
 const {status,text}=await post('/mcp',body,token);expect(status).toBe(200);expect(JSON.parse(text).result).toMatchObject({isError:true,content:[{text:expect.stringMatching(/unknown/i)}]});
});
