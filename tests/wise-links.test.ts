import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir,mkdtemp,readFile,realpath,rm,symlink} from 'node:fs/promises';
import {setTimeout} from 'node:timers/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {createApp} from '../apps/server/src/app.js';
import {Store} from '../apps/server/src/store.js';
import {MAX_LINKS,MAX_LINKS_PER_TRIP,listLinks,listSize,removeLink,saveLink} from '../apps/server/src/wise.js';
import {buildStatements,statementCsv} from '../apps/web/src/statements.js';
import {ApiError} from '../apps/web/src/api.js';
import {setLanguage} from '../apps/web/src/language.js';
import {errorText} from '../apps/web/src/i18n/errors.js';
import {settleStatus} from '../packages/domain/src/settle-status.js';
import {createBackup,databaseName} from '../scripts/backup.js';
import {restoreBackup} from '../scripts/restore.js';
import {ensureFlock,missing} from './support/tools.js';

const noFlock=missing(ensureFlock(),'flock (util-linux)');
const person=(id:string,admin=false)=>({id,email:`${id}@example.invalid`,name:id,admin});
// Bob organizes, Alice has the Wise account, Carol views.
const bob=person('bob',true),alice=person('alice'),carol=person('carol'),mallory=person('mallory');
/** Values found nowhere else in the fixture, so any copy of them is a leak. */
const secret={reference:'CARD-777000111',date:'2026-09-27',amount:-4321987,currency:'HUF'};
const LEAK=/777000111|2026-09-27|4321987|43219|HUF|wise/i;

let work:string,data:string,db:DatabaseSync,store:Store,app:Awaited<ReturnType<typeof createApp>>,trip:string;
const open=async(folder:string)=>{
 const opened=new DatabaseSync(join(folder,databaseName)),s=new Store(opened);
 return {db:opened,store:s,app:await createApp({store:s,dataDir:folder,adminEmail:bob.email,secret:'synthetic wise link secret',sendMail:async()=>{},startWorker:false})};
};
let sequence=0;
const command=(s:Store,tripId:string,entity:any,value:any,expectedVersion=0,actor=bob,mutationId=`m${++sequence}`)=>s.mutate(actor,tripId,{mutationId,entity,action:'save',expectedVersion,value});
const expense=(id:string,total=8400,over={})=>({id,title:`Expense ${id}`,date:'2026-10-03',category:'food',total,payers:[{familyId:'cedar',amount:total}],
 lines:[{id:'l',label:'All',amount:total,splits:[{amount:total,weights:[{id:'pa',weight:1},{id:'pb',weight:2}]}]}],status:'posted',...over});
function seed(s:Store,name='Coast'){
 for(const user of [bob,alice,carol,mallory])s.addUser(user);
 const {id}=s.createTrip(bob,name,'2026-10-01','2026-10-08');
 const join=s.db.prepare('INSERT INTO memberships(trip_id,email,role) VALUES(?,?,?)');
 join.run(id,alice.email,'member');join.run(id,carol.email,'viewer');
 for(const [family,who] of [['cedar','pa'],['elm','pb']]){
  command(s,id,'family',{id:family,name:family});
  command(s,id,'person',{id:who,name:who,familyId:family,weight:1,email:who==='pa'?alice.email:bob.email});
 }
 for(const n of ['dinner','taxi','boat'])command(s,id,'expense',expense(n));
 return id;
}
const session=(s:Store,user:{id:string})=>{
 const token=`session-${user.id}`;
 s.db.prepare('INSERT OR REPLACE INTO sessions(token_hash,user_id,expires) VALUES(?,?,?)').run(createHash('sha256').update(token).digest('hex'),user.id,Date.now()+3600_000);
 return {cookie:`splitfairy_session=${token}`};
};
const call=(user:{id:string},method:'GET'|'POST'|'DELETE',path:string,payload?:any,headers={},target={app,store})=>target.app.inject({method,url:`/api/v1${path}`,headers:{...session(target.store,user),...headers},payload});
const link=(over={})=>({tripId:trip,expenseId:'dinner',...secret,...over});
const post=(user:{id:string},body:any)=>call(user,'POST','/me/wise-links',body);
const links=async(user:{id:string})=>(await call(user,'GET','/me/wise-links')).json();
const document=(s=store,id=trip)=>(s.db.prepare('SELECT data FROM trips WHERE id=?').get(id) as {data:string}).data;

