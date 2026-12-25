import {execFileSync} from 'node:child_process';
import {mkdir,mkdtemp,readdir,readFile,rm,writeFile} from 'node:fs/promises';
import {createServer,request as httpRequest,type ClientRequest} from 'node:http';
import type {AddressInfo} from 'node:net';
import {DatabaseSync} from 'node:sqlite';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Fastify from 'fastify';
import sharp from 'sharp';
import {expect,it,vi} from 'vitest';
import {createApp} from '../apps/server/src/app.js';
import {heavy} from '../apps/server/src/deskew.js';
import {normalizePage,normalizePhoto,normalizeReportPicture,publishPages} from '../apps/server/src/receipt-files.js';
import {uploadRoom} from '../apps/server/src/rooms.js';
import {claimReceipt,processReceipt,receiptPage} from '../apps/server/src/receipt.js';
import {Store} from '../apps/server/src/store.js';

// The production container has 512 MB for everybody. These tests decode and encode real pages, several of them
// in processes of their own, so they get a time budget for a slow runner.
vi.setConfig({testTimeout:240_000});

function random(seed:number){return()=>{seed=(seed*1664525+1013904223)>>>0;return seed/2**32;};}
/** Level lines of letter-sized boxes on slightly uneven paper, painted straight into pixels. */
function page(width:number,height:number,{noise=0,unit=width/1100}={}){
 const next=random(4),pixels=Buffer.alloc(width*height);
 for(let i=0;i<pixels.length;i++)pixels[i]=230+(noise?(next()-.5)*noise:0);
 for(let y=Math.ceil(60*unit);y<height-30*unit;y+=Math.ceil(52*unit))for(let x=60*unit;x<width-60*unit;x+=22*unit)if(next()>.3)
  for(let j=0;j<24*unit;j++)pixels.fill(20,(y+j)*width+Math.floor(x),(y+j)*width+Math.floor(x+(8+next()*10)*unit));
 return sharp(pixels,{raw:{width,height,channels:1}}).toColourspace('srgb');
}
/** Nothing but noise, which JPEG cannot make small. */
function noise(width:number,height:number){
 const next=random(7),pixels=Buffer.alloc(width*height);for(let i=0;i<pixels.length;i++)pixels[i]=next()*256;
 return sharp(pixels,{raw:{width,height,channels:1}}).toColourspace('srgb').jpeg({quality:60}).toBuffer();
}
const pixels=(image:Buffer)=>sharp(image).raw().toBuffer();
const b64=(image:Buffer)=>image.toString('base64');
const answer=JSON.stringify({message:{content:JSON.stringify({merchant:'Shop',date:'',total:1,items:[{label:'A',amount:1}]})}});
/** Runs the worker over stored pages against a model that listens on a real socket. */
async function sent(pages:Buffer[],redirect?:number){
 const store=new Store(new DatabaseSync(':memory:')),user={id:'u',email:'a@example.com',name:'A',admin:true};store.addUser(user);
 const trip=store.createTrip(user,'Italy','2026-10-01','2026-10-03');
 trip.receipts.push({id:'r',status:'queued',items:[],total:null,merchant:'',date:'',error:null,version:1,authorId:'u',pages:pages.length});
 store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),trip.id);
 let body='',length:string|undefined,encoding:string|undefined;
 const model=createServer((request,response)=>{
  length=request.headers['content-length'];encoding=request.headers['transfer-encoding'];
  if(redirect&&request.url==='/api/chat'){request.resume();response.writeHead(redirect,{location:'/moved/api/chat'}).end();return;}
  const parts:Buffer[]=[];request.on('data',part=>parts.push(part)).on('end',()=>{body=Buffer.concat(parts).toString();response.end(answer);});
 });
 await new Promise<void>(resolve=>model.listen(0,'127.0.0.1',resolve));
 const dir=await mkdtemp(join(tmpdir(),'splitfairy-sent-'));
 try{
  await mkdir(join(dir,'receipts',trip.id),{recursive:true});
  for(const [i,image] of pages.entries())await writeFile(receiptPage(dir,trip.id,'r',i+1),image);
  await processReceipt(store,dir,`http://127.0.0.1:${(model.address() as AddressInfo).port}`,'m',claimReceipt(store)!);
  return {status:store.getTrip(user,trip.id).receipts[0].status,length,encoding,body};
 }finally{model.close();model.closeAllConnections();await rm(dir,{recursive:true,force:true});}
}
const images=(body:string):Buffer[]=>JSON.parse(body).messages[0].images.map((i:string)=>Buffer.from(i,'base64'));
/** What the model was sent, and what was stored, before memory was limited. */
const oldModel=(image:Buffer)=>sharp(image).rotate().grayscale().normalize().sharpen({sigma:1}).jpeg({quality:90}).toBuffer();
const oldStored=(image:Buffer)=>sharp(image).rotate().resize({width:1800,withoutEnlargement:true}).jpeg({quality:83}).toBuffer();

