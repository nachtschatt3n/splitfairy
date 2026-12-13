import {afterAll,beforeAll,expect,it} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {createApp} from '../apps/server/src/app.js';
import {Store,freshTrip} from '../apps/server/src/store.js';
import {claimReceipt,processReceipt} from '../apps/server/src/receipt.js';
import type {Command,Role,User} from '../packages/domain/src/model.js';

const store=new Store(new DatabaseSync(':memory:'));
const day='2026-03-01',publicUrl='https://trips.example.invalid';
let app:Awaited<ReturnType<typeof createApp>>,base:string,dataDir:string,image:string;
function account(id:string){
 const user={id,name:id,admin:id==='owner',email:id+'@example.invalid'};
 store.addUser(user);
 const {token}=store.createAccessToken(user,'matrix');
 return {user,authorization:'Bearer '+token};
}
type Account=ReturnType<typeof account>;
const owner=account('owner'),member=account('member'),viewer=account('viewer'),removed=account('removed'),outsider=account('outsider');
const path=(id:string)=>'/api/v1/trips/'+id;
const api=(who:Account,url:string,payload?:unknown)=>app.inject({method:payload===undefined?'GET':'POST',url,
 headers:{authorization:who.authorization,...(payload===undefined?{}:{'content-type':'application/json'})},payload:JSON.stringify(payload)});
async function connect(who:Account){
 const client=new Client({name:'matrix',version:'1'});
 await client.connect(new StreamableHTTPClientTransport(new URL('/mcp',base),{requestInit:{credentials:'omit',
  headers:{authorization:who.authorization,'x-forwarded-host':'untrusted.invalid','x-forwarded-proto':'http'}}}));
 return client;
}
async function call(client:Client,name:string,args:Record<string,unknown>={}){
 const result=await client.callTool({name,arguments:args});
 const text=(result.content as {text:string}[])[0].text;
 if(result.isError)throw new Error(text);
 return JSON.parse(text);
}
const save=(entity:Command['entity'],value:unknown):Command=>({action:'save',entity,value,expectedVersion:0,mutationId:randomUUID()});
const gear=(text:string)=>({text,familyId:null,packed:false});
function grant(id:string,who:Account,role:Role){
 store.respondToInvite(who.user,store.addMember(owner.user,id,who.user.email,role),'accept');
}
async function fixture(name:string){
 const {id}=store.createTrip(owner.user,name,day,day);
 const add=(actor:User,entity:Command['entity'],value:unknown)=>store.mutate(actor,id,save(entity,value));
 for(const fid of ['A','B','C'])add(owner.user,'family',{id:fid,name:fid});
 add(owner.user,'stay',{id:'inn',name:'Inn',from:day,to:day});
 const upload=async(route:string,payload:unknown)=>{
  const response=await api(owner,path(id)+'/'+route,payload);
  expect(response.statusCode).toBe(201);
  return response.json().id as string;
 };
 const receipt=await upload('receipts',{image});
 await processReceipt(store,dataDir,'http://example.invalid','fixture',claimReceipt(store)!,async()=>new Response(null,{status:503}));
 expect(store.getTrip(owner.user,id).receipts[0].status).toBe('failed');
 const photo=await upload('photos',{image,stayId:'inn'});
 const file=await upload('files',{name:'booking.txt',stayId:'inn',data:Buffer.from(name).toString('base64')});
 return {id,name,add,receipt,photo,file};
}
let friends:Awaited<ReturnType<typeof fixture>>,family:typeof friends;
beforeAll(async()=>{
 dataDir=await mkdtemp(join(tmpdir(),'sf-matrix-'));
 app=await createApp({store,adminEmail:owner.user.email,secret:'synthetic permission matrix configuration',publicUrl,
  sendMail:async()=>{throw new Error('Unexpected email');},dataDir,startWorker:false});
 base=await app.listen({host:'127.0.0.1',port:0});
 image=(await sharp({create:{width:100,height:100,channels:3,background:'#369'}}).png().toBuffer()).toString('base64');
 friends=await fixture('Friends');family=await fixture('Family');
 grant(friends.id,member,'member');grant(friends.id,viewer,'viewer');
 grant(family.id,viewer,'member');grant(family.id,removed,'viewer');grant(friends.id,removed,'member');
 store.removeMember(owner.user,friends.id,removed.user.email);
 friends.add(owner.user,'person',{id:'p',familyId:'A',name:'Traveler',email:member.user.email,weight:1});
 friends.add(member.user,'gear',{...gear('private marker'),id:'private',visibility:'family',familyId:'A'});
 friends.add(owner.user,'person',{id:'q',familyId:'B',name:'Removed participant',email:removed.user.email,weight:1});
});
afterAll(async()=>{await app?.close();store.db.close();if(dataDir)await rm(dataDir,{recursive:true,force:true});});