beforeEach(async()=>{
 work=await realpath(await mkdtemp(join(tmpdir(),'splitfairy-wise-')));data=join(work,'data');await mkdir(data);
 ({db,store,app}=await open(data));trip=seed(store);
});
afterEach(async()=>{await app.close();db.close();await rm(work,{recursive:true,force:true});});

/** Every answer another member can get about the trip, over the browser, a token and MCP. */
async function seenBy(user:typeof bob,target={app,store}){
 const get=async(path:string)=>{const r=await call(user,'GET',path,undefined,{},target);return `${path} ${r.statusCode} ${r.body}`;};
 const paths=['/me','/trips','/invites','/config','/me/tokens','/admin/usage','/admin/settings',`/trips/${trip}`,`/trips/${trip}/settlement`,...['dinner','taxi','boat'].map(e=>`/trips/${trip}/expenses/${e}/revisions`)];
 const answers=[];for(const path of paths)answers.push(await get(path));
 const view=JSON.parse((await call(user,'GET',`/trips/${trip}`,undefined,{},target)).body).trip;
 answers.push(statementCsv(buildStatements(view),view.currency),JSON.stringify(buildStatements(view)));
 return answers;
}
async function mcp(user:typeof bob){
 const base=await app.listen({port:0,host:'127.0.0.1'}),client=new Client({name:'test',version:'1'});
 const {token}=store.createAccessToken(user,'assistant');
 await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`),{requestInit:{headers:{Authorization:`Bearer ${token}`}}}));
 return {base,token,client,run:async(name:string,args:Record<string,unknown>)=>JSON.stringify(await client.callTool({name,arguments:args}))};
}

describe('containment',()=>{
 it('shows another member nothing, before, during or after',async()=>{
  const before=await seenBy(bob),viewer=await seenBy(carol);
  const {id}=(await post(alice,link())).json();
  await post(alice,link({expenseId:'taxi'}));
  expect(await links(alice)).toHaveLength(2);
  expect(await seenBy(bob)).toEqual(before);
  expect(await seenBy(carol)).toEqual(viewer);
  expect(before.join('\n')).not.toMatch(LEAK);
  for(const user of [bob,carol,mallory])expect(await links(user)).toEqual([]);
  await call(alice,'DELETE',`/me/wise-links/${id}`);
  expect(await seenBy(bob)).toEqual(before);
 });
 it('gives nothing away for someone else’s link',async()=>{
  const {id}=(await post(alice,link())).json();
  const real=await call(bob,'DELETE',`/me/wise-links/${id}`),invented=await call(bob,'DELETE','/me/wise-links/00000000-0000-4000-8000-000000000000');
  expect([real.statusCode,real.body]).toEqual([invented.statusCode,invented.body]);
  expect(await links(alice)).toHaveLength(1);
  // Linking the same transaction himself, Bob cannot tell that Alice did.
  const own=await post(bob,link());
  expect(own.statusCode).toBe(201);expect(own.json().id).not.toBe(id);
  await call(bob,'DELETE',`/me/wise-links/${own.json().id}`);
  expect(await links(alice)).toMatchObject([{id}]);
 });
 it('keeps every MCP tool and every error clear of it',async()=>{
  const {client,run,base,token}=await mcp(bob);
  try{
   const read=async()=>[JSON.stringify(await client.listTools()),await run('list_trips',{}),await run('get_trip',{trip_id:trip}),await run('get_balances',{trip_id:trip})];
   const before=await read();
   const {id}=(await post(alice,link())).json();
   expect(await read()).toEqual(before);
   const tools=(await client.listTools()).tools.map(t=>t.name).sort();
   const writes:Record<string,Record<string,unknown>>={
    update_trip:{trip_id:trip,name:'Coast again'},save_item:{trip_id:trip,entity:'family',item:{name:'Oak'}},add_expense:{trip_id:trip,title:'Ferry',amount_eur:12,paid_by:'cedar'},
    delete_item:{trip_id:trip,entity:'expense',id:'dinner'},create_trip:{name:'Other',start:'2027-01-01',end:'2027-01-02'},invite_member:{trip_id:trip,email:'new@example.invalid'},delete_trip:{trip_id:trip}};
   expect(tools).toEqual([...Object.keys(writes),'list_trips','get_trip','get_balances'].sort());
   const answers=[...await read()];
   for(const [name,args] of Object.entries(writes))answers.push(await run(name,args));
   for(const probe of [`../me/wise-links`,`${trip}/../../me/wise-links`,id])answers.push(await run('get_trip',{trip_id:probe}));
   expect(answers.join('\n').replaceAll('../me/wise-links','')).not.toMatch(LEAK);
   for(const [method,path] of [['GET',''],['POST',''],['DELETE',`/${id}`]]){
    const response=await fetch(`${base}/api/v1/me/wise-links${path}`,{method,headers:{authorization:`Bearer ${token}`,...(method==='POST'?{'content-type':'application/json'}:{})},body:method==='POST'?JSON.stringify(link()):undefined});
    expect(response.status).toBe(401);expect(await response.text()).not.toMatch(LEAK);
   }
   expect(await links(alice)).toHaveLength(1);
  }finally{await client.close();}
 });
 it('leaves the live stream, activity, audit, usage and mutation records silent',async()=>{
  const base=await app.listen({port:0,host:'127.0.0.1'}),abort=new AbortController();
  const stream=await fetch(`${base}/api/v1/trips/${trip}/events`,{headers:session(store,bob),signal:abort.signal});
  let heard='';const reader=stream.body!.getReader(),decoder=new TextDecoder();
  const reading=(async()=>{try{for(;;){const {done,value}=await reader.read();if(done)return;heard+=decoder.decode(value);}}catch{/* closed below */}})();
  const others=()=>JSON.stringify((db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT IN ('wise_links','sessions')").all() as {name:string}[]).map(({name})=>[name,db.prepare(`SELECT * FROM ${name}`).all()]));
  try{
   await expect.poll(()=>heard).toContain('retry');
   session(store,alice);const before=others();
   const {id}=(await post(alice,link())).json();
   await post(alice,link());await post(alice,link({expenseId:'none'}));
   // Each has its own time to be heard, so an event cannot hide behind a later one.
   const quiet=async()=>{await setTimeout(300);expect(heard).not.toContain('data:');};
   await quiet();
   await call(alice,'DELETE',`/me/wise-links/${id}`);
   await quiet();
   expect(others()).toBe(before);
   // A real change arrives, once, so the silence above means something.
   command(store,trip,'family',{id:'oak',name:'Oak'});
   await expect.poll(()=>heard).toContain('data:');await setTimeout(300);
   expect(heard.match(/data:/g)).toHaveLength(1);
  }finally{abort.abort();await reading;}
 });
 it('refuses with messages that repeat nothing',async()=>{
  for(const body of [link({expenseId:'none'}),link({reference:'CARD 777000111'}),link({note:'777000111'}),link({'777000111':1}),link({tripId:'none'})]){
   const response=await post(alice,body);
   expect([400,403]).toContain(response.statusCode);expect(response.body).not.toMatch(LEAK);
  }
 });
});

describe('the routes',()=>{
 it('need this browser’s own session',async()=>{
  const {token}=store.createAccessToken(alice,'assistant');
  for(const [method,path] of [['GET',''],['POST',''],['DELETE','/x']] as const){
   const url=`/api/v1/me/wise-links${path}`,payload=method==='POST'?link():undefined;
   expect((await app.inject({method,url,payload})).statusCode).toBe(401);
   expect((await app.inject({method,url,payload,headers:{authorization:`Bearer ${token}`}})).statusCode).toBe(401);
   expect((await call(alice,method,`/me/wise-links${path}`,payload,{'x-splitfairy-account':bob.id})).statusCode).toBe(401);
  }
  expect((await call(alice,'POST','/me/wise-links',link(),{origin:'https://evil.example'})).statusCode).toBe(403);
  expect(await links(alice)).toEqual([]);
  expect((await call(alice,'POST','/me/wise-links',link(),{'x-splitfairy-account':alice.id})).statusCode).toBe(201);
 });
 it('return exactly the stored fields, uncached',async()=>{
  const saved=(await post(alice,link())).json(),response=await call(alice,'GET','/me/wise-links');
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.json()).toEqual([{id:saved.id,...link()}]);
  expect(saved).toEqual({id:expect.any(String),...link()});
  expect(Object.keys(db.prepare('SELECT * FROM wise_links').get()!)).toEqual(['id','trip_id','email','expense_id','reference','date','amount','currency']);
 });
 it('accept one strict link and nothing else',async()=>{
  const bad:[string,any][]=[['reference',''],['reference','a b'],['reference','x'.repeat(65)],['reference','é'],['date','2026-02-31'],['date','03-10-2026'],['date',''],['amount',0],['amount',1.5],['amount','84'],['amount',1e12+1],['amount',-1e12-1],['amount',null],
   ['currency','eur'],['currency','EURO'],['tripId',''],['expenseId',''],['expenseId',7],['merchant','Harbour Grill'],['email',bob.email]];
  for(const [field,value] of bad)expect([field,value,(await post(alice,link({[field]:value}))).statusCode]).toEqual([field,value,400]);
  for(const body of [[link()],{},null])expect((await post(alice,body)).statusCode).toBe(400);
  expect(await links(alice)).toEqual([]);
  for(const amount of [1e12,-1e12])expect((await post(alice,link({amount}))).json().amount).toBe(amount);
 });
 it('need membership and a posted expense',async()=>{
  const outsider=await post(mallory,link()),unknown=await post(mallory,link({tripId:'none'}));
  expect([outsider.statusCode,outsider.body]).toEqual([unknown.statusCode,unknown.body]);expect(outsider.statusCode).toBe(403);
  const voided=expense('taxi',8400,{status:'void'});command(store,trip,'expense',voided,1);
  expect((await post(alice,link({expenseId:'taxi'}))).statusCode).toBe(400);
  // Viewers may, and so may members of an archived trip: a link changes nothing the group owns.
  expect((await post(carol,link())).statusCode).toBe(201);
  const done=JSON.parse(document());done.archived=true;db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(done),trip);
  const late=await post(alice,link());expect(late.statusCode).toBe(201);
  expect((await call(alice,'DELETE',`/me/wise-links/${late.json().id}`)).json()).toEqual({ok:true});
 });
 it('save a pair once, and many to many',async()=>{
  const twice=await Promise.all([post(alice,link()),post(alice,link()),post(alice,link())]);
  expect(new Set(twice.map(r=>r.json().id)).size).toBe(1);
  for(const expenseId of ['taxi','boat'])await post(alice,link({expenseId}));
  for(const reference of ['CARD-2','CARD-3'])await post(alice,link({reference}));
  await post(alice,link({date:'2026-09-28'}));await post(alice,link({amount:-1}));
  expect(await links(alice)).toHaveLength(7);
  // A retry still gets its link after the expense was voided; a new link does not.
  command(store,trip,'expense',expense('dinner',8400,{status:'void'}),1);
  expect((await post(alice,link())).json().id).toBe(twice[0].json().id);
  expect((await post(alice,link({reference:'CARD-4'}))).statusCode).toBe(400);
 });
 it('stop at the limit per person and trip',async()=>{
  const add=db.prepare('INSERT INTO wise_links VALUES(?,?,?,?,?,?,?,?)');
  for(let i=0;i<MAX_LINKS_PER_TRIP;i++)add.run(`l${i}`,trip,alice.email,'dinner',`T-${i}`,secret.date,-1,'EUR');
  expect((await post(alice,link())).statusCode).toBe(400);
  expect((await post(alice,link({reference:'T-5',amount:-1,currency:'EUR'}))).json().id).toBe('l5');
  expect((await post(carol,link())).statusCode).toBe(201);
 });
 it('stop at the limit per person, over all trips',async()=>{
  db.exec('BEGIN');
  const add=db.prepare('INSERT INTO wise_links VALUES(?,?,?,?,?,?,?,?)'),join=db.prepare('INSERT INTO memberships(trip_id,email,role) VALUES(?,?,?)');
  for(let t=0;t<MAX_LINKS/MAX_LINKS_PER_TRIP;t++){
   const {id}=store.createTrip(bob,`Trip ${t}`,'2026-10-01','2026-10-02');join.run(id,alice.email,'member');
   for(let i=0;i<MAX_LINKS_PER_TRIP;i++)add.run(`l${t}-${i}`,id,alice.email,'x'.repeat(36),'T'.repeat(64),secret.date,-(i+1),'EUR');
  }
  db.exec('COMMIT');
  expect((await post(alice,link())).json().code).toBe('LINKS_TOTAL');
  expect((await post(bob,link())).statusCode).toBe(201);
  // The share of memory that is set aside covers the longest answer.
  const all=await call(alice,'GET','/me/wise-links');
  expect(all.json()).toHaveLength(MAX_LINKS);expect(all.body.length).toBeLessThan(listSize(store,alice));
 },30_000);
 it('refuse with a code and in both languages',async()=>{
  const read=async(body:unknown)=>{const {error,code,params}=(await post(alice,body)).json();return [code,...(['en','de'] as const).map(language=>{setLanguage(language);return errorText(new ApiError(error,400,false,code,params));})];};
  try{
   expect(await read(link({amount:0}))).toEqual(['LINK_INVALID','Invalid link','Diese Verknüpfung ist ungültig.']);
   expect(await read(link({expenseId:'none'}))).toEqual(['LINK_EXPENSE','This expense cannot be linked. It may have been voided, or not been sent yet.','Diese Ausgabe kann nicht verknüpft werden. Vielleicht wurde sie storniert oder noch nicht gesendet.']);
   const add=db.prepare('INSERT INTO wise_links VALUES(?,?,?,?,?,?,?,?)');
   for(let i=0;i<MAX_LINKS_PER_TRIP;i++)add.run(`l${i}`,trip,alice.email,'dinner',`T-${i}`,secret.date,-1,'EUR');
   expect(await read(link())).toEqual(['LINKS_LIMIT','You can have up to 2000 links in one trip. Remove one first','Du kannst höchstens 2000 Verknüpfungen in einer Reise haben. Löse zuerst eine.']);
  }finally{setLanguage('en');}
 });
 it('take a small body with few parts',async()=>{
  const big=await post(alice,link({note:'x'.repeat(3000)})),many=await post(alice,link({note:Array(300).fill(1)}));
  expect([big.statusCode,big.json().code,many.statusCode,many.json().code]).toEqual([413,'TOO_LARGE',413,'TOO_MANY_PARTS']);
 });
 it('wait for their share of memory, like an answer with the trip',async()=>{
  // Checking the expense reads the whole trip. One that fills a person's share keeps the next request waiting until it is done.
  const large=JSON.parse(document());large.name='n'.repeat(20_000_000);db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(large),trip);
  const base=await app.listen({port:0,host:'127.0.0.1'}),stop=new AbortController();
  try{
   // An answer nobody reads yet keeps its seat.
   const held=await fetch(`${base}/api/v1/trips/${trip}`,{headers:session(store,alice),signal:stop.signal});expect(held.status).toBe(200);
   let done=false;const waiting=post(alice,link()).then(r=>{done=true;return r;});
   await setTimeout(500);expect(done).toBe(false);
   // Somebody else is not kept waiting by it beyond what all share, and the list is small enough to go ahead.
   expect((await call(alice,'GET','/me/wise-links')).statusCode).toBe(200);
   await held.arrayBuffer();
   expect((await waiting).statusCode).toBe(201);
  }finally{stop.abort();}
 },30_000);
});

describe('linking moves nothing',()=>{
 it('leaves the trip document and every balance alone, whatever the order',()=>{
  // The same ledger work on two trips; one of them is linked and unlinked at random in between.
  const plain=seed(store,'Coast'),linked=trip;
  let state=0x51f15e;const random=(n:number)=>{state^=state<<13;state^=state>>>17;state^=state<<5;return (state>>>0)%n;};
  const ledger=(id:string)=>{const {expenses,payments,version,families,people}=JSON.parse(document(store,id));return {expenses,payments,version,families,people,status:settleStatus(store.getTrip(bob,id),'2026-10-05')};};
  const ids=['dinner','taxi','boat'];
  for(let step=0;step<400;step++){
   const id=ids[random(3)],before=document(),amount=random(50_000)+1;
   for(let n=random(4);n>0;n--){
    const user=[alice,bob,carol][random(3)],mine=listLinks(store,user);
    if(mine.length&&random(3)===0)removeLink(store,user,mine[random(mine.length)].id);
    else try{saveLink(store,user,link({expenseId:id,reference:`T-${random(5)}`,amount:random(2)?-8400:random(1e6)+1}));}catch{/* a void expense */}
   }
   expect(document()).toBe(before);
   const old=store.getTrip(bob,linked).expenses.find(e=>e.id===id)!,action=old.status==='void'?random(2)*3:random(4);
   for(const target of [plain,linked]){
    const save=(entity:string,value:unknown,version=0)=>command(store,target,entity,value,version,bob,`${target}-${step}`);
    if(action===0)save('expense',expense(id,old.total,{title:old.title,status:old.status==='void'?'posted':'void'}),old.version);
    else if(action===1)save('expense',expense(id,amount),old.version);
    else if(action===2)save('expense',expense(id,old.total,{title:`Renamed ${step}`}),old.version);
    else save('payment',{id:`p${step}`,from:'elm',to:'cedar',amount,date:'2026-10-04'});
   }
   expect(ledger(linked)).toEqual(ledger(plain));
  }
  expect([alice,bob,carol].reduce((n,user)=>n+listLinks(store,user).length,0)).toBeGreaterThan(5);
 });
});

describe('deletion',()=>{
 it('follows the membership and leaves other people and trips alone',async()=>{
  const other=seed(store,'Mountains');
  for(const user of [alice,bob,carol])for(const tripId of [trip,other])expect((await post(user,link({tripId}))).statusCode).toBe(201);
  await call(bob,'PUT' as any,`/trips/${trip}/members/${encodeURIComponent(alice.email)}`,{role:'viewer'});
  expect(await links(alice)).toHaveLength(2);
  const removed=await call(bob,'DELETE',`/trips/${trip}/members/${encodeURIComponent(alice.email)}`);
  expect(removed.statusCode).toBe(200);expect(removed.body).not.toMatch(LEAK);
  expect((await links(alice)).map((l:any)=>l.tripId)).toEqual([other]);
  for(const user of [bob,carol])expect(await links(user)).toHaveLength(2);
  store.addMember(bob,trip,alice.email,'member');store.respondToInvite(alice,store.invitations(alice)[0].id,'accept');
  expect((await links(alice)).map((l:any)=>l.tripId)).toEqual([other]);
 });
 it('follows a membership to a new address',async()=>{
  const {id}=(await post(alice,link())).json();
  db.prepare('UPDATE memberships SET email=? WHERE trip_id=? AND email=?').run('new@example.invalid',trip,alice.email);
  expect(db.prepare('SELECT id,email FROM wise_links').all()).toEqual([{id,email:'new@example.invalid'}]);
 });
 it('clears everyone’s links with a deleted trip',async()=>{
  const other=seed(store,'Mountains');
  for(const user of [alice,bob,carol])for(const tripId of [trip,other])await post(user,link({tripId}));
  expect((await call(bob,'DELETE',`/trips/${trip}`)).statusCode).toBe(400);
  expect(db.prepare('SELECT count(*) n FROM wise_links').get()).toEqual({n:6});
  // Trips with money can only be archived, so the ledger has to be empty for the real delete path.
  db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify({...JSON.parse(document()),expenses:[],payments:[]}),trip);
  expect((await call(bob,'DELETE',`/trips/${trip}`)).statusCode).toBe(200);
  expect(db.prepare('SELECT DISTINCT trip_id FROM wise_links').all()).toEqual([{trip_id:other}]);
  expect(db.prepare('SELECT count(*) n FROM wise_links').get()).toEqual({n:3});
 });
 it('keeps the links of a voided expense',async()=>{
  await post(alice,link());
  command(store,trip,'expense',expense('dinner',8400,{status:'void'}),1);
  expect(await links(alice)).toHaveLength(1);
 });
 it.skipIf(noFlock)('takes a deleted link out of the bytes of the next backup',async()=>{
  const holds=async(needle:string)=>(await readFile(join(await createBackup(data,join(work,'backups')),databaseName))).includes(needle);
  const {id}=(await post(alice,link())).json();
  // Enough rows for the pages to split and be freed again.
  for(let i=0;i<400;i++)await post(alice,link({reference:`GONE${i}-${'x'.repeat(40)}`}));
  expect(await holds(secret.reference)).toBe(true);
  await call(alice,'DELETE',`/me/wise-links/${id}`);
  expect(await holds(secret.reference)).toBe(false);
  expect(await holds('GONE399')).toBe(true);
  store.removeMember(bob,trip,alice.email);
  expect(await holds('GONE')).toBe(false);
 });
 it('takes a deleted link out of the live file',async()=>{
  const holds=async()=>{db.exec('PRAGMA wal_checkpoint(TRUNCATE)');return (await readFile(join(data,databaseName))).includes(secret.reference);};
  const {id}=(await post(alice,link())).json();
  expect(await holds()).toBe(true);
  await call(alice,'DELETE',`/me/wise-links/${id}`);
  expect(await holds()).toBe(false);
 });
 // secure_delete alone misses a few rows that SQLite moved between pages before they were deleted. With SQLite 3.53
 // these three seeds each leave some in a plain copy of the file, about one seed in twenty does.
 it.skipIf(noFlock).each([10,20,41])('takes links out of the backup after many changes, seed %i',async seed=>{
  let state=seed*7919;
  const random=()=>{state=Math.imul(state^state>>>15,0x2c1b3c6d)+0x9e3779b9|0;const t=Math.imul(state^state>>>13,0x297a2d39);return ((t^t>>>16)>>>0)/2**32;};
  const name=()=>Array.from({length:4},()=>Math.floor(random()*2**32).toString(16).padStart(8,'0')).join('');
  db.exec("INSERT INTO memberships VALUES('trip','alice@example.invalid','member')");
  const add=db.prepare("INSERT INTO wise_links VALUES(?,'trip','alice@example.invalid',?,?,'2026-10-03',-100,'EUR')"),remove=db.prepare('DELETE FROM wise_links WHERE id=?');
  const kept:{id:string;reference:string}[]=[],gone:string[]=[];
  for(let round=0;round<25;round++){
   db.exec('BEGIN');for(let i=0;i<40;i++){const l={id:name(),reference:`CARD-${name()}`};add.run(l.id,name(),l.reference);kept.push(l);}db.exec('COMMIT;BEGIN');
   for(let n=Math.floor(kept.length*.3);n>0;n--){const [l]=kept.splice(Math.floor(random()*kept.length),1);remove.run(l.id);gone.push(l.reference);}
   db.exec('COMMIT');
  }
  const bytes=await readFile(join(await createBackup(data,join(work,'backups')),databaseName),'latin1');
  expect(gone.length).toBeGreaterThan(900);
  expect(gone.filter(reference=>bytes.includes(reference))).toEqual([]);
  expect(kept.filter(l=>!bytes.includes(l.reference))).toEqual([]);
 });
 it.skipIf(noFlock)('takes out of the backup what was deleted without secure_delete, as after a rollback',async()=>{
  await post(alice,link());
  db.exec('PRAGMA secure_delete=OFF');store.removeMember(bob,trip,alice.email);db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  expect((await readFile(join(data,databaseName))).includes(secret.reference)).toBe(true);
  expect((await readFile(join(await createBackup(data,join(work,'backups')),databaseName))).includes(secret.reference)).toBe(false);
 });
});

describe('backup, restore and rollback',()=>{
 it.skipIf(noFlock)('brings links back to their owner only',async()=>{
  await post(alice,link());const before=await seenBy(bob);
  const backup=await createBackup(data,join(work,'backups'));
  expect((await readFile(join(backup,databaseName))).includes(secret.reference)).toBe(true);
  await restoreBackup(backup,join(work,'restored'),data);
  const restored=await open(join(work,'restored'));
  try{
   expect((await call(alice,'GET','/me/wise-links',undefined,{},restored)).json()).toMatchObject([secret]);
   expect((await call(bob,'GET','/me/wise-links',undefined,{},restored)).json()).toEqual([]);
   expect(await seenBy(bob,restored)).toEqual(before);
  }finally{await restored.app.close();restored.db.close();}
 });
 // The releases a rollback would go back to, run from their tags. CI checks out every tag; a clone without one skips.
 // v0.22.0 is not tagged yet, so its approved candidate stands in until then.
 const OLD=([['v0.19.0'],['v0.21.0'],['v0.22.0','87cf367']] as const).map(([name,...candidate])=>{
  const commit=[`refs/tags/${name}`,...candidate].map(ref=>{try{return execFileSync('git',['rev-parse','--verify','--quiet',`${ref}^{commit}`],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();}catch{return null;}}).find(Boolean)??null;
  if(!commit&&process.env.CI)throw new Error(`CI must provide the ${name} tag`);
  return [name,commit] as const;
 });
 describe.each(OLD)('%s',(name,tag)=>it.skipIf(noFlock||missing(tag,`the ${name} tag`))('leaves links right when it opens, edits, deletes, backs up and restores',async()=>{
  const other=seed(store,'Mountains'),pounds={paid:{currency:'GBP',total:8400,rate:1}};
  command(store,other,'trip',{rates:{GBP:1}},store.getTrip(bob,other).version);command(store,other,'expense',expense('taxi',8400,pounds),1);
  for(const user of [alice,bob,carol])for(const tripId of [trip,other])await post(user,link({tripId}));
  db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify({...JSON.parse(document()),expenses:[],payments:[]}),trip);
  await app.close();db.close();
  const source=join(work,'old');await mkdir(source);
  execFileSync('tar',['-x','-C',source],{input:execFileSync('git',['archive',tag!,'apps/server','packages','scripts','package.json'],{maxBuffer:1e8})});
  await symlink(resolve('node_modules'),join(source,'node_modules'));
  const old={...await import(join(source,'apps/server/src/store.ts')),...await import(join(source,'scripts/backup.ts')),...await import(join(source,'scripts/restore.ts'))};
  const folder=join(work,'after');
  const check=(d:DatabaseSync,expected:string[])=>{
   expect(d.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
   expect((d.prepare('SELECT trip_id,email FROM wise_links').all() as any[]).map(l=>`${l.trip_id===trip?'coast':'mountains'} ${l.email.split('@')[0]}`).sort()).toEqual(expected);
  };
  const mountains=['mountains bob','mountains carol'];
  const oldDb=new DatabaseSync(join(data,databaseName));
  try{
   const previous=new old.Store(oldDb);
   expect(previous.getTrip(bob,other).expenses).toHaveLength(3);
   command(previous,other,'expense',expense('dinner',9000),1);
   command(previous,other,'expense',expense('taxi',8400,{title:'Water taxi'}),2);
   previous.setRole(bob,other,carol.email,'member');
   check(oldDb,['coast alice','coast bob','coast carol','mountains alice',...mountains]);
   previous.removeMember(bob,other,alice.email);
   check(oldDb,['coast alice','coast bob','coast carol',...mountains]);
   previous.deleteTrip(bob,trip);
   check(oldDb,mountains);
   const backup=await old.createBackup(data,join(work,'old-backups'));
   await old.restoreBackup(backup,folder,data);
  }finally{oldDb.close();}
  ({db,store,app}=await open(folder));
  check(db,mountains);
  expect((await links(bob)).map((l:any)=>l.tripId)).toEqual([other]);
  expect(await links(alice)).toEqual([]);
  expect((await post(bob,link({tripId:other,expenseId:'taxi'}))).statusCode).toBe(201);
  // What the old version changed is there, and what was paid in pounds: versions before v0.22.0 drop that note.
  const {expenses}=store.getTrip(bob,other),taxi=expenses.find(e=>e.id==='taxi')!;
  expect(expenses.find(e=>e.id==='dinner')!.total).toBe(9000);
  expect(taxi).toMatchObject({title:'Water taxi',total:8400});expect(taxi.paid).toEqual(name==='v0.22.0'?pounds.paid:undefined);
 },60_000));
});