it('sends the model one plain JSON request of a stated length, with every page whole and in order',async()=>{
 // Lengths that leave 0, 1 and 2 bytes over in base64, and one longer than a chunk. Not pictures, so sent as they are.
 const pages=[3000,3001,3002,500_001].map((size,i)=>Buffer.alloc(size,i+1));
 const {status,length,encoding,body}=await sent(pages);
 expect(status).toBe('review');
 expect(encoding).toBeUndefined();expect(Number(length)).toBe(Buffer.byteLength(body));
 expect(images(body)).toEqual(pages);
 expect(JSON.parse(body)).toMatchObject({model:'m',stream:false,think:false,options:{temperature:0}});
});
it.each([307,308])('sends the pages again to where a %i redirect points',async redirect=>{
 const pages=[Buffer.alloc(500_001,1),Buffer.alloc(3000,2)],{status,body}=await sent(pages,redirect);
 expect(status).toBe('review');expect(images(body)).toEqual(pages);
});
it('stores and sends ordinary pages byte for byte as before',async()=>{
 const photo=await page(1500,2000,{noise:30}).jpeg({quality:85}).toBuffer();
 const large=await page(3024,4032,{noise:30}).jpeg({quality:80}).toBuffer();
 for(const image of [photo,large])expect((await normalizePage(b64(image))).equals(await oldStored(image))).toBe(true);
 const stored=await normalizePage(b64(large));
 const eight=images((await sent([photo,stored,photo,stored,photo,stored,photo,stored])).body),before=[await oldModel(photo),await oldModel(stored)];
 for(const [i,image] of eight.entries())expect(image.equals(before[i%2])).toBe(true);
});
it('keeps every pixel of long till receipts',async()=>{
 for(const [width,height] of [[1800,12_000],[455,65_000]]){
  const image=await page(width,height,{noise:10}).jpeg({quality:60}).toBuffer(),stored=await normalizePage(b64(image));
  const {width:w,height:h}=await sharp(stored).metadata();expect([w,h]).toEqual([width,height]);
  expect((await pixels(stored)).equals(await pixels(await oldStored(image)))).toBe(true);
  const [ready]=images((await sent([stored])).body);
  expect((await pixels(ready)).equals(await pixels(await oldModel(stored)))).toBe(true);
 }
});
it('keeps pages that cannot be compressed within a fixed weight, still in proportion',async()=>{
 const image=await noise(1800,6000),{body,status}=await sent(Array(8).fill(image)),ready=images(body);
 expect(status).toBe('review');expect(ready).toHaveLength(8);
 expect(8*(await oldModel(image)).length).toBeGreaterThan(50_000_000);
 expect(ready.reduce((sum,r)=>sum+r.length,0)).toBeLessThanOrEqual(16_000_000);
 for(const r of ready){const {width,height}=await sharp(r).metadata();expect(width).toBeGreaterThan(900);expect(height/width).toBeCloseTo(6000/1800,1);}
});
it('fails a stored file that is neither a picture nor small, instead of sending it',async()=>{
 expect(await sent([Buffer.alloc(17_000_000,1)])).toMatchObject({status:'failed',body:''});
});

