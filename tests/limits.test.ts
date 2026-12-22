import {deflateSync} from 'node:zlib';
import {Agent,request as httpRequest,type ClientRequest} from 'node:http';
import type {AddressInfo} from 'node:net';
import {DatabaseSync} from 'node:sqlite';
import Fastify from 'fastify';
import sharp from 'sharp';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {createApp} from '../apps/server/src/app.js';
import {checkShape} from '../apps/server/src/body-shape.js';
import {normalizePage,normalizePhoto} from '../apps/server/src/receipt-files.js';
import {uploadRoom} from '../apps/server/src/rooms.js';
import {Store,TRIP_LIMIT} from '../apps/server/src/store.js';
import type {Trip,User} from '../packages/domain/src/model.js';
import {limitedServer,type Member} from './support/limited-server.js';
import {withChunks,withItems} from './support/pictures.js';

// What one person can make the server hold. Where memory is the point, the real server runs in a process of its own
// with the heap it has in production, so that going over it ends that process and fails the test.
vi.setConfig({testTimeout:240_000});

const wait=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
const people=Array.from({length:100},(_,i)=>({id:`00000000-0000-4000-8000-${String(i).padStart(12,'0')}`,name:'P'+i,familyId:'cedar',weight:1,version:1}));
const command=(entity:string,value:unknown,expectedVersion=0,action='save')=>({mutationId:crypto.randomUUID(),entity,action,expectedVersion,value});
/** An expense split between all of `people`, item by item: about 14 KB of a stored trip for each item. */
const expense=(id:string,items:number,change:object={})=>({id,title:'Dinner',date:'2026-10-02',category:'food',total:100*items,payers:[{familyId:'cedar',amount:100*items}],status:'posted',
 lines:Array.from({length:items},(_,i)=>({id:'l'+i,label:'Item '+i,amount:100,splits:[{amount:100,weights:people.map(p=>({id:p.id,weight:1}))}]})),...change});
const at=(member:Member,route='')=>`/api/v1/trips/${member.trip}${route}`;

let server:Awaited<ReturnType<typeof limitedServer>>|undefined;
afterEach(async()=>{await server?.stop();server=undefined;});
const start=async(members=1)=>server=await limitedServer(members,people as Trip['people']);

