import {createHash} from 'node:crypto';
import {copyFileSync,existsSync,mkdtempSync,readFileSync,readdirSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {createApp} from '../apps/server/src/app.js';
import {Store} from '../apps/server/src/store.js';
import {KEY_FILE,WiseKeys,tries} from '../apps/server/src/wise-keys.js';
import {wiseReader} from '../apps/server/src/wise-fetch.js';
import {readActivities,readAmount,type Activity} from '../packages/domain/src/wise-activity.js';
import {linksOf,type WiseLink,type WiseRow} from '../packages/domain/src/wise.js';

const KEY='0000-synthetic-MARKER-key-000000',SECRET='synthetic secret for wise keys 0123456789';
const activity=(over:Partial<Activity>&{n?:number}={}):Activity=>{const {n=1,...rest}=over;return {id:`a${n}`,type:'CARD_PAYMENT',status:'COMPLETED',resource:{type:'CARD_TRANSACTION',id:String(n)},title:'<strong>Blue Bay</strong>',primaryAmount:'50 USD',secondaryAmount:'46.38 EUR',createdOn:'2026-10-04T10:00:00.000Z',...rest};};
const read=(...list:Activity[])=>readActivities(list,'2026-09-17','2026-10-22');

describe('reading an amount of the feed',()=>{
 it.each([['150 JPY',15000,'JPY',false],['1.5 SGD',150,'SGD',false],['1,234.56 EUR',123456,'EUR',false],['1,234,567 HUF',123456700,'HUF',false],['<positive>+ 9.90 EUR</positive>',990,'EUR',true]] as const)('%s',(text,amount,currency,incoming)=>expect(readAmount(text)).toEqual({amount,currency,incoming}));
 it.each(['','EUR','USD, NZD','1.234,56 EUR','12,34 EUR','1.234 KWD','-5 EUR','+ 5 EUR','<positive>5 EUR</positive>','<negative>- 5 EUR</negative>','0 EUR','5 eur','5 EUR ','5 EUR\n','99,999,999,999.00 EUR','<b>5 EUR</b>'])('refuses %j',text=>expect(readAmount(text)).toBeNull());
});
describe('reading the feed',()=>{
 it('gives the row a statement would give: what left the balance, and the shop amount beside it',()=>{
  expect(read(activity())).toEqual({rows:[{reference:'CARD-1',date:'2026-10-04',amount:-4638,currency:'EUR',text:'Blue Bay',other:{amount:-5000,currency:'USD'},known:true,count:1}],unread:0,skipped:0});
  expect(read(activity({primaryAmount:'10 EUR',secondaryAmount:''})).rows[0]).toMatchObject({amount:-1000,other:null});
  // A fee in the same currency: the second amount is what left.
  expect(read(activity({primaryAmount:'10 EUR',secondaryAmount:'10.50 EUR'})).rows[0]).toMatchObject({amount:-1050,other:null});
 });
 it('reads refunds and incoming transfers as money in',()=>{
  expect(read(activity({primaryAmount:'<positive>+ 12 EUR</positive>',secondaryAmount:null})).rows[0]).toMatchObject({reference:'CARD-1',amount:1200});
  expect(read(activity({type:'TRANSFER',resource:{type:'TRANSFER',id:'77'},primaryAmount:'<positive>+ 12 EUR</positive>',secondaryAmount:'13 USD'})).rows[0]).toMatchObject({reference:'TRANSFER-77',amount:1200,currency:'EUR',other:null});
 });
 it('counts what it cannot read and never guesses',()=>{
  const found=read(activity({n:1,secondaryAmount:'USD, NZD'}),activity({n:2,primaryAmount:'about 5 EUR'}),activity({n:3,resource:{type:'TRANSFER',id:'3'}}),activity({n:4,resource:{type:'CARD_TRANSACTION',id:'x/4'}}),activity({n:5,secondaryAmount:'<positive>+ 5 EUR</positive>'}));
  expect(found).toEqual({rows:[],unread:5,skipped:0});
 });
 it('counts a kind it does not know as not read, never as own money',()=>expect(read(activity({n:1,type:'BATCH_TRANSFER'}),activity({n:2,type:'NEW_KIND'}),activity({n:3,type:'BALANCE_INTEREST'}))).toEqual({rows:[],unread:2,skipped:1}));
 it('leaves out what is not completed, not in the days asked for, or between own balances, and takes a repeated entry once',()=>{
  expect(read(activity({n:1,status:'CANCELLED'}),activity({n:2,status:'IN_PROGRESS'}),activity({n:3,createdOn:'2026-10-23T00:00:00Z'}),activity({n:4,createdOn:'2026-09-16T23:59:59.999Z'}),activity({n:5,type:'INTERBALANCE',resource:{type:'BALANCE_TRANSACTION',id:'5'}}),activity({n:6}),activity({n:6}))).toMatchObject({rows:[{reference:'CARD-6',count:1}],unread:0,skipped:1});
 });
 it('shows a title as text',()=>expect(read(activity({title:'<strong>A &amp; B</strong> &lt;script&gt;\u202e'})).rows[0].text).toBe('A & B <script>'));
});
describe('a link and a row of the other source',()=>{
 const row=(date:string,over={}):WiseRow=>({reference:'CARD-1',date,amount:-500,currency:'EUR',text:'',other:null,known:true,count:1,...over}),link=(date:string,over={}):WiseLink=>({id:'l',tripId:'t',expenseId:'e',reference:'CARD-1',date,amount:-500,currency:'EUR',...over});
 it('belong together up to five days apart',()=>{
  const here=row('2026-10-05');
  for(const [date,found] of [['2026-10-05',1],['2026-10-04',1],['2026-10-10',1],['2026-10-11',0]] as const)expect(linksOf(here,[link(date)],[here])).toHaveLength(found);
  for(const other of [{amount:-501},{currency:'USD'},{reference:'CARD-2'}])expect(linksOf(here,[link('2026-10-05',other)],[here])).toEqual([]);
 });
 it('stay when a second expense is linked on the day of the other source',()=>{
  const here=row('2026-10-05'),links=[link('2026-10-04',{id:'a'}),link('2026-10-05',{id:'b'})];expect(linksOf(here,links,[here]).map(l=>l.id)).toEqual(['a','b']);
  // An equal booking months away is no rival.
  expect(linksOf(here,links,[here,row('2026-12-20')]).map(l=>l.id)).toEqual(['a','b']);
 });
 it('need the same day when the list has two rows it could be',()=>{
  const first=row('2026-10-04'),second=row('2026-10-05'),links=[link('2026-10-04')];
  expect(linksOf(first,links,[first,second])).toHaveLength(1);expect(linksOf(second,links,[first,second])).toEqual([]);
 });
});

type Asked={url:URL;init:RequestInit};
const json=(value:unknown,status=200,headers:Record<string,string>={})=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json',...headers}});
/** A stand-in for Wise. */
function fake(answer:(url:URL,n:number)=>Response|Promise<Response>){const asked:Asked[]=[];return {asked,fetcher:async(url:string,init:RequestInit)=>{asked.push({url:new URL(url),init});return answer(new URL(url),asked.length);}};}
const normal=(url:URL)=>url.pathname.endsWith('/profiles')?json([{type:'BUSINESS',id:9,name:'PRIVATE-COMPANY'},{type:'PERSONAL',id:7,firstName:'PRIVATE-NAME'}]):json({cursor:null,activities:url.searchParams.get('monetaryResourceType')==='TRANSFER'?[]:[activity()]});
const NOW=Date.parse('2026-12-26T12:00:00Z');

describe('the requests to Wise',()=>{
 it('read only, from one address, and ask for completed payments of the days needed',async()=>{
  const {asked,fetcher}=fake(normal),wise=wiseReader(fetcher,()=>NOW);
  expect(await wise.check(KEY)).toBe(7);expect((await wise.rows(KEY,7,'2026-09-17','2026-10-22')).rows).toHaveLength(1);
  expect(asked).toHaveLength(4);
  for(const {url,init} of asked){expect(url.origin).toBe('https://api.wise.com');expect(init).toMatchObject({method:'GET',redirect:'error'});expect(init.body).toBeUndefined();expect(url.href).not.toContain(KEY);expect((init.headers as Record<string,string>).Authorization).toBe(`Bearer ${KEY}`);}
  expect(asked.slice(2).map(a=>Object.fromEntries(a.url.searchParams))).toEqual(['CARD_TRANSACTION','TRANSFER'].map(monetaryResourceType=>({since:'2026-09-17T00:00:00.000Z',until:'2026-12-07T00:00:00.000Z',status:'COMPLETED',monetaryResourceType,size:'100'})));
 });
 it('follows the pages, and shows nothing rather than a part',async()=>{
  const pages=fake(url=>url.searchParams.get('monetaryResourceType')==='TRANSFER'?json({cursor:null,activities:[]}):url.searchParams.get('nextCursor')==='two='?json({cursor:null,activities:[activity({n:2})]}):json({cursor:'two=',activities:[activity()]}));
  expect((await wiseReader(pages.fetcher,()=>NOW).rows(KEY,7,'2026-09-17','2026-10-22')).rows).toHaveLength(2);
  let n=0;const endless=fake(()=>json({cursor:`c${++n}`,activities:[]}));
  await expect(wiseReader(endless.fetcher,()=>NOW).rows(KEY,7,'2026-09-17','2026-10-22')).rejects.toMatchObject({code:'KEY_TOO_MANY'});expect(endless.asked).toHaveLength(10);
  const same=fake(()=>json({cursor:'c',activities:[]}));
  await expect(wiseReader(same.fetcher,()=>NOW).rows(KEY,7,'2026-09-17','2026-10-22')).rejects.toMatchObject({code:'KEY_FORMAT'});expect(same.asked).toHaveLength(2);
 });
 it('asks nothing for a trip that has not begun to matter yet',async()=>{const {asked,fetcher}=fake(normal);expect(await wiseReader(fetcher,()=>NOW).rows(KEY,7,'2027-05-01','2027-06-01')).toEqual({rows:[],unread:0,skipped:0});expect(asked).toEqual([]);});
 it.each([
  ['a refused key',()=>json({},401),'KEY_REFUSED',undefined],['a wanted approval',()=>json({},403,{'x-2fa-approval':'one-time'}),'KEY_APPROVAL',undefined],['a key without the right',()=>json({},403),'KEY_DENIED',undefined],
  ['a filter in front',()=>new Response('<html>',{status:403,headers:{'content-type':'text/html'}}),'KEY_SERVICE_DOWN',undefined],['too many requests',()=>json({},429,{'retry-after':'61'}),'KEY_BUSY',{minutes:2}],['too many, without a time',()=>json({},429),'KEY_BUSY',{minutes:5}],
  ['an outage',()=>json({},502),'KEY_SERVICE_DOWN',undefined],['no connection',()=>{throw new TypeError(`bad header ${KEY}`);},'KEY_SERVICE_DOWN',undefined],['no JSON',()=>new Response('<html>'),'KEY_FORMAT',undefined],['another shape',()=>json({items:[]}),'KEY_FORMAT',undefined],
  ['an endless answer',()=>new Response(new ReadableStream({pull(c){c.enqueue(new Uint8Array(500_000));}})),'KEY_SERVICE_DOWN',undefined],
 ])('%s has words of its own, without the key',async(_what,answer,code,params)=>{
  const error=await wiseReader(fake(answer as ()=>Response).fetcher,()=>NOW).check(KEY).catch(e=>e);
  expect(error).toMatchObject({code,statusCode:422});expect(error.params).toEqual(params);expect(`${error.stack} ${JSON.stringify(error)} ${error.cause}`).not.toContain('MARKER');
 });
 it('needs a personal account',async()=>{await expect(wiseReader(fake(()=>json([{type:'BUSINESS',id:1}])).fetcher).check(KEY)).rejects.toMatchObject({code:'KEY_NO_PROFILE'});});
});

describe('keeping a key',()=>{
 let dir:string;beforeEach(()=>{dir=mkdtempSync(join(tmpdir(),'sf-keys-'));});afterEach(()=>rmSync(dir,{recursive:true}));
 it('is encrypted, opens only for its account and secret, and is gone when removed',()=>{
  const keys=new WiseKeys(dir,SECRET),file=join(dir,KEY_FILE),bytes=()=>readFileSync(file).toString('latin1');
  keys.save('ana',{key:KEY,profile:7},'2026-12-26');expect(keys.open('ana')).toEqual({key:KEY,profile:7});expect(keys.savedOn('ana')).toBe('2026-12-26');expect(keys.savedOn('ben')).toBeNull();
  expect(statSync(file).mode&0o777).toBe(0o600);expect(bytes()).not.toContain('MARKER');expect(readdirSync(dir)).toEqual([KEY_FILE]);
  const db=new DatabaseSync(file),sealed=()=>(db.prepare("SELECT hex(sealed) h FROM wise_keys WHERE user_id='ana'").get() as {h:string}).h,first=sealed();
  keys.save('ana',{key:KEY,profile:7},'2026-12-26');expect(sealed()).not.toBe(first);
  db.exec("INSERT INTO wise_keys SELECT 'ben',sealed,saved_on FROM wise_keys");expect(()=>keys.open('ben')).toThrow(expect.objectContaining({code:'KEY_UNREADABLE'}));
  const other=new WiseKeys(dir,`${SECRET}!`);expect(()=>other.open('ana')).toThrow(expect.objectContaining({code:'KEY_UNREADABLE'}));other.close();
  db.exec("UPDATE wise_keys SET sealed=zeroblob(length(sealed)) WHERE user_id='ben'");expect(()=>keys.open('ben')).toThrow(expect.objectContaining({code:'KEY_UNREADABLE'}));
  const last=Buffer.from(sealed(),'hex').toString('latin1');db.close();expect(bytes()).toContain(last);keys.remove('ana');expect(bytes()).not.toContain(last);
  expect(()=>keys.open('ana')).toThrow(expect.objectContaining({code:'KEY_MISSING'}));keys.close();
 });
 it('needs a long secret, and forgets accounts that may have no key',()=>{
  expect(()=>new WiseKeys(dir,'short')).toThrow();const keys=new WiseKeys(dir,SECRET);keys.save('ana',{key:KEY,profile:7},'2026-12-26');keys.save('ben',{key:KEY,profile:8},'2026-12-26');
  keys.keepOnly(['ana']);expect([keys.savedOn('ana'),keys.savedOn('ben')]).toEqual(['2026-12-26',null]);keys.keepOnly([]);expect(keys.savedOn('ana')).toBeNull();keys.close();
 });
 it('limits tries for each account',()=>{let now=NOW;const take=tries(2,()=>now);take('ana');take('ana');expect(()=>take('ana')).toThrow(expect.objectContaining({code:'KEY_BUSY',params:{minutes:15}}));take('ben');now+=15*60_000;take('ana');});
});

describe('the routes',()=>{
 const admin={id:'ana',email:'ana@example.invalid',name:'Ana',admin:true},ben={id:'ben',email:'ben@example.invalid',name:'Ben',admin:false};
 let dir:string,store:Store,app:Awaited<ReturnType<typeof createApp>>,wise:ReturnType<typeof fake>,answer:(url:URL,n:number)=>Response,lines:string[];
 const start=async(over={})=>{app=await createApp({store,dataDir:dir,adminEmail:admin.email,secret:'synthetic test configuration only',startWorker:false,sendMail:async()=>{},wiseKeySecret:SECRET,wiseFetch:wise.fetcher,...over});app.log.error=((...args:unknown[])=>{lines.push(JSON.stringify(args));}) as never;app.log.warn=app.log.error;
  // A change of administrator ends sessions, so they begin after it.
  for(const {id} of [admin,ben])store.db.prepare('INSERT OR REPLACE INTO sessions VALUES(?,?,?)').run(createHash('sha256').update(id).digest('hex'),id,Date.now()+600_000);};
 beforeEach(async()=>{
  dir=mkdtempSync(join(tmpdir(),'sf-wise-'));lines=[];store=new Store(new DatabaseSync(':memory:'));answer=normal;wise=fake((url,n)=>answer(url,n));
  for(const user of [admin,ben]){store.db.prepare('INSERT INTO users(id,email,name,admin) VALUES(?,?,?,?)').run(user.id,user.email,user.name,+user.admin);}
  await start();
 });
 afterEach(async()=>{await app.close();store.db.close();rmSync(dir,{recursive:true});});
 const call=(method:'GET'|'PUT'|'DELETE'|'POST',url:string,payload?:object|string,user=admin.id,headers={})=>app.inject({method,url:`/api/v1/me/${url}`,headers:{cookie:`splitfairy_session=${user}`,'x-splitfairy-account':user,...(typeof payload==='string'?{'content-type':'application/json'}:{}),...headers},...(payload===undefined?{}:{payload})});
 const save=(key=KEY,readOnly=true)=>call('PUT','wise-key',{key,readOnly});
 const trip=(user=admin,start='2026-10-01',end='2026-10-08')=>store.createTrip(user,'Coast',start,end,'classic',true).id;

 it('save, use, replace and remove a key',async()=>{
  expect((await call('GET','wise-key')).json()).toEqual({available:true,savedOn:null});
  const saved=await save();expect(saved.statusCode).toBe(200);expect(saved.json()).toEqual({available:true,savedOn:expect.stringMatching(/^\d{4}-\d\d-\d\d$/)});
  const rows=await call('POST','wise-rows',{tripId:trip()});expect(rows.statusCode).toBe(200);expect(rows.json()).toMatchObject({rows:[{reference:'CARD-1',amount:-4638}],unread:0,skipped:0});expect(rows.headers['cache-control']).toBe('no-store');
  answer=()=>json({},401);expect((await save('another-synthetic-key-1111')).json().code).toBe('KEY_REFUSED');
  // The old one stays when the new one does not work.
  answer=normal;expect((await call('POST','wise-rows',{tripId:trip()})).statusCode).toBe(200);expect((wise.asked.at(-1)!.init.headers as Record<string,string>).Authorization).toBe(`Bearer ${KEY}`);
  expect((await call('DELETE','wise-key')).json()).toEqual({available:true,savedOn:null});expect((await call('POST','wise-rows',{tripId:trip()})).json().code).toBe('KEY_MISSING');
 });
 it('are for the administrator in a browser only',async()=>{
  expect((await call('GET','wise-key',undefined,ben.id)).json()).toEqual({available:false,savedOn:null});
  for(const answer of [await call('PUT','wise-key',{key:KEY,readOnly:true},ben.id),await call('DELETE','wise-key',undefined,ben.id),await call('POST','wise-rows',{tripId:trip(ben)},ben.id)]){expect(answer.statusCode).toBe(422);expect(answer.json().code).toBe('KEY_OFF');}
  const token=store.createAccessToken(admin,'assistant').token;
  for(const [method,url] of [['GET','wise-key'],['PUT','wise-key'],['DELETE','wise-key'],['POST','wise-rows']] as const)expect((await app.inject({method,url:`/api/v1/me/${url}`,headers:{authorization:`Bearer ${token}`},...(method==='PUT'||method==='POST'?{payload:{}}:{})})).statusCode).toBe(401);
  expect(wise.asked).toEqual([]);
 });
 it('need a key of the right form that is confirmed as read-only, and ask Wise only then',async()=>{
  for(const key of ['short',`${KEY}\nX-Other: 1`,`${KEY} `,'ü'.repeat(30)])expect((await save(key)).json().code).toBe('KEY_SHAPE');
  expect((await save(KEY,false)).json().code).toBe('KEY_READ_ONLY');expect((await call('PUT','wise-key',{key:KEY})).json().code).toBe('KEY_SHAPE');expect(wise.asked).toEqual([]);
 });
 it('use the days of a trip the person is on',async()=>{
  await save();const theirs=trip(ben);expect((await call('POST','wise-rows',{tripId:theirs})).statusCode).toBe(403);
  expect((await call('POST','wise-rows',{tripId:trip(),start:'2020-01-01'})).statusCode).toBe(400);
 });
 it('are limited for each account',async()=>{await save();const id=trip();for(let i=0;i<10;i++)expect((await call('POST','wise-rows',{tripId:id})).statusCode).toBe(200);expect((await call('POST','wise-rows',{tripId:id})).json()).toMatchObject({code:'KEY_BUSY',params:{minutes:15}});});
 it('leave the key and the transactions in no answer, log or file',async()=>{
  const id=trip(),answers=[await save(),await call('GET','wise-key'),await call('POST','wise-rows',{tripId:id}),await call('PUT','wise-key',`{"key":"${KEY}",}`)];
  answer=()=>json({echo:KEY},500);answers.push(await call('POST','wise-rows',{tripId:id}),await save());
  for(const {body} of answers)expect(body).not.toMatch(/MARKER|PRIVATE/);
  expect(lines.join()).not.toMatch(/MARKER|Blue Bay|wise/i);
  const dump=(store.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as {name:string}[]).map(({name})=>JSON.stringify(store.db.prepare(`SELECT * FROM "${name}"`).all())).join();
  expect(dump).not.toMatch(/MARKER|Blue Bay|CARD-1/);
  for(const file of readdirSync(dir,{recursive:true,withFileTypes:true}))if(file.isFile())expect(readFileSync(join(file.parentPath,file.name)).toString('latin1')).not.toMatch(/MARKER|Blue Bay/);
 });
 it('keep a key removed that was being checked meanwhile, and get one list at a time',async()=>{
  await app.close();let go=()=>{};let held:Promise<void>|undefined;const wise=fake(normal);await start({wiseFetch:async(url:string,init:RequestInit)=>{await held;return wise.fetcher(url,init);}});
  await save();const id=trip();held=new Promise(done=>{go=done;});
  const saving=save('another-synthetic-key-1111'),first=call('POST','wise-rows',{tripId:id});await new Promise(done=>setTimeout(done,50));
  expect((await call('POST','wise-rows',{tripId:id})).json()).toMatchObject({code:'KEY_BUSY',params:{minutes:1}});
  expect((await call('DELETE','wise-key')).json().savedOn).toBeNull();go();
  expect((await saving).json().code).toBe('KEY_MISSING');expect((await first).statusCode).toBe(200);expect((await call('GET','wise-key')).json().savedOn).toBeNull();
 });
 it('do not stop the server when the file is damaged',async()=>{
  await app.close();writeFileSync(join(dir,KEY_FILE),'not a database '.repeat(400));await start();
  expect((await call('GET','wise-key')).json()).toEqual({available:false,savedOn:null});expect((await call('GET','wise-links')).statusCode).toBe(200);
  await app.close();await expect(createApp({store,dataDir:dir,adminEmail:admin.email,secret:'synthetic test configuration only',startWorker:false,sendMail:async()=>{},wiseKeySecret:'short'})).rejects.toThrow('32 characters');await start({wiseKeySecret:undefined});
 });
 it('forget the key of a former administrator also while switched off, and keep that of the present one',async()=>{
  await save();await app.close();await start({wiseKeySecret:undefined});await app.close();await start();expect((await call('GET','wise-key')).json().savedOn).not.toBeNull();await app.close();
  await start({adminEmail:ben.email,wiseKeySecret:undefined});await app.close();await start();expect((await call('GET','wise-key')).json().savedOn).toBeNull();
 });
 it('are off without a secret, and forget the key of a former administrator',async()=>{
  await save();await app.close();copyFileSync(join(dir,KEY_FILE),join(dir,'copy'));
  await start({wiseKeySecret:undefined});expect((await call('GET','wise-key')).json()).toEqual({available:false,savedOn:null});expect((await save()).json().code).toBe('KEY_OFF');await app.close();
  await start({adminEmail:ben.email});expect((await call('GET','wise-key',undefined,ben.id)).json()).toEqual({available:true,savedOn:null});await app.close();
  await start();expect((await call('GET','wise-key')).json()).toEqual({available:true,savedOn:null});expect(existsSync(join(dir,'copy'))).toBe(true);
 });
});