it('refuses pictures that could only be decoded in more memory than there is, and says what to do',async()=>{
 const tooLarge=/too large for its format/;
 const webp=b64(await page(1800,7500).webp({quality:40,effort:0}).toBuffer());
 await expect(normalizePage(webp)).rejects.toThrow(tooLarge);await expect(normalizePhoto(webp)).rejects.toThrow(tooLarge);
 await expect(normalizePage(b64(await page(1800,3600).avif({quality:30,effort:0}).toBuffer()))).rejects.toThrow(tooLarge);
 await expect(normalizePage(b64(await page(1800,12_000).jpeg({quality:30,progressive:true,chromaSubsampling:'4:4:4'}).toBuffer()))).rejects.toThrow(tooLarge);
 await expect(normalizePage(b64(await page(1800,9000).ensureAlpha().toColourspace('rgb16').png({progressive:true}).toBuffer()))).rejects.toThrow(tooLarge);
});
it('takes the same formats at the sizes phones and messengers produce',async()=>{
 const at=(width:number,height:number)=>page(width,height);
 const files=[at(3024,4032).webp({quality:60,effort:0}),at(1500,2000).avif({quality:40,effort:0}),at(3024,4032).jpeg({progressive:true}),
  at(3024,4032).withMetadata({orientation:6}).jpeg({progressive:true}),at(1800,12_000).png(),at(1800,16_000).withMetadata({orientation:3}).jpeg()];
 for(const file of files)expect((await sharp(await normalizePage(b64(await file.toBuffer()))).metadata()).format).toBe('jpeg');
});
/** A valid progressive JPEG with one of its passes, over the whole picture, `extra` times more. */
async function inPasses(extra:number){
 const plain=await sharp({create:{width:300,height:400,channels:3,background:'#888'}}).jpeg({progressive:true}).toBuffer();let at=2,table=0,pass:Buffer|null=null;
 while(at<plain.length&&plain[at+1]!==0xd9){
  const kind=plain[at+1],body=at+2+plain.readUInt16BE(at+2);
  if(kind===0xc4)table=at;
  let end=body;if(kind===0xda)while(plain[end]!==0xff||plain[end+1]===0)end++;
  // A first pass of the fine parts. All of them are zero here, so it can be repeated, at full precision.
  if(kind===0xda&&plain[body-3]>0&&plain[body-1]>>4===0&&!pass){pass=Buffer.from(plain.subarray(table,end));pass[body-table-1]=0;}
  at=end;
 }
 return Buffer.concat([plain.subarray(0,at),...Array(extra).fill(pass!),plain.subarray(at)]);
}
it('refuses a picture in more passes than any camera writes, which would keep the server busy for minutes',async()=>{
 const fine=await inPasses(50),many=await inPasses(300);
 // The decoder alone takes both.
 for(const file of [fine,many])expect((await sharp(file).raw().toBuffer()).length).toBe(300*400*3);
 for(const normalize of [normalizePage,normalizePhoto,normalizeReportPicture]){await normalize(b64(fine));await expect(normalize(b64(many))).rejects.toThrow('Invalid photo');}
});
it('refuses other formats by their first bytes, before any decoder sees them',async()=>{
 const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400"/></svg>'.padEnd(200));
 const tiff=await page(300,400).tiff().toBuffer(),gif=await page(300,400).gif().toBuffer();
 for(const image of [svg,tiff,gif])for(const normalize of [normalizePage,normalizePhoto])await expect(normalize(b64(image))).rejects.toThrow('Invalid photo');
});

it('does heavy work one piece at a time, in order, and goes on after a failure',async()=>{
 const log:string[]=[],piece=(name:string,fail=false)=>heavy(async()=>{log.push(name+' in');await new Promise(r=>setTimeout(r,5));log.push(name+' out');if(fail)throw new Error(name);return name;});
 const results=await Promise.allSettled([piece('a'),piece('b',true),piece('c')]);
 expect(log).toEqual(['a in','a out','b in','b out','c in','c out']);
 expect(results.map(r=>r.status)).toEqual(['fulfilled','rejected','fulfilled']);
});

it('makes each page of an upload only when the one before it is on disk',async()=>{
 const root=await mkdtemp(join(tmpdir(),'splitfairy-pages-')),seen:number[]=[];
 const staged=async()=>(await readdir(join(root,'.receipt-work'),{recursive:true})).filter(name=>name.endsWith('.jpg')).length;
 const make=async()=>{seen.push(await staged());return Buffer.from('page');};
 try{
  expect(await publishPages(root,'trip','r',1,[make,make,make],()=>'done')).toBe('done');
  expect(seen).toEqual([0,1,2]);
 }finally{await rm(root,{recursive:true,force:true});}
});