describe('pictures',()=>{
 const small=()=>sharp({create:{width:300,height:400,channels:3,background:'#fff'}});
 const base64=(picture:Buffer)=>picture.toString('base64');
 it('takes a PNG with texts that unpack to hundreds of megabytes, without unpacking them',async()=>{
  const text=Buffer.concat([Buffer.from('Comment\0\0'),deflateSync(Buffer.alloc(50_000_000,97))]);
  const png=withChunks(await small().png().toBuffer(),Array(6).fill(['zTXt',text])),{accounts:[member],post,peak}=await start(),before=await peak();
  expect((await post(at(member,'/receipts'),JSON.stringify({image:base64(png)}),member)).status).toBe(201);
  expect(await peak()-before).toBeLessThan(100);
 });
 it('refuses an AVIF whose items name the same data over and over, before it is decoded',async()=>{
  const plain=await small().avif().toBuffer(),avif=withItems(plain,50,8,Buffer.alloc(5_000_000,65)),{accounts:[member],post,peak}=await start(),before=await peak();
  const answer=await post(at(member,'/receipts'),JSON.stringify({image:base64(avif)}),member);
  expect(answer).toMatchObject({status:400,text:expect.stringContaining('Save it as a JPEG')});expect(await peak()-before).toBeLessThan(100);
  expect((await sharp(await normalizePage(base64(withItems(plain,2,1,Buffer.from('<x/>'))))).metadata()).format).toBe('jpeg');
 });
 it('refuses a film, and a WebP with more beside the picture than in it',async()=>{
  const avif=await small().avif().toBuffer(),film=Buffer.concat([avif,Buffer.from('\0\0\0\x08moov','latin1')]);
  const webp=await small().webp().toBuffer(),size=Buffer.alloc(4);size.writeUInt32LE(2_000_000);
  const heavy=Buffer.concat([webp,Buffer.from('XMP '),size,Buffer.alloc(2_000_000,65)]);heavy.writeUInt32LE(heavy.length-8,4);
  for(const picture of [film,heavy])for(const normalize of [normalizePage,normalizePhoto])await expect(normalize(base64(picture))).rejects.toThrow('too much besides the picture');
 });
 it('refuses a WebP cut into very many parts',async()=>{
  const webp=await small().webp().toBuffer(),cut=(parts:number)=>{const file=Buffer.concat([webp,...Array(parts).fill(Buffer.from('ALPH\0\0\0\0'))]);file.writeUInt32LE(file.length-8,4);return base64(file);};
  await expect(normalizePage(cut(10_000))).rejects.toThrow('too much besides the picture');
  expect((await sharp(await normalizePage(cut(100))).metadata()).format).toBe('jpeg');
 });
 it('takes photos and screenshots with the data phones put in them, turned the right way and with their colours',async()=>{
  const xmp='<x:xmpmeta xmlns:x="adobe:ns:meta/">'+'<!-- edited -->'.repeat(500)+'</x:xmpmeta>';
  const source=await sharp({create:{width:300,height:400,channels:3,background:'#c04020'}}).withIccProfile('p3').withXmp(xmp).withMetadata({orientation:6}).png().toBuffer();
  const text=['iTXt',Buffer.from('XML:com.adobe.xmp\0\0\0\0\0'+xmp)] as [string,Buffer],shot=withChunks(source,[text,['tEXt',Buffer.from('Software\0Phone')],['tIME',Buffer.alloc(7,1)]]);
  const stored=await normalizePage(base64(shot)),{width,height}=await sharp(stored).metadata();
  expect([width,height]).toEqual([400,300]);
  expect(stored.equals(await sharp(shot).rotate().jpeg({quality:83}).toBuffer())).toBe(true);
  for(const format of ['jpeg','webp','avif'] as const){
   const photo=await small().withIccProfile('p3').withExif({IFD0:{Make:'Phone',ImageDescription:'x'.repeat(20_000)}}).withXmp(xmp).toFormat(format).toBuffer();
   expect((await sharp(await normalizePage(base64(photo))).metadata()).format).toBe('jpeg');
  }
 });
});

describe('bodies',()=>{
 it('counts the parts of a body without parsing it, and nothing inside its strings',()=>{
  const check=(text:string,limit:number)=>()=>checkShape(Buffer.from(text),limit);
  const body=JSON.stringify({a:['{[,:"\\'.repeat(1000),'\\','"',''],'k"\\':1});
  expect(check(body,8)).not.toThrow();expect(check(body,7)).toThrow('too many parts');
  expect(check('['.repeat(33),1000)).toThrow('too many parts');expect(check('[]'.repeat(400),1000)).not.toThrow();
  expect(check('{"a":"never closed',10)).not.toThrow();
 });
 it.each(['commands','receipts','photos','files'])('refuses a body to %s that would be many times its size in memory',async route=>{
  const {accounts:[member],post,peak}=await start(),body='['+Array(5_300_000).fill('{}').join()+']',before=await peak();
  expect((await post(at(member,'/'+route),body,member)).status).toBe(413);
  expect(await peak()-before).toBeLessThan(120);
 });
 it('stops at the first bad item of a list instead of describing thousands of them',async()=>{
  const {accounts:[member],post,peak}=await start(),weights=Array(100).fill({}),split={amount:1,weights};
  const value={...expense('bad',1),lines:Array(500).fill({id:'l',label:'x',amount:1,splits:[split,split,split]})},before=await peak();
  for(let i=0;i<3;i++){
   const answer=await post(at(member,'/commands'),JSON.stringify(command('expense',value)),member);
   expect(answer.status).toBe(400);expect(answer.text.length).toBeLessThan(5000);
   expect(JSON.parse(JSON.parse(answer.text).error)[0].path).toEqual(['lines',0,'splits',0,'weights',0,'id']);
  }
  expect(await peak()-before).toBeLessThan(150);
 });
 it('holds few unfinished bodies of one person, and answers everybody else',async()=>{
  const {accounts:[member,other],open,post,peak}=await start(2),before=await peak(),parked:ClientRequest[]=[];
  for(const path of [at(member,'/commands'),'/mcp'])for(let i=0;i<200;i++){const call=open(path,999_999,member);call.write(Buffer.alloc(999_000,32));parked.push(call);if(i%50===49)await wait(100);}
  await wait(1000);expect(await peak()-before).toBeLessThan(120);
  expect((await post(at(other,'/commands'),JSON.stringify(command('shopping',{id:'milk',text:'Milk',eventId:null,done:false})),other)).status).toBe(200);
  for(const call of parked)call.destroy();
 });
});

