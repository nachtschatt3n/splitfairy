import {describe,it,expect,beforeEach} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {Store} from '../apps/server/src/store.js';
import {createApp} from '../apps/server/src/app.js';
let code='';let app:Awaited<ReturnType<typeof createApp>>;
beforeEach(async()=>{const store=new Store(new DatabaseSync(':memory:'));app=await createApp({store,adminEmail:'admin@example.com',secret:'a very long integration test secret',sendMail:async(_to,_subject,body)=>{code=body.match(/\b\d{6}\b/)?.[0]??'';},dataDir:'/tmp/splitfairy-api-tests',startWorker:false});});
async function login(email='admin@example.com'){
 await app.inject({method:'POST',url:'/api/v1/auth/request',payload:{email}});
 const result=await app.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email,code,name:'Test'}});
 return result.cookies.find(c=>c.name==='splitfairy_session')?.value??'';
}
async function acceptInvite(a:typeof app,cookie:string,tripId:string){
 const headers={cookie};
 const pending=(await a.inject({method:'GET',url:'/api/v1/invites',headers})).json();
 const invite=pending.find((i:any)=>i.tripId===tripId);
 expect((await a.inject({method:'POST',url:`/api/v1/invites/${invite.id}/accept`,headers})).statusCode).toBe(200);
}
describe('API access',()=>{
 it('verifies email and creates an organizer trip',async()=>{
  const cookie=await login();expect(cookie).toBeTruthy();
  const response=await app.inject({method:'POST',url:'/api/v1/trips',headers:{cookie:`splitfairy_session=${cookie}`},payload:{name:'Italy',start:'2026-10-01',end:'2026-10-09'}});
  expect(response.statusCode).toBe(201);expect(response.json().name).toBe('Italy');
 });
 it('requires membership to read trip data',async()=>{
  const cookie=await login();const trip=(await app.inject({method:'POST',url:'/api/v1/trips',headers:{cookie:`splitfairy_session=${cookie}`},payload:{name:'Italy',start:'2026-10-01',end:'2026-10-09'}})).json();
  expect((await app.inject({method:'GET',url:`/api/v1/trips/${trip.id}`})).statusCode).toBe(401);
 });
 it('rejects invalid and reused login codes',async()=>{
  await app.inject({method:'POST',url:'/api/v1/auth/request',payload:{email:'admin@example.com'}});
  expect((await app.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email:'admin@example.com',code:'000000',name:'Test'}})).statusCode).toBe(401);
  expect((await app.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email:'admin@example.com',code,name:'Test'}})).statusCode).toBe(200);
  expect((await app.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email:'admin@example.com',code,name:'Test'}})).statusCode).toBe(401);
 });
});
describe('API hardening',()=>{
 it('sends security headers and never caches API responses',async()=>{
  const response=await app.inject({method:'GET',url:'/api/v1/me'});
  expect(response.headers['x-content-type-options']).toBe('nosniff');
  expect(response.headers['cache-control']).toBe('no-store');
 });
 it('rejects cross-origin writes',async()=>{
  const response=await app.inject({method:'POST',url:'/api/v1/auth/request',headers:{origin:'https://evil.example',host:'splitfairy.example'},payload:{email:'admin@example.com'}});
  expect(response.statusCode).toBe(403);
 });
 it('keeps receipt actions to trip members',async()=>{
  const cookie=await login();
  const trip=(await app.inject({method:'POST',url:'/api/v1/trips',headers:{cookie:`splitfairy_session=${cookie}`},payload:{name:'Italy',start:'2026-10-01',end:'2026-10-09'}})).json();
  expect((await app.inject({method:'POST',url:`/api/v1/trips/${trip.id}/receipts/nope/dismiss`,payload:{}})).statusCode).toBe(401);
  expect((await app.inject({method:'POST',url:`/api/v1/trips/${trip.id}/receipts/nope/dismiss`,headers:{cookie:`splitfairy_session=${cookie}`},payload:{}})).statusCode).toBe(400);
  expect((await app.inject({method:'POST',url:`/api/v1/trips/${trip.id}/receipts/nope/explode`,headers:{cookie:`splitfairy_session=${cookie}`},payload:{}})).statusCode).toBe(404);
 });
 it('answers the same when the sign-in email cannot be sent',async()=>{
  const store=new Store(new DatabaseSync(':memory:'));
  const failing=await createApp({store,adminEmail:'admin@example.com',secret:'a very long integration test secret',sendMail:async()=>{throw new Error('smtp down');},dataDir:'/tmp/splitfairy-api-tests',startWorker:false});
  const failed=await failing.inject({method:'POST',url:'/api/v1/auth/request',payload:{email:'admin@example.com'}});
  const unknown=await failing.inject({method:'POST',url:'/api/v1/auth/request',payload:{email:'stranger@example.com'}});
  expect([failed.statusCode,failed.json()]).toEqual([200,{ok:true}]);expect([unknown.statusCode,unknown.json()]).toEqual([200,{ok:true}]);
 });
});
describe('sign-in throttling per email',()=>{
 it('stops guessing after 10 wrong codes in an hour even when new codes are requested',async()=>{
  const store=new Store(new DatabaseSync(':memory:'));let last='';
  const target=await createApp({store,adminEmail:'admin@example.com',secret:'a very long integration test secret',sendMail:async(_t,_s,body)=>{last=body.match(/\b\d{6}\b/)?.[0]??'';},dataDir:'/tmp/splitfairy-api-tests',startWorker:false});
  let ip=0;const from=()=>`203.0.113.${++ip}`;
  for(let round=0;round<3;round++){
   await target.inject({method:'POST',url:'/api/v1/auth/request',remoteAddress:from(),payload:{email:'admin@example.com'}});
   for(let i=0;i<4;i++)await target.inject({method:'POST',url:'/api/v1/auth/verify',remoteAddress:from(),payload:{email:'admin@example.com',code:last==='000000'?'111111':'000000',name:'X'}});
  }
  await target.inject({method:'POST',url:'/api/v1/auth/request',remoteAddress:from(),payload:{email:'admin@example.com'}});
  const correct=await target.inject({method:'POST',url:'/api/v1/auth/verify',remoteAddress:from(),payload:{email:'admin@example.com',code:last,name:'X'}});
  expect(correct.statusCode).toBe(401);
 });
 it('sends at most five codes per address per hour',async()=>{
  const store=new Store(new DatabaseSync(':memory:'));let sent=0;
  const target=await createApp({store,adminEmail:'admin@example.com',secret:'a very long integration test secret',sendMail:async()=>{sent++;},dataDir:'/tmp/splitfairy-api-tests',startWorker:false});
  for(let i=0;i<8;i++)expect((await target.inject({method:'POST',url:'/api/v1/auth/request',remoteAddress:`198.51.100.${i}`,payload:{email:'admin@example.com'}})).statusCode).toBe(200);
  expect(sent).toBe(5);
 });
});
describe('receipt upload',()=>{
 it('accepts photos and refuses other image formats such as SVG',async()=>{
  const sharp=(await import('sharp')).default;
  const cookie=await login();const headers={cookie:`splitfairy_session=${cookie}`};
  const trip=(await app.inject({method:'POST',url:'/api/v1/trips',headers,payload:{name:'Italy',start:'2026-10-01',end:'2026-10-09'}})).json();
  const png=await sharp({create:{width:300,height:400,channels:3,background:'#fff'}}).png().toBuffer();
  const ok=await app.inject({method:'POST',url:`/api/v1/trips/${trip.id}/receipts`,headers,payload:{image:png.toString('base64')}});
  expect(ok.statusCode).toBe(201);expect(ok.json().status).toBe('queued');
  const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="#fff"/><text x="10" y="20">receipt text padding padding padding</text></svg>');
  expect((await app.inject({method:'POST',url:`/api/v1/trips/${trip.id}/receipts`,headers,payload:{image:svg.toString('base64')}})).statusCode).toBe(400);
 });
 it('takes a long receipt in several photos, and combines receipts uploaded one by one',async()=>{
  const sharp=(await import('sharp')).default;
  const cookie=await login();const headers={cookie:`splitfairy_session=${cookie}`};
  const trip=(await app.inject({method:'POST',url:'/api/v1/trips',headers,payload:{name:'Lisbon',start:'2026-10-01',end:'2026-10-09'}})).json();
  const photo=async(background:string)=>(await sharp({create:{width:300,height:400,channels:3,background}}).jpeg().toBuffer()).toString('base64');
  const long=await app.inject({method:'POST',url:`/api/v1/trips/${trip.id}/receipts`,headers,payload:{image:await photo('#fff'),more:[await photo('#eee')]}});
  expect(long.statusCode).toBe(201);expect(long.json().pages).toBe(2);
  const image=(page:number,id=long.json().id)=>app.inject({method:'GET',url:`/api/v1/trips/${trip.id}/receipts/${id}/image?page=${page}`,headers});
  expect((await image(2)).statusCode).toBe(200);expect((await image(3)).statusCode).toBe(400);
  // Two more photos uploaded as separate receipts belong to it: combine all three receipts into the first.
  const a=(await app.inject({method:'POST',url:`/api/v1/trips/${trip.id}/receipts`,headers,payload:{image:await photo('#ddd')}})).json();
  const b=(await app.inject({method:'POST',url:`/api/v1/trips/${trip.id}/receipts`,headers,payload:{image:await photo('#ccc')}})).json();
  const merged=await app.inject({method:'POST',url:`/api/v1/trips/${trip.id}/receipts/merge`,headers,payload:{ids:[long.json().id,a.id,b.id]}});
  expect(merged.statusCode).toBe(200);
  const receipts=merged.json().trip.receipts;
  expect(receipts).toHaveLength(1);expect(receipts[0]).toMatchObject({id:long.json().id,pages:4,status:'queued'});
  expect((await image(4)).statusCode).toBe(200);expect((await image(1,a.id)).statusCode).toBe(403);
  expect((await app.inject({method:'POST',url:`/api/v1/trips/${trip.id}/receipts/merge`,headers,payload:{ids:[long.json().id]}})).statusCode).toBe(400);
 });
});
describe('people with accounts',()=>{
 it('keeps participation independent from sign-in, invitation and acceptance',async()=>{
  const store=new Store(new DatabaseSync(':memory:'));const mails:{to:string;subject:string;body:string}[]=[];
  const a=await createApp({store,publicUrl:'http://splitfairy.example',adminEmail:'admin@example.com',secret:'a very long integration test secret',sendMail:async(to,subject,body)=>{mails.push({to,subject,body});},dataDir:'/tmp/splitfairy-api-tests',startWorker:false});
  const signIn=async(email:string)=>{await a.inject({method:'POST',url:'/api/v1/auth/request',payload:{email}});const code=mails.filter(m=>m.to===email).at(-1)!.body.match(/\b\d{6}\b/)![0];return (await a.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email,code,name:'X'}})).cookies.find(c=>c.name==='splitfairy_session')!.value;};
  const headers={cookie:`splitfairy_session=${await signIn('admin@example.com')}`,host:'splitfairy.example'};
  const trip=(await a.inject({method:'POST',url:'/api/v1/trips',headers,payload:{name:'Porto',start:'2026-10-01',end:'2026-10-05'}})).json();
  let n=0;const cmd=(entity:string,value:any,expectedVersion=0)=>a.inject({method:'POST',url:`/api/v1/trips/${trip.id}/commands`,headers,payload:{mutationId:`c${n++}`,entity,action:'save',expectedVersion,value:{version:0,...value}}});
  await cmd('family',{id:'f',name:'Silva',solo:false});
  const saved=await cmd('person',{id:'p1',name:'Bea',familyId:'f',weight:1,email:'Bea@Example.com'});
  expect(saved.statusCode).toBe(200);expect(saved.json().members).toHaveLength(1);
  expect(store.canLogin('bea@example.com','admin@example.com')).toBe(false);
  expect(mails.filter(m=>m.to==='bea@example.com')).toHaveLength(0);
  expect((await a.inject({method:'POST',url:`/api/v1/trips/${trip.id}/invites`,headers,payload:{email:'BEA@example.com'}})).statusCode).toBe(200);
  const invite=mails.find(m=>m.to==='bea@example.com')!;expect(invite.subject).toBe('Join Porto on Splitfairy');expect(invite.body).toContain('http://splitfairy.example');
  await cmd('person',{id:'p1',name:'Beatriz',familyId:'f',weight:1,email:'bea@example.com'},1);
  expect(mails.filter(m=>m.subject.startsWith('Join')).length).toBe(1);
  expect((await cmd('person',{id:'p2',name:'Tiago',familyId:'f',weight:.5,email:''})).statusCode).toBe(200);
  expect((await cmd('person',{id:'p3',name:'Copy',familyId:'f',weight:1,email:'bea@example.com'})).json().error).toMatch(/already uses/);
  const cookie='splitfairy_session='+await signIn('bea@example.com');
  expect((await a.inject({method:'GET',url:'/api/v1/trips',headers:{cookie}})).json()).toEqual([]);
  await acceptInvite(a,cookie,trip.id);
  const view=(await a.inject({method:'GET',url:`/api/v1/trips/${trip.id}`,headers})).json();
  expect(view.members).toContainEqual({email:'bea@example.com',role:'member',joined:true});
  expect(view.trip.people.find((p:any)=>p.id==='p2').email).toBe('');
 });
});
describe('full lifecycle of trips, access and expenses',()=>{
 async function setup(){
  const store=new Store(new DatabaseSync(':memory:'));const mails:{to:string;body:string}[]=[];
  const a=await createApp({store,adminEmail:'admin@example.com',secret:'a very long integration test secret',sendMail:async(to,_s,body)=>{mails.push({to,body});},dataDir:'/tmp/splitfairy-api-tests',startWorker:false});
  const signIn=async(email:string)=>{await a.inject({method:'POST',url:'/api/v1/auth/request',payload:{email}});const code=mails.filter(m=>m.to===email).at(-1)!.body.match(/\b\d{6}\b/)![0];return `splitfairy_session=${(await a.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email,code,name:email.split('@')[0]}})).cookies.find(c=>c.name==='splitfairy_session')!.value}`;};
  const admin=await signIn('admin@example.com');
  const trip=(await a.inject({method:'POST',url:'/api/v1/trips',headers:{cookie:admin},payload:{name:'Porto',start:'2026-10-01',end:'2026-10-05'}})).json();
  let n=0;const cmd=(cookie:string,entity:string,action:'save'|'delete',value:any,expectedVersion=0)=>a.inject({method:'POST',url:`/api/v1/trips/${trip.id}/commands`,headers:{cookie},payload:{mutationId:`m${n++}`,entity,action,expectedVersion,value}});
  return {a,admin,trip,cmd,signIn,store};
 }
 it('marks invalid ledgers in trip lists and withholds repayment advice',async()=>{
  const {a,admin,trip,store}=await setup();
  trip.payments=[{id:'p',from:'unknown',to:'missing',amount:3,date:'2026-10-04'}];
  store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),trip.id);
  const headers={cookie:admin};
  expect((await a.inject({method:'GET',url:'/api/v1/trips',headers})).json()).toMatchObject([{settle:{valid:false,open:true}}]);
  const result=await a.inject({method:'GET',url:'/api/v1/trips/'+trip.id+'/settlement',headers});
  expect(result.statusCode).toBe(400);
  expect(result.json().error).toMatch(/invalid balances/i);
 });
 it('edits trip dates, refuses impossible ones, and deletes only trips without money',async()=>{
  const {a,admin,trip,cmd}=await setup();
  const moved=await cmd(admin,'trip','save',{name:'Porto & Douro',start:'2026-10-02',end:'2026-10-09'},0);
  expect(moved.json().trip).toMatchObject({name:'Porto & Douro',start:'2026-10-02',end:'2026-10-09'});
  expect((await cmd(admin,'trip','save',{start:'2026-10-10',end:'2026-10-01'},moved.json().trip.version)).statusCode).toBe(400);
  await cmd(admin,'family','save',{id:'f',name:'Silva',version:0});
  await cmd(admin,'payment','save',{id:'p',from:'f',to:'f',amount:5,date:'2026-10-02',version:0});
  await cmd(admin,'family','save',{id:'g',name:'Weber',version:0});
  await cmd(admin,'payment','save',{id:'p',from:'f',to:'g',amount:500,date:'2026-10-02',version:0});
  expect((await a.inject({method:'DELETE',url:`/api/v1/trips/${trip.id}`,headers:{cookie:admin}})).json().error).toMatch(/archived, not deleted/);
  await cmd(admin,'payment','delete',{id:'p'},1);
  expect((await a.inject({method:'DELETE',url:`/api/v1/trips/${trip.id}`,headers:{cookie:admin}})).statusCode).toBe(200);
  expect((await a.inject({method:'GET',url:`/api/v1/trips/${trip.id}`,headers:{cookie:admin}})).statusCode).toBe(403);
 });
 it('lets organizers change roles and revoke access but never lose the last organizer',async()=>{
  const {a,admin,trip,cmd,signIn}=await setup();
  await cmd(admin,'family','save',{id:'f',name:'Silva',version:0});
  await cmd(admin,'person','save',{id:'b',name:'Bea',familyId:'f',weight:1,email:'bea@example.com',version:0});
  await a.inject({method:'POST',url:`/api/v1/trips/${trip.id}/invites`,headers:{cookie:admin},payload:{email:'bea@example.com'}});
  const bea=await signIn('bea@example.com');
  await acceptInvite(a,bea,trip.id);
  expect((await a.inject({method:'PUT',url:`/api/v1/trips/${trip.id}/members/bea%40example.com`,headers:{cookie:bea},payload:{role:'organizer'}})).statusCode).toBe(403);
  expect((await a.inject({method:'PUT',url:`/api/v1/trips/${trip.id}/members/admin%40example.com`,headers:{cookie:admin},payload:{role:'member'}})).json().error).toMatch(/at least one organizer/);
  const promoted=await a.inject({method:'PUT',url:`/api/v1/trips/${trip.id}/members/bea%40example.com`,headers:{cookie:admin},payload:{role:'organizer'}});
  expect(promoted.json().members).toContainEqual({email:'bea@example.com',role:'organizer',joined:true});
  expect((await a.inject({method:'DELETE',url:`/api/v1/trips/${trip.id}/members/admin%40example.com`,headers:{cookie:admin}})).json().error).toMatch(/your own access/);
  await a.inject({method:'DELETE',url:`/api/v1/trips/${trip.id}/members/bea%40example.com`,headers:{cookie:admin}});
  expect((await cmd(admin,'person','save',{id:'b',name:'Bea',familyId:'f',weight:.5,email:'bea@example.com'},1)).statusCode).toBe(200);
  expect((await a.inject({method:'GET',url:'/api/v1/invites',headers:{cookie:bea}})).json()).toEqual([]);
  expect((await a.inject({method:'GET',url:`/api/v1/trips/${trip.id}`,headers:{cookie:bea}})).statusCode).toBe(403);
 });
 it('replays a repayment once but refuses changed requests under the same key',async()=>{
  const {a,admin,trip,cmd}=await setup();
  for(const id of ['a','b'])await cmd(admin,'family','save',{id,name:id});
  const payload={mutationId:'stable',action:'save',entity:'payment',expectedVersion:0,value:{id:'payment',from:'a',to:'b',amount:501,date:'2026-10-01'}};
  const send=(body=payload)=>a.inject({method:'POST',url:`/api/v1/trips/${trip.id}/commands`,headers:{cookie:admin},payload:body});
  const [first,replay]=await Promise.all([send(),send()]);
  expect(first.statusCode).toBe(200);
  expect(replay.json().trip).toEqual(first.json().trip);
  expect(first.json().trip.payments).toHaveLength(1);
  expect((await send({...payload,value:{...payload.value,amount:502}})).statusCode).toBe(409);
  expect((await send({...payload,mutationId:'new'})).statusCode).toBe(409);
  expect((await send({...payload,entity:'shopping'})).statusCode).toBe(409);
 });
 it('edits, voids and restores an expense with the balances following',async()=>{
  const {a,admin,trip,cmd,signIn}=await setup();
  await cmd(admin,'family','save',{id:'f',name:'Silva',version:0});await cmd(admin,'family','save',{id:'g',name:'Weber',version:0});
  await cmd(admin,'person','save',{id:'p1',name:'Ana',familyId:'f',weight:1,version:0});await cmd(admin,'person','save',{id:'p2',name:'Ben',familyId:'g',weight:1,version:0});
  const expense=(total:number)=>({id:'x',title:'Taxi',date:'2026-10-02',category:'transport',total,payers:[{familyId:'g',amount:total}],lines:[{id:'l',label:'Taxi',amount:total,splits:[{amount:total,eventId:null,weights:[{id:'p1',weight:1},{id:'p2',weight:1}],fixed:[]}]}],notes:'',receiptIds:[],status:'posted',version:0});
  const settle=async()=>(await a.inject({method:'GET',url:`/api/v1/trips/${trip.id}/settlement`,headers:{cookie:admin}})).json().balances;
  await cmd(admin,'expense','save',expense(3000));expect(await settle()).toEqual({f:-1500,g:1500});
  await cmd(admin,'expense','save',expense(4000),1);expect(await settle()).toEqual({f:-2000,g:2000});
  await cmd(admin,'expense','save',{...expense(4000),status:'void'},2);expect(await settle()).toEqual({f:0,g:0});
  await cmd(admin,'expense','save',expense(4000),3);expect(await settle()).toEqual({f:-2000,g:2000});
  const revisions=(cookie:string,id=trip.id)=>a.inject({method:'GET',url:`/api/v1/trips/${id}/expenses/x/revisions`,headers:{cookie}});
  const history=await revisions(admin);
  expect(history.statusCode).toBe(200);
  expect(history.headers['cache-control']).toBe('no-store');
  expect(history.json()).toMatchObject([
   {expense:{version:3,status:'void',total:4000}},
   {expense:{version:2,status:'posted',total:4000}},
   {expense:{version:1,total:3000,payers:[{familyId:'g',amount:3000}],allocations:[{familyId:'f',amount:1500},{familyId:'g',amount:1500}]},changedBy:'admin',changedAt:expect.any(String)},
  ]);
  const email='viewer@example.com';
  await a.inject({method:'POST',url:`/api/v1/trips/${trip.id}/invites`,headers:{cookie:admin},payload:{email,role:'viewer'}});
  const viewer=await signIn(email);
  expect((await revisions(viewer)).statusCode).toBe(403);
  await acceptInvite(a,viewer,trip.id);
  expect((await revisions(viewer)).json()).toEqual(history.json());
  const other=(await a.inject({method:'POST',url:'/api/v1/trips',headers:{cookie:admin},payload:{name:'Second',start:'2026-10-01',end:'2026-10-05'}})).json();
  expect((await revisions(admin,other.id)).statusCode).toBe(403);
  await a.inject({method:'DELETE',url:`/api/v1/trips/${trip.id}/members/${email}`,headers:{cookie:admin}});
  expect((await revisions(viewer)).statusCode).toBe(403);
 });
 it('signing out ends the session on the server',async()=>{
  const {a,admin}=await setup();
  expect((await a.inject({method:'POST',url:'/api/v1/auth/logout',headers:{cookie:admin}})).statusCode).toBe(200);
  expect((await a.inject({method:'GET',url:'/api/v1/trips',headers:{cookie:admin}})).statusCode).toBe(401);
 });
});
describe('forgiving code entry',()=>{
 it('accepts a code copied with spaces or a full stop, trims the address, and puts the code in the subject',async()=>{
  const store=new Store(new DatabaseSync(':memory:'));const mails:{subject:string;body:string}[]=[];
  const a=await createApp({store,adminEmail:'admin@example.com',secret:'a very long integration test secret',sendMail:async(_t,subject,body)=>{mails.push({subject,body});},dataDir:'/tmp/splitfairy-api-tests',startWorker:false});
  await a.inject({method:'POST',url:'/api/v1/auth/request',payload:{email:' Admin@Example.com '}});
  const code=mails[0].subject.match(/^\d{6}/)![0];
  expect(mails[0].body).toContain(`\n\n${code}\n\n`);expect(mails[0].body).toContain('30 minutes');
  const res=await a.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email:'admin@example.com ',code:` ${code.slice(0,3)} ${code.slice(3)}.`,name:'Jonas'}});
  expect(res.statusCode).toBe(200);
 });
});
describe('first sign-in and names',()=>{
 it('marks the first sign-in, derives a starting name from the address, and lets people rename themselves',async()=>{
  const store=new Store(new DatabaseSync(':memory:'));const mails:{to:string;subject:string}[]=[];
  const a=await createApp({store,adminEmail:'jonas.linden@example.com',secret:'a very long integration test secret',sendMail:async(to,subject)=>{mails.push({to,subject});},dataDir:'/tmp/splitfairy-api-tests',startWorker:false});
  const signIn=async()=>{await a.inject({method:'POST',url:'/api/v1/auth/request',payload:{email:'jonas.linden@example.com'}});const code=mails.at(-1)!.subject.slice(0,6);return a.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email:'jonas.linden@example.com',code}});};
  const first=await signIn();expect(first.json()).toMatchObject({name:'Jonas Linden',isNew:true});
  const cookie=`splitfairy_session=${first.cookies.find(c=>c.name==='splitfairy_session')!.value}`;
  expect((await a.inject({method:'PUT',url:'/api/v1/me',headers:{cookie},payload:{name:'Jonas'}})).json().name).toBe('Jonas');
  expect((await a.inject({method:'PUT',url:'/api/v1/me',headers:{cookie},payload:{name:'  '}})).statusCode).toBe(400);
  expect((await signIn()).json()).toMatchObject({name:'Jonas',isNew:false});
 });
});
describe('photos of places',()=>{
 it('lets everyone add photos to a stay, keeps removal to the author or an organizer, and cleans up files',async()=>{
  const sharp=(await import('sharp')).default;const {mkdtempSync,readdirSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
  const dataDir=mkdtempSync(join(tmpdir(),'splitfairy-photos-'));
  const store=new Store(new DatabaseSync(':memory:'));const mails:{to:string;body:string}[]=[];
  const a=await createApp({store,adminEmail:'admin@example.com',secret:'a very long integration test secret',sendMail:async(to,_subject,body)=>{mails.push({to,body});},dataDir,startWorker:false});
  const signIn=async(email:string)=>{await a.inject({method:'POST',url:'/api/v1/auth/request',payload:{email}});const code=mails.filter(m=>m.to===email).at(-1)!.body.match(/\b\d{6}\b/)![0];return {host:'splitfairy.example',cookie:`splitfairy_session=${(await a.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email,code,name:'X'}})).cookies.find(c=>c.name==='splitfairy_session')!.value}`};};
  const admin=await signIn('admin@example.com');
  const trip=(await a.inject({method:'POST',url:'/api/v1/trips',headers:admin,payload:{name:'Lisbon',start:'2026-10-01',end:'2026-10-05'}})).json();
  let n=0;const cmd=(action:'save'|'delete',entity:string,value:any,expectedVersion=0)=>a.inject({method:'POST',url:`/api/v1/trips/${trip.id}/commands`,headers:admin,payload:{mutationId:`m${n++}`,entity,action,expectedVersion,value:{version:0,...value}}});
  await cmd('save','family',{id:'f',name:'Silva',solo:false});await cmd('save','person',{id:'p',name:'Bea',familyId:'f',weight:1,email:'bea@example.com'});
  await cmd('save','stay',{id:'house',name:'Casa das Dunas',from:'2026-10-01',to:'2026-10-05'});
  await a.inject({method:'POST',url:`/api/v1/trips/${trip.id}/invites`,headers:admin,payload:{email:'bea@example.com'}});
  const bea=await signIn('bea@example.com');
  await acceptInvite(a,bea.cookie,trip.id);
  const jpeg=(await sharp({create:{width:2400,height:1600,channels:3,background:'#3a7ca5'}}).jpeg().toBuffer()).toString('base64');
  const upload=(headers:any,stayId='house',uploadId?:string)=>a.inject({method:'POST',url:`/api/v1/trips/${trip.id}/photos`,headers,payload:{image:jpeg,stayId,...(uploadId?{uploadId}:{})}});

  const byBea=await upload(bea,'house','6f1c1f65-0d0b-4a53-8a55-6f1f1f1f1f1f');expect(byBea.statusCode).toBe(201);
  expect((await upload(bea,'house','6f1c1f65-0d0b-4a53-8a55-6f1f1f1f1f1f')).json().id).toBe(byBea.json().id);
  const byAdmin=(await upload(admin)).json();
  expect((await upload(admin,'nope')).statusCode).toBe(400);
  expect((await a.inject({method:'POST',url:`/api/v1/trips/${trip.id}/photos`,headers:bea,payload:{image:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400"/></svg>').toString('base64'),stayId:'house'}})).statusCode).toBe(400);
  const view=(await a.inject({method:'GET',url:`/api/v1/trips/${trip.id}`,headers:admin})).json();
  expect(view.trip.photos.map((p:any)=>p.id)).toEqual([byBea.json().id,byAdmin.id]);
  expect((await a.inject({method:'GET',url:'/api/v1/trips',headers:admin})).json()[0].cover).toBe(byBea.json().id);

  const full=await a.inject({method:'GET',url:`/api/v1/trips/${trip.id}/photos/${byAdmin.id}`,headers:bea});
  expect(full.headers['content-type']).toBe('image/jpeg');expect((await sharp(full.rawPayload).metadata()).width).toBe(1600);
  const thumb=await a.inject({method:'GET',url:`/api/v1/trips/${trip.id}/photos/${byAdmin.id}?size=thumb`,headers:bea});
  expect(await sharp(thumb.rawPayload).metadata()).toMatchObject({width:480,height:360});
  expect((await a.inject({method:'GET',url:`/api/v1/trips/${trip.id}/photos/${byAdmin.id}`})).statusCode).toBe(401);

  expect((await a.inject({method:'DELETE',url:`/api/v1/trips/${trip.id}/photos/${byAdmin.id}`,headers:bea})).statusCode).toBe(403);
  expect((await a.inject({method:'DELETE',url:`/api/v1/trips/${trip.id}/photos/${byBea.json().id}`,headers:bea})).json().trip.photos).toHaveLength(1);
  expect(readdirSync(join(dataDir,'photos',trip.id)).sort()).toEqual([`${byAdmin.id}-thumb.jpg`,`${byAdmin.id}.jpg`]);

  // Plans (e.g. a dinner) can have photos too; they go when the plan goes.
  await cmd('save','event',{id:'dinner',title:'Cataplana',date:'2026-10-02',kind:'dinner',participants:[]});
  const dish=await a.inject({method:'POST',url:`/api/v1/trips/${trip.id}/photos`,headers:bea,payload:{image:jpeg,eventId:'dinner'}});
  expect(dish.statusCode).toBe(201);expect(dish.json().eventId).toBe('dinner');
  expect((await a.inject({method:'POST',url:`/api/v1/trips/${trip.id}/photos`,headers:bea,payload:{image:jpeg,eventId:'dinner',stayId:'house'}})).statusCode).toBe(400);
  const ev=(await a.inject({method:'GET',url:`/api/v1/trips/${trip.id}`,headers:admin})).json().trip.events[0];
  expect((await cmd('delete','event',{id:'dinner'},ev.version)).json().trip.photos.some((p:any)=>p.eventId)).toBe(false);
  expect(readdirSync(join(dataDir,'photos',trip.id)).some(f=>f.startsWith(dish.json().id))).toBe(false);
  // Deleting the stay takes its photos and their files with it.
  await upload(bea);
  const stay=(await a.inject({method:'GET',url:`/api/v1/trips/${trip.id}`,headers:admin})).json().trip.stays[0];
  expect((await cmd('delete','stay',{id:'house'},stay.version)).json().trip.photos).toEqual([]);
  expect(readdirSync(join(dataDir,'photos',trip.id))).toEqual([]);
 });
});
describe('restaurant address lookup',()=>{
 it('asks the place search with the name and returns up to five places, only for signed-in people',async()=>{
  const {createServer}=await import('node:http');const seen:string[]=[];
  const server=createServer((req,res)=>{seen.push(`${req.url} ${req.headers['user-agent']}`);res.setHeader('content-type','application/json');res.end(JSON.stringify(Array.from({length:7},(_,i)=>({name:i?'':'Tasca do Chico',display_name:i?`Tasca ${i}, Rua do Diário de Notícias 39, Lisboa`:'Tasca do Chico, 39, Rua do Diário de Notícias, Lisboa'}))));});
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',()=>r()));const port=(server.address() as {port:number}).port;
  const store=new Store(new DatabaseSync(':memory:'));let mailed='';
  const a=await createApp({store,adminEmail:'admin@example.com',secret:'a very long integration test secret',sendMail:async(_to,_s,body)=>{mailed=body;},dataDir:'/tmp/splitfairy-api-tests',startWorker:false,placesUrl:`http://127.0.0.1:${port}/search`});
  await a.inject({method:'POST',url:'/api/v1/auth/request',payload:{email:'admin@example.com'}});
  const cookie=(await a.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email:'admin@example.com',code:mailed.match(/\b\d{6}\b/)![0],name:'A'}})).cookies.find(c=>c.name==='splitfairy_session')!.value;
  expect((await a.inject({method:'GET',url:'/api/v1/places?q=Tasca%20do%20Chico'})).statusCode).toBe(401);
  const found=await a.inject({method:'GET',url:'/api/v1/places?q=Tasca%20do%20Chico%20Lisboa',headers:{cookie:`splitfairy_session=${cookie}`}});
  expect(found.statusCode).toBe(200);expect(found.json()).toHaveLength(5);
  expect(found.json()[0]).toEqual({name:'Tasca do Chico',address:'39, Rua do Diário de Notícias, Lisboa'});
  expect(found.json()[1].name).toBe('Tasca 1');
  expect(seen[0]).toMatch(/q=Tasca\+do\+Chico\+Lisboa.*format=jsonv2.*limit=5.* Splitfairy/);
  expect((await a.inject({method:'GET',url:'/api/v1/places?q=ab',headers:{cookie:`splitfairy_session=${cookie}`}})).statusCode).toBe(400);
  server.close();
 });
});
describe('stay documents',()=>{
 it('accepts PDFs, images and text by content, serves them as downloads, and cleans up with the stay',async()=>{
  const {mkdtempSync,readdirSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
  const dataDir=mkdtempSync(join(tmpdir(),'splitfairy-files-'));const store=new Store(new DatabaseSync(':memory:'));const mails:{to:string;body:string}[]=[];
  const a=await createApp({store,adminEmail:'admin@example.com',secret:'a very long integration test secret',sendMail:async(to,_s,body)=>{mails.push({to,body});},dataDir,startWorker:false});
  const signIn=async(email:string)=>{await a.inject({method:'POST',url:'/api/v1/auth/request',payload:{email}});const code=mails.filter(m=>m.to===email).at(-1)!.body.match(/\b\d{6}\b/)![0];return {host:'splitfairy.example',cookie:`splitfairy_session=${(await a.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email,code,name:'X'}})).cookies.find(c=>c.name==='splitfairy_session')!.value}`};};
  const admin=await signIn('admin@example.com');
  const trip=(await a.inject({method:'POST',url:'/api/v1/trips',headers:admin,payload:{name:'Lisbon',start:'2026-10-01',end:'2026-10-05'}})).json();
  let n=0;const cmd=(action:'save'|'delete',entity:string,value:any,expectedVersion=0)=>a.inject({method:'POST',url:`/api/v1/trips/${trip.id}/commands`,headers:admin,payload:{mutationId:`f${n++}`,entity,action,expectedVersion,value:{version:0,...value}}});
  await cmd('save','family',{id:'f',name:'Silva',solo:false});await cmd('save','person',{id:'p',name:'Bea',familyId:'f',weight:1,email:'bea@example.com'});
  const saved=await cmd('save','stay',{id:'house',name:'Casa',from:'2026-10-01',to:'2026-10-05',url:'https://www.airbnb.com/rooms/1',schedule:[{id:'s1',familyId:'f',arriveDate:'2026-10-02',arriveTime:'18:00'}]});
  expect(saved.json().trip.stays[0]).toMatchObject({url:'https://www.airbnb.com/rooms/1',schedule:[{familyId:'f',personId:null,arriveDate:'2026-10-02',arriveTime:'18:00'}]});
  expect((await cmd('save','stay',{id:'bad',name:'X',from:'2026-10-01',to:'2026-10-02',url:'javascript:alert(1)'})).statusCode).toBe(400);
  expect((await cmd('save','stay',{id:'bad',name:'X',from:'2026-10-01',to:'2026-10-02',schedule:[{id:'s',familyId:'ghost'}]})).json().error).toMatch(/Unknown family/);
  await a.inject({method:'POST',url:`/api/v1/trips/${trip.id}/invites`,headers:admin,payload:{email:'bea@example.com'}});
  const bea=await signIn('bea@example.com');
  await acceptInvite(a,bea.cookie,trip.id);
  const upload=(headers:any,name:string,data:Buffer)=>a.inject({method:'POST',url:`/api/v1/trips/${trip.id}/files`,headers,payload:{stayId:'house',name,data:data.toString('base64')}});
  const pdf=await upload(bea,'../../Booking confirmation.pdf',Buffer.from('%PDF-1.4\n% booking\n'));
  expect(pdf.statusCode).toBe(201);expect(pdf.json()).toMatchObject({name:'Booking confirmation.pdf',mime:'application/pdf'});
  const notes=(await upload(admin,'wifi.txt',Buffer.from('Wi-Fi: Dunas2026\n'))).json();expect(notes.mime).toBe('text/plain; charset=utf-8');
  // Content decides the type: an SVG or HTML page is refused even when named .pdf.
  expect((await upload(bea,'x.pdf',Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>\u0000'))).statusCode).toBe(400);
  expect((await upload(bea,'x.bin',Buffer.from([0,1,2,3,4,5]))).statusCode).toBe(400);
  const got=await a.inject({method:'GET',url:`/api/v1/trips/${trip.id}/files/${pdf.json().id}`,headers:admin});
  expect(got.headers['content-type']).toBe('application/pdf');expect(got.headers['content-disposition']).toMatch(/^attachment; filename="Booking confirmation.pdf"/);expect(got.body.startsWith('%PDF-')).toBe(true);
  expect((await a.inject({method:'GET',url:`/api/v1/trips/${trip.id}/files/${pdf.json().id}`})).statusCode).toBe(401);
  expect((await a.inject({method:'DELETE',url:`/api/v1/trips/${trip.id}/files/${notes.id}`,headers:bea})).statusCode).toBe(403);
  expect((await a.inject({method:'DELETE',url:`/api/v1/trips/${trip.id}/files/${pdf.json().id}`,headers:bea})).json().trip.files).toHaveLength(1);
  expect(readdirSync(join(dataDir,'files',trip.id))).toEqual([notes.id]);
  // Removing the family drops its arrival row; removing the stay takes its files.
  const stay=(await a.inject({method:'GET',url:`/api/v1/trips/${trip.id}`,headers:admin})).json().trip.stays[0];
  expect((await cmd('delete','stay',{id:'house'},stay.version)).json().trip.files).toEqual([]);
  expect(readdirSync(join(dataDir,'files',trip.id))).toEqual([]);
 });
});
describe('sign-up mode',()=>{
 it('lets only people in a trip sign in unless the admin opens sign-up',async()=>{
  const store=new Store(new DatabaseSync(':memory:'));const mails:{to:string;body:string}[]=[];
  const a=await createApp({store,adminEmail:'admin@example.com',secret:'a very long integration test secret',sendMail:async(to,_s,body)=>{mails.push({to,body});},dataDir:'/tmp/splitfairy-api-tests',startWorker:false,authRateLimitFactor:100});
  const request=async(email:string)=>{const before=mails.length;await a.inject({method:'POST',url:'/api/v1/auth/request',payload:{email}});return mails.length>before;};
  const signIn=async(email:string)=>{await request(email);const code=mails.filter(m=>m.to===email).at(-1)!.body.match(/\b\d{6}\b/)![0];return {host:'splitfairy.example',cookie:`splitfairy_session=${(await a.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email,code,name:'X'}})).cookies.find(c=>c.name==='splitfairy_session')!.value}`};};
  expect((await a.inject({method:'GET',url:'/api/v1/config'})).json()).toEqual({signupOpen:false});
  expect(await request('stranger@example.com')).toBe(false);
  const admin=await signIn('admin@example.com');
  const trip=(await a.inject({method:'POST',url:'/api/v1/trips',headers:admin,payload:{name:'Porto',start:'2026-10-01',end:'2026-10-05'}})).json();
  let n=0;const cmd=(action:'save'|'delete',entity:string,value:any,expectedVersion=0)=>a.inject({method:'POST',url:`/api/v1/trips/${trip.id}/commands`,headers:admin,payload:{mutationId:`s${n++}`,entity,action,expectedVersion,value:{version:0,...value}}});
  await cmd('save','family',{id:'f',name:'Silva',solo:false});
  // A contact address alone is insufficient.
  await cmd('save','person',{id:'p',name:'Bea',familyId:'f',weight:1,email:'bea@example.com'});
  await a.inject({method:'POST',url:`/api/v1/trips/${trip.id}/invites`,headers:admin,payload:{email:'bea@example.com'}});
  const bea=await signIn('bea@example.com');expect(bea.cookie).toMatch(/splitfairy_session=.+/);
  await acceptInvite(a,bea.cookie,trip.id);
  // Taken off the trip (and no longer a member): no more codes, although the account exists.
  const person=(await a.inject({method:'GET',url:`/api/v1/trips/${trip.id}`,headers:admin})).json().trip.people[0];
  await cmd('save','person',{...person,email:''},person.version);
  await a.inject({method:'DELETE',url:`/api/v1/trips/${trip.id}/members/bea%40example.com`,headers:admin});
  expect(await request('bea@example.com')).toBe(false);
  // Only the admin can open sign-up; then anyone gets a code and can start a trip.
  expect((await a.inject({method:'PUT',url:'/api/v1/admin/settings',headers:bea,payload:{signupOpen:true}})).statusCode).toBe(403);
  expect((await a.inject({method:'PUT',url:'/api/v1/admin/settings',headers:admin,payload:{signupOpen:true}})).json()).toEqual({signupOpen:true});
  expect((await a.inject({method:'GET',url:'/api/v1/config'})).json()).toEqual({signupOpen:true});
  const stranger=await signIn('stranger@example.com');
  expect((await a.inject({method:'POST',url:'/api/v1/trips',headers:stranger,payload:{name:'Mine',start:'2026-11-01',end:'2026-11-03'}})).statusCode).toBe(201);
 });
});
describe('private packing items',()=>{
 it('are only sent to their own family, and others cannot read, change or create them',async()=>{
  const store=new Store(new DatabaseSync(':memory:'));const mails:{to:string;body:string}[]=[];
  const a=await createApp({store,adminEmail:'admin@example.com',secret:'a very long integration test secret',sendMail:async(to,_s,body)=>{mails.push({to,body});},dataDir:'/tmp/splitfairy-api-tests',startWorker:false,authRateLimitFactor:100});
  const signIn=async(email:string)=>{await a.inject({method:'POST',url:'/api/v1/auth/request',payload:{email}});const code=mails.filter(m=>m.to===email).at(-1)!.body.match(/\b\d{6}\b/)![0];return {host:'splitfairy.example',cookie:`splitfairy_session=${(await a.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email,code,name:'X'}})).cookies.find(c=>c.name==='splitfairy_session')!.value}`};};
  const admin=await signIn('admin@example.com');
  const trip=(await a.inject({method:'POST',url:'/api/v1/trips',headers:admin,payload:{name:'Algarve',start:'2026-10-01',end:'2026-10-05'}})).json();
  let n=0;const cmd=(headers:any,action:'save'|'delete',entity:string,value:any,expectedVersion=0)=>a.inject({method:'POST',url:`/api/v1/trips/${trip.id}/commands`,headers,payload:{mutationId:`g${n++}`,entity,action,expectedVersion,value:{version:0,...value}}});
  await cmd(admin,'save','family',{id:'U',name:'Linden',solo:false});await cmd(admin,'save','family',{id:'M',name:'Rowan',solo:false});
  await cmd(admin,'save','person',{id:'m',name:'Jonas',familyId:'U',weight:1,email:'admin@example.com'});
  await cmd(admin,'save','person',{id:'w',name:'Theo',familyId:'M',weight:1,email:'theo@example.com'});
  await a.inject({method:'POST',url:`/api/v1/trips/${trip.id}/invites`,headers:admin,payload:{email:'theo@example.com'}});
  const theo=await signIn('theo@example.com');
  await acceptInvite(a,theo.cookie,trip.id);
  expect((await cmd(admin,'save','gear',{id:'u1',text:'Underwear',familyId:'U',visibility:'family'})).statusCode).toBe(200);
  await cmd(admin,'save','gear',{id:'g1',text:'Grill',familyId:'U'});
  const texts=async(headers:any)=>(await a.inject({method:'GET',url:`/api/v1/trips/${trip.id}`,headers})).json().trip.gear.map((g:any)=>g.text).sort();
  expect(await texts(admin)).toEqual(['Grill','Underwear']);
  expect(await texts(theo)).toEqual(['Grill']);
  // The command response is filtered too.
  expect((await cmd(theo,'save','gear',{id:'w1',text:'Tent',familyId:'M'})).json().trip.gear.map((g:any)=>g.text)).not.toContain('Underwear');
  // Theo cannot change or delete it, and cannot make items private for another family.
  expect((await cmd(theo,'save','gear',{id:'u1',text:'Mine now',familyId:'M'},1)).json().error).toBe('Item not found');
  expect((await cmd(theo,'delete','gear',{id:'u1'},1)).json().error).toBe('Item not found');
  expect((await cmd(theo,'save','gear',{id:'w2',text:'Secret',familyId:'U',visibility:'family'})).json().error).toMatch(/own family/);
  expect((await cmd(admin,'save','gear',{id:'x',text:'Nobody',visibility:'family'})).statusCode).toBe(400);
 });
});
describe('admin sign-in links',()=>{
 it('are made by the admin only, can be looked at without being used, and work exactly once',async()=>{
  const store=new Store(new DatabaseSync(':memory:'));const mails:{to:string;body:string}[]=[];
  const a=await createApp({store,adminEmail:'admin@example.com',secret:'a very long integration test secret',sendMail:async(to,_s,body)=>{mails.push({to,body});},dataDir:'/tmp/splitfairy-api-tests',startWorker:false,authRateLimitFactor:100,publicUrl:'https://trips.example'});
  const signIn=async(email:string)=>{await a.inject({method:'POST',url:'/api/v1/auth/request',payload:{email}});const code=mails.filter(m=>m.to===email).at(-1)!.body.match(/\b\d{6}\b/)![0];return {host:'splitfairy.example',cookie:`splitfairy_session=${(await a.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email,code,name:'X'}})).cookies.find(c=>c.name==='splitfairy_session')!.value}`};};
  const admin=await signIn('admin@example.com');
  const trip=(await a.inject({method:'POST',url:'/api/v1/trips',headers:admin,payload:{name:'Porto',start:'2026-10-01',end:'2026-10-05'}})).json();
  const cmd=(entity:string,value:any)=>a.inject({method:'POST',url:`/api/v1/trips/${trip.id}/commands`,headers:admin,payload:{mutationId:`k${Math.random()}`.replace('.',''),entity,action:'save',expectedVersion:0,value:{version:0,...value}}});
  await cmd('family',{id:'f',name:'Silva',solo:false});await cmd('person',{id:'p',name:'Bea',familyId:'f',weight:1,email:'bea@example.com'});
  await a.inject({method:'POST',url:`/api/v1/trips/${trip.id}/invites`,headers:admin,payload:{email:'bea@example.com'}});
  const make=(headers:any,email:string,valid='24h')=>a.inject({method:'POST',url:'/api/v1/admin/magic-links',headers,payload:{email,valid}});
  // Someone who cannot sign in gets no link.
  expect((await make(admin,'stranger@example.com')).json().error).toMatch(/cannot sign in/);
  const first=(await make(admin,'bea@example.com')).json();
  expect(first.url).toMatch(/^https:\/\/trips\.example\/login#[A-Za-z0-9_-]{43}$/);
  const token=first.url.split('#')[1];
  // A newer link replaces the older one.
  const second=(await make(admin,'bea@example.com','1h')).json(),token2=second.url.split('#')[1];
  expect((await a.inject({method:'POST',url:'/api/v1/auth/magic/peek',payload:{token}})).statusCode).toBe(401);
  // Looking does not use it up; using it signs in (new account) once.
  expect((await a.inject({method:'POST',url:'/api/v1/auth/magic/peek',payload:{token:token2}})).json()).toEqual({email:'bea@example.com'});
  const used=await a.inject({method:'POST',url:'/api/v1/auth/magic',payload:{token:token2}});
  expect(used.statusCode).toBe(200);expect(used.json()).toMatchObject({email:'bea@example.com',isNew:true});
  const cookie=`splitfairy_session=${used.cookies.find(c=>c.name==='splitfairy_session')!.value}`;
  expect((await a.inject({method:'GET',url:`/api/v1/trips/${trip.id}`,headers:{cookie}})).statusCode).toBe(403);
  await acceptInvite(a,cookie,trip.id);
  expect((await a.inject({method:'GET',url:`/api/v1/trips/${trip.id}`,headers:{cookie}})).statusCode).toBe(200);
  expect((await a.inject({method:'POST',url:'/api/v1/auth/magic',payload:{token:token2}})).statusCode).toBe(401);
  // Only the admin, signed in to the app, can make links.
  expect((await make({cookie,host:'splitfairy.example'},'bea@example.com')).statusCode).toBe(403);
  const pat=(await a.inject({method:'POST',url:'/api/v1/me/tokens',headers:admin,payload:{name:'t'}})).json().token;
  expect((await make({authorization:`Bearer ${pat}`},'bea@example.com')).statusCode).toBe(401);
  // Expired links do not work.
  const old=(await make(admin,'bea@example.com')).json().url.split('#')[1];
  store.db.prepare('UPDATE magic_links SET expires=?').run(Date.now()-1);
  expect((await a.inject({method:'POST',url:'/api/v1/auth/magic',payload:{token:old}})).statusCode).toBe(401);
 });
});
describe('scoped trip access',()=>{
 it('requires explicit acceptance per trip, binds the account, enforces viewer permissions and revokes streams',async()=>{
  const admin={cookie:'splitfairy_session='+await login()};
  const create=async(currency:string)=>(await app.inject({method:'POST',url:'/api/v1/trips',headers:admin,payload:{name:'US',start:'2026-10-01',end:'2026-10-02',currency}}));
  expect((await create('GBP')).statusCode).toBe(400);
  const a=(await create('USD')).json(),b=(await create('EUR')).json();
  const url='/api/v1/trips/'+a.id;
  const email='viewer@example.com';
  for(const trip of [a,b])expect((await app.inject({method:'POST',url:'/api/v1/trips/'+trip.id+'/invites',headers:admin,payload:{email,role:'viewer'}})).statusCode).toBe(200);
  const headers={cookie:'splitfairy_session='+await login(email)};
  const invitations=(await app.inject({method:'GET',url:'/api/v1/invites',headers})).json();
  expect(invitations).toHaveLength(2);
  const response=(tripId:string,action:string,h=headers)=>app.inject({method:'POST',url:'/api/v1/invites/'+invitations.find((i:any)=>i.tripId===tripId).id+'/'+action,headers:h});
  expect((await response(a.id,'accept',admin)).statusCode).toBe(403);
  expect((await response(b.id,'decline')).statusCode).toBe(200);
  expect((await response(b.id,'accept')).statusCode).toBe(403);
  expect((await response(a.id,'accept')).statusCode).toBe(200);
  expect((await response(a.id,'accept')).statusCode).toBe(403);
  expect((await app.inject({method:'GET',url:'/api/v1/trips',headers})).json()).toMatchObject([{id:a.id,currency:'USD'}]);
  const payload={entity:'trip',action:'save',mutationId:'other',expectedVersion:0,value:{currency:'EUR'}};
  expect((await app.inject({method:'POST',url:url+'/commands',headers:admin,payload})).statusCode).toBe(400);
  expect((await app.inject({method:'POST',url:url+'/commands',headers:{...admin,'x-splitfairy-account':'stale'},payload})).statusCode).toBe(401);
  for(const suffix of ['commands','receipts','files','photos','receipts/merge','receipts/id/retry','receipts/id/manual','invites']){
   expect((await app.inject({method:'POST',url:url+'/'+suffix,headers,payload})).statusCode,suffix).toBe(403);
  }
  expect((await app.inject({method:'GET',url,headers})).json()).toMatchObject({role:'viewer',trip:{currency:'USD'}});
  const bearer=(await app.inject({method:'POST',url:'/api/v1/me/tokens',headers,payload:{name:'Viewer token'}})).json().token;
  const authorization='Bearer '+bearer;
  const account=(await app.inject({method:'GET',url:'/api/v1/me',headers})).json().id;
  expect((await app.inject({method:'GET',url:'/api/v1/me/tokens',headers:{...admin,authorization,'x-splitfairy-account':account}})).statusCode).toBe(401);
  expect((await app.inject({method:'GET',url,headers:{authorization,'x-splitfairy-account':account}})).statusCode).toBe(200);
  expect((await app.inject({method:'POST',url:url+'/commands',headers:{authorization},payload})).statusCode).toBe(403);
  const base=await app.listen({host:'127.0.0.1',port:0});
  try{
   const stream=await fetch(base+url+'/events',{headers,signal:AbortSignal.timeout(3000)});
   expect(stream.status).toBe(200);
   expect((await app.inject({method:'DELETE',url:url+'/members/'+email,headers:admin})).statusCode).toBe(200);
   expect(await stream.text()).not.toContain('data:');
   expect((await app.inject({method:'GET',url,headers:{authorization}})).statusCode).toBe(403);
   expect((await app.inject({method:'GET',url:url+'/settlement',headers})).statusCode).toBe(403);
  }finally{await app.close();}
 });
});