/** A small server with the same gate as the real one. The `user` header says who is calling. */
async function gated(work:(id:string)=>Promise<void>=async()=>{}){
 const app=Fastify({bodyLimit:16_000_000}),room=uploadRoom(request=>String(request.headers.user)),done:string[]=[];
 app.post('/',{onRequest:room.enter},room.hold(async request=>{const id=String(request.headers.id);await work(id);done.push(id);return {id};}));
 await app.listen({port:0,host:'127.0.0.1'});
 const port=(app.server.address() as AddressInfo).port;
 const open=(user:string,id:string,size:number):ClientRequest=>{
  const call=httpRequest({port,host:'127.0.0.1',method:'POST',headers:{user,id,'content-type':'application/json','content-length':size}});
  call.on('error',()=>{});return call;
 };
 const send=(user:string,id:string,size:number,body=JSON.stringify('x'.repeat(size-2)))=>new Promise<number>((resolve,reject)=>{
  open(user,id,size).on('response',response=>{response.resume();resolve(response.statusCode!);}).on('error',reject).end(body);
 });
 return {done,open,send,close:()=>{app.server.closeAllConnections();return app.close();}};
}
/** An upload that starts and then stalls. */
async function stall(server:Awaited<ReturnType<typeof gated>>,user:string,size:number){
 const call=server.open(user,'stalled',size);call.write('"x');await server.send('somebody else','probe',100);return call;
}
it('lets a stalled upload hold up only its own sender',async()=>{
 const server=await gated();
 try{
  const stalled=await stall(server,'a',12_000_000),second=server.send('a','a2',10_000_000);
  expect(await server.send('b','b1',8_000_000)).toBe(200);
  expect(server.done).toEqual(['probe','b1']);
  stalled.destroy();expect(await second).toBe(200);
  expect(server.done).toEqual(['probe','b1','a2']);
 }finally{await server.close();}
});
it('does not read two of the largest uploads at once',async()=>{
 const server=await gated();
 try{
  const stalled=await stall(server,'a',15_000_000),other=server.send('b','b1',15_000_000);
  // Small enough to fit, but behind one that is waiting: otherwise small uploads could keep a large one out for good.
  const small=server.send('c','c1',1000);
  await new Promise(r=>setTimeout(r,300));expect(server.done).toEqual(['probe']);
  stalled.destroy();expect(await Promise.all([other,small])).toEqual([200,200]);
 }finally{await server.close();}
});
it('gives the room back after an upload that never reached its handler',async()=>{
 const server=await gated();
 try{
  for(let i=0;i<4;i++)expect(await server.send('a','bad',10_000_000,'{'.repeat(10_000_000))).toBe(400);
  const waiting=await stall(server,'a',12_000_000),queued=server.open('a','queued',10_000_000);queued.write('"x');
  await server.send('b','b1',100);queued.destroy();waiting.destroy();
  expect(await server.send('a','good',15_000_000)).toBe(200);
 }finally{await server.close();}
});
it('keeps the room of a sender who hung up while the photo is still being worked on',async()=>{
 let started=()=>{},finish=()=>{};const working=new Promise<void>(r=>{started=r;}),finished=new Promise<void>(r=>{finish=r;});
 const server=await gated(async id=>{if(id==='first'){started();await finished;}});
 try{
  const first=server.open('a','first',10_000_000);first.end(JSON.stringify('x'.repeat(9_999_998)));
  await working;first.destroy();
  const second=server.send('a','second',10_000_000);
  await new Promise(r=>setTimeout(r,300));expect(server.done).toEqual([]);
  finish();expect(await second).toBe(200);expect(server.done).toEqual(['first','second']);
 }finally{finish();await server.close();}
});