/** A small server with the rooms of the real one. The `user` header says who is calling. */
async function gated(options:Parameters<typeof uploadRoom>[1]={}){
 const app=Fastify({bodyLimit:16_000_000}),room=uploadRoom(request=>String(request.headers.user),options),done:string[]=[],agent=new Agent({keepAlive:true});
 app.post('/',{onRequest:room.enterLarge},room.hold(async request=>{const id=String(request.headers.id);done.push(id);return {id};}));
 await app.listen({port:0,host:'127.0.0.1'});
 const {port}=app.server.address() as AddressInfo;
 const open=(user:string,id:string,size:number)=>httpRequest({port,host:'127.0.0.1',method:'POST',agent,headers:{user,id,'content-type':'application/json','content-length':size}}).on('error',()=>{});
 /** A request that is never answered, because the server is closed first, never settles. */
 const send=(user:string,id:string,size:number)=>new Promise<{status:number;retry?:string}>(resolve=>{
  open(user,id,size).on('response',response=>{response.resume();resolve({status:response.statusCode!,retry:response.headers['retry-after']});}).end(JSON.stringify('x'.repeat(size-2)));
 });
 /** Starts to send and stops after the first bytes. */
 const stall=async(user:string,size:number)=>{const call=open(user,'stalled',size);call.write('"x');await wait(100);return call;};
 return {done,open,send,stall,close:()=>{agent.destroy();app.server.closeAllConnections();return app.close();}};
}
describe('rooms',()=>{
 let gate:Awaited<ReturnType<typeof gated>>;
 afterEach(()=>gate.close());
 it('serves everybody else while one person has several uploads stalled',async()=>{
  gate=await gated();
  for(let i=0;i<3;i++)await gate.stall('a',16_000_000);
  const began=Date.now();void gate.send('b','large',9_000_000);await wait(100);
  expect((await gate.send('c','small',2_000_000)).status).toBe(200);
  expect((await gate.send('d','smaller',1_500_000)).status).toBe(200);
  expect(gate.done).toEqual(['small','smaller']);
  // Long before the stalled ones are cut off.
  expect(Date.now()-began).toBeLessThan(15_000);
 });
 it('does not let small uploads keep a large one out',async()=>{
  gate=await gated();
  const first=await gate.stall('a',10_000_000),large=gate.send('b','large',16_000_000);await wait(50);
  // These two would leave too little room for the large one, so only the first may go ahead of it.
  const ahead=await gate.stall('c',5_000_000),behind=gate.send('d','behind',5_000_000);
  await wait(1500);expect(gate.done).toEqual([]);
  first.destroy();expect((await large).status).toBe(200);expect(gate.done[0]).toBe('large');
  ahead.destroy();expect((await behind).status).toBe(200);
 });
 it('cuts off an upload that stopped, and lets the next one in',async()=>{
  gate=await gated({lookMs:300});
  const began=Date.now(),stalled=await gate.stall('a',16_000_000),cut=new Promise(resolve=>stalled.once('close',resolve));
  expect((await gate.send('a','next',16_000_000)).status).toBe(200);await cut;
  expect(Date.now()-began).toBeLessThan(15_000);
 });
 it('gives a request only so long, whether it is let in or waits',async()=>{
  gate=await gated({lookMs:200,stayMs:1500});
  const endless=gate.open('a','endless',16_000_000),cut=new Promise(resolve=>endless.once('close',resolve));endless.write('"');
  const timer=setInterval(()=>endless.write('x'.repeat(5000)),50),began=Date.now();
  try{await wait(100);await cut;}finally{clearInterval(timer);}
  expect(Date.now()-began).toBeGreaterThan(1000);expect(Date.now()-began).toBeLessThan(10_000);
 });
 it('asks somebody who has waited too long to try again',async()=>{
  gate=await gated({stayMs:1000});
  await gate.stall('a',16_000_000);expect(await gate.send('a','late',16_000_000)).toEqual({status:429,retry:'10'});
  expect(gate.done).toEqual([]);
 });
 it('leaves a slow upload alone as long as it moves',async()=>{
  gate=await gated({lookMs:300});
  const size=2_000_000,slow=gate.open('a','slow',size),status=new Promise(resolve=>slow.on('response',response=>resolve(response.statusCode)));
  slow.write('"');for(let i=0;i<20;i++){slow.write('x'.repeat(2000));await wait(75);}
  slow.end('x'.repeat(size-2-40_000)+'"');expect(await status).toBe(200);
 });
 it('asks a person with too many waiting requests to try again, and nobody else',async()=>{
  gate=await gated({queue:2});
  await gate.stall('a',16_000_000);void gate.send('a','1',2_000_000);void gate.send('a','2',2_000_000);await wait(100);
  expect(await gate.send('a','3',2_000_000)).toEqual({status:429,retry:'10'});
  expect((await gate.send('b','other',2_000_000)).status).toBe(200);
 });
});