const matrix:[string,Account,Role|null,Role|null][]=[
 ['organizer',owner,'organizer','organizer'],['member',member,'member',null],['viewer',viewer,'viewer','member'],
 ['removed',removed,null,'viewer'],['signed-in outsider',outsider,null,null],
];
it.each(matrix)('G03 checks %s through independent REST and MCP channels',async(_,who,first,second)=>{
 const client=await connect(who);
 try{
  expect((await api(who,'/api/v1/me')).json().id).toBe(who.user.id);
  const expected=[...(first?[friends.id]:[]),...(second?[family.id]:[])].sort();
  for(const rows of [(await api(who,'/api/v1/trips')).json(),await call(client,'list_trips')]){
   expect(rows.map((t:{id:string})=>t.id).sort()).toEqual(expected);
  }
  for(const [trip,role] of [[friends,first],[family,second]] as const){
   const url=path(trip.id),args={trip_id:trip.id},write=role==='organizer'||role==='member';
   const read=await api(who,url);
   expect(read.statusCode).toBe(role?200:403);
   if(role){
    for(const result of [read.json(),await call(client,'get_trip',args)]){
     expect(result).toMatchObject({role,trip:{id:trip.id}});
     expect(JSON.stringify(result).includes('private marker')).toBe(who===member&&trip===friends);
    }
    expect(await call(client,'get_balances',args)).toHaveProperty('balances_eur');
   }else{
    expect(read.json().code).toBe('TRIP_ACCESS_DENIED');
    for(const tool of ['get_trip','get_balances'])await expect(call(client,tool,args)).rejects.toThrow(/access denied/i);
   }
   for(const suffix of ['/settlement','/photos/'+trip.photo,'/photos/'+trip.photo+'?size=thumb','/files/'+trip.file,'/receipts/'+trip.receipt+'/image']){
    const response=await api(who,url+suffix);
    expect(response.statusCode).toBe(role?200:403);
    if(role&&suffix.startsWith('/files'))expect(response.body).toBe(trip.name);
    if(role&&suffix!=='/settlement')expect(response.headers['cache-control']).toBe('no-store');
   }
   const before=store.getTrip(owner.user,trip.id);
   const item=gear('Shared blanket');
   expect((await api(who,url+'/commands',save('gear',{...item,id:randomUUID()}))).statusCode).toBe(write?200:403);
   const change=call(client,'save_item',{...args,entity:'gear',item});
   if(write)expect(await change).toMatchObject(item);
   else await expect(change).rejects.toThrow(/access denied/i);
   const receipt=url+'/receipts/'+trip.receipt;
   if(role!=='organizer'){
    for(const action of ['retry','dismiss','manual'])expect((await api(who,receipt+'/'+action,{})).statusCode).toBe(403);
   }
   if(!write){
    for(const route of ['/receipts','/photos','/files','/receipts/merge'])expect((await api(who,url+route,{image,stayId:'inn'})).statusCode).toBe(403);
    expect(store.getTrip(owner.user,trip.id)).toEqual(before);
   }
  }
 }finally{await client.close();}
});
it('G03 permits owner recovery of failed receipt attachments',async()=>{
 for(const trip of [friends,family]){
  const action=trip===friends?'manual':'retry';
  expect((await api(owner,path(trip.id)+'/receipts/'+trip.receipt+'/'+action,{})).statusCode).toBe(200);
  expect(store.getTrip(owner.user,trip.id).receipts[0].status).toBe(action==='manual'?'review':'queued');
 }
});
it('G03 revokes an issued token on both channels while another token stays valid',async()=>{
 const issued=store.createAccessToken(owner.user,'revocation');
 const who={...owner,authorization:'Bearer '+issued.token};
 const client=await connect(who);
 try{
  expect(await call(client,'list_trips')).toHaveLength(2);
  expect((await api(who,path(friends.id))).statusCode).toBe(200);
  store.revokeAccessToken(owner.user,issued.id);
  expect((await api(who,path(friends.id))).statusCode).toBe(401);
  expect((await api(owner,path(friends.id))).statusCode).toBe(200);
  await expect(call(client,'list_trips')).rejects.toThrow();
  await expect(connect(who)).rejects.toThrow();
 }finally{await client.close();}
});
it('G03 sees one real change before removal then EOF without any later trip data',async()=>{
 const listener=account('listener');
 grant(friends.id,listener,'member');
 await new Promise<void>(resolve=>setImmediate(resolve));
 const response=await fetch(base+path(friends.id)+'/events',{credentials:'omit',headers:{authorization:listener.authorization},signal:AbortSignal.timeout(3000)});
 expect(response.status).toBe(200);
 const reader=response.body!.pipeThrough(new TextDecoderStream()).getReader();
 try{
  let seen='';
  while(!seen.includes('\n\n')){const {done,value}=await reader.read();expect(done).toBe(false);seen+=value;}
  expect(seen).toBe('retry: 3000\n\n');
  friends.add(owner.user,'gear',{...gear('Before removal'),id:randomUUID()});
  seen='';
  while(!seen.includes('\n\n')){const {done,value}=await reader.read();expect(done).toBe(false);seen+=value;}
  expect(seen).toBe('data: '+JSON.stringify({trip:friends.id})+'\n\n');
  store.removeMember(owner.user,friends.id,listener.user.email);
  friends.add(owner.user,'gear',{...gear('After removal'),id:randomUUID()});
  expect(await reader.read()).toEqual({done:true,value:undefined});
 }finally{await reader.cancel();}
});
it('G03 pins returned MCP links to the configured site',async()=>{
 const client=await connect(owner);
 try{expect((await call(client,'get_trip',{trip_id:friends.id})).url).toBe(publicUrl+'/trips/'+friends.id);}
 finally{await client.close();}
});
it('G04 verifies cent conservation, invalid payments and duplicate command state across REST and MCP',async()=>{
 const client=await connect(owner);
 try{
  const {id}=family,args={trip_id:id},url=path(id)+'/commands',get=()=>store.getTrip(owner.user,id);
  const start=get();
  for(const amount of [100.5,-100,0]){
   const item={from:'A',to:'B',amount,date:day};
   expect((await api(owner,url,save('payment',{...item,id:'bad'}))).statusCode).toBe(400);
   await expect(call(client,'save_item',{...args,entity:'payment',item})).rejects.toThrow();
  }
  expect(get()).toEqual(start);
  const item={id:'repayment',from:'A',to:'B',amount:101,date:day};
  const command=save('payment',item);
  expect((await api(owner,url,command)).statusCode).toBe(200);
  const once=get();
  expect(once.version).toBe(start.version+1);expect(once.activity).toHaveLength(start.activity.length+1);
  expect((await api(owner,url,command)).json().trip).toEqual(once);expect(get()).toEqual(once);
  const expense={...args,title:'Taxi',date:day,paid_by:'A'};
  expect((await call(client,'add_expense',{...expense,amount_eur:1})).owes_eur).toEqual({A:0.34,B:0.33,C:0.33});
  const after=get();
  expect(after.expenses[0].allocations.map(a=>a.amount).sort()).toEqual([33,33,34]);
  expect((await api(owner,path(id)+'/settlement')).json().balances).toEqual({A:167,B:-134,C:-33});
  await expect(call(client,'add_expense',{...expense,amount_eur:1.001})).rejects.toThrow();
  expect(get()).toEqual(after);
 }finally{await client.close();}
});
it('G04 upgrades a pre-currency SQLite file and posts an uneven EUR expense through REST',async()=>{
 const folder=join(dataDir,'legacy.sqlite');
 const old=new DatabaseSync(folder);
 old.exec(`CREATE TABLE trips(id TEXT PRIMARY KEY,data TEXT NOT NULL);
  CREATE TABLE memberships(trip_id TEXT NOT NULL,email TEXT NOT NULL,role TEXT NOT NULL,PRIMARY KEY(trip_id,email));
  CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,admin INTEGER NOT NULL DEFAULT 0);`);
 const {id,email,name}=owner.user;
 old.prepare('INSERT INTO users VALUES(?,?,?,1)').run(id,email,name);
 const trip=freshTrip('legacy','Legacy',day,day);
 delete trip.currency;
 trip.families=['A','B','C'].map(id=>({id,name:id,version:1}));
 trip.people=trip.families.map(({id})=>({id,name:id,familyId:id,version:1,weight:1}));
 old.prepare('INSERT INTO trips VALUES(?,?)').run(trip.id,JSON.stringify(trip));
 old.prepare('INSERT INTO memberships VALUES(?,?,?)').run(trip.id,email,'organizer');
 old.close();
 const upgraded=new Store(new DatabaseSync(folder));
 const server=await createApp({store:upgraded,dataDir,publicUrl,adminEmail:email,secret:'synthetic legacy schema upgrade secret',startWorker:false,sendMail:async()=>{}});
 try{
  const headers={authorization:'Bearer '+upgraded.createAccessToken(owner.user,'legacy').token};
  const url=path(trip.id);
  const expense=(amount:number)=>save('expense',{id:'lunch',date:day,title:'Lunch',category:'food',total:amount,
   payers:[{familyId:'A',amount}],status:'posted',lines:[{id:'one',label:'Lunch',amount,
    splits:[{amount,weights:trip.people.map(({id})=>({id,weight:1}))}]}]});
  const send=(amount:number)=>server.inject({method:'POST',url:url+'/commands',headers,payload:expense(amount)});
  expect((await send(100.5)).statusCode).toBe(400);
  const response=await send(100);
  expect(response.statusCode).toBe(200);
  expect(response.json().trip).toMatchObject({currency:'EUR',version:1});
  expect(response.json().trip.expenses[0].allocations.map((a:{amount:number})=>a.amount).sort()).toEqual([33,33,34]);
  const report=await server.inject({url:url+'/settlement',headers});
  expect(report.json()).toMatchObject({currency:'EUR',balances:{A:66,B:-33,C:-33}});
 }finally{await server.close();upgraded.db.close();}
 const reopened=new DatabaseSync(folder,{readOnly:true});
 try{
  const {data}=reopened.prepare('SELECT data FROM trips WHERE id=?').get(trip.id)!;
  expect(JSON.parse(String(data))).toMatchObject({currency:'EUR',expenses:[{total:100}]});
 }finally{reopened.close();}
});
it.each(['exact','adjust'])('G04 rejects fractional cents inside MCP %s splits',async mode=>{
 const client=await connect(owner);
 try{
  const before=store.getTrip(owner.user,friends.id);
  const expense={trip_id:friends.id,title:'Lunch',date:day,paid_by:'A',amount_eur:1,split:{mode,values:{p:1.001}}};
  await expect(call(client,'add_expense',expense)).rejects.toThrow();
  expect(store.getTrip(owner.user,friends.id)).toEqual(before);
 }finally{await client.close();}
});