it.each([['receipts','photos'],['photos','receipts']])('the real server counts %s and %s against the same room',async(stalledRoute,route)=>{
 const store=new Store(new DatabaseSync(':memory:')),user={id:'u',email:'a@example.com',name:'A',admin:true};store.addUser(user);
 const trip=store.createTrip(user,'Italy','2026-10-01','2026-10-03');trip.events.push({id:'dinner',title:'Dinner',date:'2026-10-02'} as never);
 store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),trip.id);
 const authorization='Bearer '+store.createAccessToken(user,'test').token,dataDir=await mkdtemp(join(tmpdir(),'splitfairy-room-'));
 const app=await createApp({store,adminEmail:user.email,secret:'a very long integration test secret',sendMail:async()=>{},dataDir,startWorker:false});
 try{
  await app.listen({port:0,host:'127.0.0.1'});
  const post=(to:string,size:number)=>httpRequest({port:(app.server.address() as AddressInfo).port,host:'127.0.0.1',method:'POST',path:`/api/v1/trips/${trip.id}/${to}`,headers:{authorization,'content-type':'application/json','content-length':size}}).on('error',()=>{});
  const answered=(call:ClientRequest)=>new Promise<number|undefined>(resolve=>call.on('response',response=>{response.resume();resolve(response.statusCode);}));
  const body=JSON.stringify({image:b64(await page(300,400).jpeg().toBuffer()),...(route==='photos'?{eventId:'dinner'}:{})}).padEnd(10_000_000);
  const stalled=post(stalledRoute,12_000_000);stalled.write('{');
  await answered(post(stalledRoute,2).end('{}'));
  let status:number|undefined;const second=answered(post(route,body.length).end(body)).then(s=>{status=s;});
  await new Promise(r=>setTimeout(r,500));expect(status).toBeUndefined();
  stalled.destroy();await second;expect(status).toBe(201);
 }finally{app.server.closeAllConnections();await app.close();await rm(dataDir,{recursive:true,force:true});}
});

it('knows a resent long page that an earlier version stored as another file, and only that one',async()=>{
 const store=new Store(new DatabaseSync(':memory:')),user={id:'u',email:'a@example.com',name:'A',admin:true};store.addUser(user);
 const trip=store.createTrip(user,'Italy','2026-10-01','2026-10-03'),headers={authorization:'Bearer '+store.createAccessToken(user,'test').token};
 const dataDir=await mkdtemp(join(tmpdir(),'splitfairy-resend-')),uploadId='00000000-0000-4000-8000-000000000001';
 const app=await createApp({store,adminEmail:user.email,secret:'a very long integration test secret',sendMail:async()=>{},dataDir,startWorker:false});
 try{
  const image=await page(455,40_000,{noise:10}).jpeg({quality:60}).toBuffer(),other=await page(455,40_000).jpeg({quality:60}).toBuffer();
  const send=(photo:Buffer)=>app.inject({method:'POST',url:`/api/v1/trips/${trip.id}/receipts`,headers,payload:{image:b64(photo),uploadId}});
  expect((await send(image)).statusCode).toBe(201);
  const saved=receiptPage(dataDir,trip.id,uploadId,1),old=await oldStored(image);expect(old.equals(await readFile(saved))).toBe(false);await writeFile(saved,old);
  const again=await send(image);expect(again.statusCode).toBe(200);expect(again.json().id).toBe(uploadId);
  expect((await send(other)).statusCode).toBe(409);expect(store.getTrip(user,trip.id).receipts).toHaveLength(1);
 }finally{await app.close();await rm(dataDir,{recursive:true,force:true});}
});

/** Peak memory in MB above a process that does nothing, once: the limits leave room for noise. On macOS freed blocks
 *  stay in the allocator's cache and count as used, so the cache is switched off; Linux ignores the variable. */
async function peak(image:Buffer,...args:string[]){
 const dir=await mkdtemp(join(tmpdir(),'splitfairy-peak-')),file=join(dir,'page.jpg');
 const run=(...a:string[])=>Number(execFileSync(process.execPath,['--import','tsx','tests/support/receipt-memory.ts',...a],{encoding:'utf8',env:{...process.env,MallocLargeCache:'0'}}));
 try{await writeFile(file,image);const used=run(args[0],file,...args.slice(1))-run('idle');console.info(args.join(' ')+':',used,'MB');return used;}
 finally{await rm(dir,{recursive:true,force:true});}
}
it('reads eight of the longest pages in bounded memory',async()=>{
 const image=await page(455,65_000,{noise:10}).jpeg({quality:60}).toBuffer();
 expect(await peak(image,'worker','8'),'MB for the worker').toBeLessThan(250);
});
it('spends nothing on a drawing with a million parts',async()=>{
 expect(await peak(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400">'+'<g/>'.repeat(900_000)+'</svg>'),'refuse'),'MB for refusing it').toBeLessThan(100);
});
it('takes long receipts from six members at once in bounded memory',async()=>{
 const image=await page(455,65_000,{unit:1}).jpeg({quality:5}).toBuffer();expect(image.length).toBeLessThan(1_400_000);
 expect(await peak(image,'upload','8','6'),'MB for six uploads of eight pages').toBeLessThan(300);
});