describe('trips',()=>{
 /** A trip whose notes can be filled with a character up to a share of the limit, counted in characters. */
 const full=()=>{
  const store=new Store(new DatabaseSync(':memory:')),user:User={id:'u',email:'a@example.com',name:'A',admin:true};store.addUser(user);
  const trip=store.createTrip(user,'Lake week','2026-10-01','2026-10-08');
  const put=(trip:Trip)=>store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),trip.id);
  trip.families=[{id:'cedar',name:'Cedar',version:1}];trip.people=people as Trip['people'];put(trip);
  return {store,user,trip,
   fill:(letter:string,share:number)=>{const large=store.getTrip(user,trip.id);large.events=Array.from({length:Math.ceil(TRIP_LIMIT*share/2100)},(_,i)=>({id:'e'+i,title:'Walk',date:'2026-10-02',kind:'activity',owner:'',notes:letter.repeat(2000),participants:[],version:1}) as never);put(large);},
   save:(entity:string,value:unknown,version=0)=>store.mutate(user,trip.id,command(entity,value,version) as never)};
 };
 it('stop growing at a fixed size, and stay open to everybody at once below it',async()=>{
  const {accounts,post,get,peak}=await start(3);let refused='';
  for(const member of accounts)for(let i=0;i<5;i++){
   const answer=await post(at(member,'/commands'),JSON.stringify(command('expense',expense('e'+i,500))),member);
   if(answer.status!==200){expect(answer.status).toBe(400);refused=answer.text;}
  }
  expect(refused).toContain('reached its size limit');
  const trips=await Promise.all(accounts.flatMap(member=>Array.from({length:5},()=>get(at(member),member))));
  for(const {status,text} of trips){expect(status).toBe(200);expect(text.length).toBeGreaterThan(14_000_000);expect(text.length).toBeLessThan(TRIP_LIMIT+100_000);}
  const saved=await Promise.all(accounts.map((member,i)=>post(at(member,'/commands'),JSON.stringify(command('shopping',{id:'s'+i,text:'Milk',eventId:null,done:false})),member)));
  expect(saved.map(answer=>answer.status)).toEqual([200,200,200]);
  expect(await peak()).toBeLessThan(420);
 });
 it('that are larger already can be read, corrected and reduced, but not grow',()=>{
  const store=new Store(new DatabaseSync(':memory:')),user:User={id:'u',email:'a@example.com',name:'A',admin:true};store.addUser(user);
  const trip=store.createTrip(user,'Lake week','2026-10-01','2026-10-08');
  trip.families=[{id:'cedar',name:'Cedar',version:1}];trip.people=people as Trip['people'];
  store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),trip.id);
  const save=(entity:string,value:unknown,version=0,action='save')=>store.mutate(user,trip.id,command(entity,value,version,action) as never);
  save('expense',expense('dinner',5));save('shopping',{id:'milk',text:'Milk',eventId:null,done:false});
  const large=store.getTrip(user,trip.id),many=Math.ceil(TRIP_LIMIT/2100);
  large.events=Array.from({length:many},(_,i)=>({id:'e'+i,title:'Walk',date:'2026-10-02',kind:'activity',owner:'',notes:'n'.repeat(2000),participants:[],version:1}) as never);
  store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(large),trip.id);
  const refused=/reached its size limit/;
  expect(()=>save('shopping',{id:'bread',text:'Bread',eventId:null,done:false})).toThrow(refused);
  expect(()=>save('gear',{id:'tent',text:'Tent',status:'void'})).toThrow(refused);
  expect(()=>store.addFile(user,trip.id,{id:'f',stayId:'none',name:'a',mime:'a',size:1})).toThrow();
  expect(store.getTrip(user,trip.id).events).toHaveLength(many);
  expect(save('expense',{...expense('dinner',5),title:'Meal'},1).expenses[0].title).toBe('Meal');
  expect(save('expense',{...expense('dinner',5),title:'Meal',status:'void'},2).expenses[0].status).toBe('void');
  expect(save('event',{id:'e0'},1,'delete').events).toHaveLength(many-1);
  expect(save('shopping',{id:'milk'},1,'delete').shopping).toEqual([]);
  expect(save('trip',{name:'Lake week, the long one'},store.getTrip(user,trip.id).version).name).toBe('Lake week, the long one');
  for(let i=1;i<200;i++)save('event',{id:'e'+i},1,'delete');
  expect(save('shopping',{id:'bread',text:'Bread',eventId:null,done:false}).shopping).toHaveLength(1);
 });
 it('count bytes, not characters',()=>{
  const {store,trip,fill,save}=full();
  fill('€',.5);expect(()=>save('shopping',{id:'bread',text:'Bread',eventId:null,done:false})).toThrow(/reached its size limit/);
  fill('n',.5);expect(save('shopping',{id:'bread',text:'Bread',eventId:null,done:false}).shopping).toHaveLength(1);
  expect(store.answerSize(trip.id)).toBeGreaterThan(TRIP_LIMIT*.5);
 });
 it('can have their expenses voided when full, but not made larger that way again and again',()=>{
  const {store,user,trip,fill,save}=full();
  for(let i=0;i<9;i++)save('expense',expense('e'+i,500,{lines:expense('e',500).lines.map(line=>({...line,splits:[{amount:100,weights:[{id:people[0].id,weight:1}]}]}))}));
  const rest=TRIP_LIMIT-store.answerSize(trip.id);fill('n',rest/TRIP_LIMIT*.95);
  const each=(store.answerSize(trip.id)-TRIP_LIMIT+rest)/Math.ceil(rest*.95/2100);fill('n',(rest-20_000)/each*2100/TRIP_LIMIT);
  const start=store.answerSize(trip.id);expect(start).toBeGreaterThan(TRIP_LIMIT-50_000);expect(start).toBeLessThan(TRIP_LIMIT);
  const longer=(i:number)=>{const e=store.getTrip(user,trip.id).expenses.find(e=>e.id==='e'+i)!;return {...e,status:'void',lines:e.lines.map(line=>({...line,label:'x'.repeat(300)}))};};
  expect(save('expense',{...store.getTrip(user,trip.id).expenses[0],status:'void'},1).expenses[0].status).toBe('void');
  expect(()=>save('expense',{...longer(1),status:'posted'},1)).toThrow(/reached its size limit/);
  expect(save('expense',longer(1),1).expenses[1].status).toBe('void');
  expect(()=>{for(let i=2;i<9;i++)save('expense',longer(i),1);}).toThrow(/reached its size limit/);
  expect(store.answerSize(trip.id)).toBeLessThan(TRIP_LIMIT+1_100_000);
 });
 it('show the newest versions of an expense that fit in one answer',()=>{
  const store=new Store(new DatabaseSync(':memory:')),user:User={id:'u',email:'a@example.com',name:'A',admin:true};store.addUser(user);
  const trip=store.createTrip(user,'Lake week','2026-10-01','2026-10-08');trip.expenses=[{id:'x'} as never];
  store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),trip.id);
  for(let version=1;version<=5;version++)store.db.prepare('INSERT INTO expense_revisions VALUES(?,?,?,?,?,?)').run(trip.id,'x',version,JSON.stringify({version,notes:'n'.repeat(TRIP_LIMIT*.3)}),'2026-10-02','u');
  expect(store.expenseRevisions(user,trip.id,'x').map(r=>r.expense.version)).toEqual([5,4,3]);
 });
 it('are read one after the other for all the calls in one /mcp request, and answered up to a limit',async()=>{
  const {accounts,post,peak}=await start(3);
  for(const member of accounts)expect((await post(at(member,'/commands'),JSON.stringify(command('expense',expense('e',120))),member)).status).toBe(200);
  const calls=(member:Member)=>JSON.stringify(Array.from({length:100},(_,id)=>({jsonrpc:'2.0',id,method:'tools/call',params:{name:'get_trip',arguments:{trip_id:member.trip}}})));
  for(const {status,text} of await Promise.all(accounts.map(member=>post('/mcp',calls(member),member)))){
   expect(status).toBe(200);const answers=JSON.parse(text) as {result:{isError?:boolean;content:{text:string}[]}}[];
   expect(answers.filter(a=>!a.result.isError)).toHaveLength(1);expect(answers.find(a=>a.result.isError)!.result.content[0].text).toContain('fewer sections');
  }
  expect(await peak()).toBeLessThan(420);
 });
});

it('keeps live updates of one person to a number of connections, and frees them',async()=>{
 const {accounts:[member,other],open}=await start(2),streams:ClientRequest[]=[];
 const connect=(who:Member)=>new Promise<number>(resolve=>{const call=open(at(who,'/events'),0,who,'GET');streams.push(call);call.on('response',response=>{response.resume();resolve(response.statusCode!);}).end();});
 for(let i=0;i<20;i++)expect(await connect(member)).toBe(200);
 expect(await connect(member)).toBe(429);expect(await connect(other)).toBe(200);
 streams[0].destroy();await wait(200);expect(await connect(member)).toBe(200);
 for(const stream of streams)stream.destroy();
});

it('sends stored files piece by piece, however many are asked for at once',async()=>{
 const {accounts:[member],open,post,peak}=await start(),calls:ClientRequest[]=[];
 const stay={id:'cabin',name:'Cabin',from:'2026-10-01',to:'2026-10-08'};
 expect((await post(at(member,'/commands'),JSON.stringify(command('stay',stay)),member)).status).toBe(200);
 const stored=await post(at(member,'/files'),JSON.stringify({stayId:'cabin',name:'a.txt',data:Buffer.alloc(10_000_000,'a').toString('base64')}),member);
 expect(stored.status).toBe(201);const {id}=JSON.parse(stored.text),before=await peak();
 // Nobody reads the answers, so what the server has read of a file stays with it.
 const answers=await Promise.all(Array.from({length:40},()=>new Promise<number>(resolve=>{const call=open(at(member,'/files/'+id),0,member,'GET');calls.push(call);call.on('response',response=>resolve(response.statusCode!)).end();})));
 expect(new Set(answers)).toEqual(new Set([200]));await wait(500);
 expect(await peak()-before).toBeLessThan(100);
 for(const call of calls)call.destroy();
});
it('gives up on requests that never finish, and takes a limited number of connections',async()=>{
 const app=await createApp({store:new Store(new DatabaseSync(':memory:')),adminEmail:'a@example.com',secret:'a very long integration test secret',sendMail:async()=>{},dataDir:'/nonexistent',startWorker:false});
 try{expect(app.server.requestTimeout).toBe(300_000);expect(app.server.maxConnections).toBe(1000);}finally{await app.close();}
});
