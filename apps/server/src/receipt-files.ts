import {linkSync,statSync,unlinkSync} from 'node:fs';
import {mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {basename,join} from 'node:path';
import sharp from 'sharp';
import type {FastifyReply,FastifyRequest} from 'fastify';
import type {Trip} from '../../../packages/domain/src/model.js';
import {heavy,MAX_PIXELS,OPTIMISED_PIXELS} from './deskew.js';
import {receiptPage} from './receipt.js';
import {ConflictError,InputError,type Store} from './store.js';

/** What decoding one photo may hold in memory. Ordinary JPEG and PNG are read a few lines at a time and are far
 *  below it at any accepted size. */
const DECODE_BYTES=125_000_000;
/** Refuses anything but a photo in a format we take, of at most `maxPixels`, that can be decoded within
 *  DECODE_BYTES. The first bytes are looked at first, so that no other decoder ever sees the upload. */
async function checkPhoto(source:Buffer,maxPixels:number){
 const start=source.subarray(0,12).toString('latin1');
 if(!/^(\xff\xd8\xff|\x89PNG|RIFF[^]{4}WEBP|[^]{4}ftyp)/.test(start))throw new InputError('Invalid photo');
 const photo=await sharp(source).metadata(),{format,depth,channels,isProgressive,chromaSubsampling,orientation=1,autoOrient}=photo;
 const pixels=autoOrient.width*autoOrient.height;
 if(!['jpeg','png','webp','heif'].includes(format)||pixels>maxPixels)throw new InputError('Invalid photo');
 // Bytes held for each pixel, measured: WebP and AVIF decode the whole picture at once, more than once over.
 // So does a picture stored in passes, and one that has to be turned must be whole before it can be.
 const raw=channels*(depth==='uchar'?1:2);let held=orientation>1?raw:0;
 if(format==='heif')held+=raw*7;
 else if(format==='webp')held+=10;
 else if(isProgressive)held+=format==='png'?raw:2*(channels===3&&chromaSubsampling==='4:2:0'?1.5:channels);
 if(pixels*held>DECODE_BYTES)throw new InputError('This photo is too large for its format. Save it as a smaller JPEG');
 return autoOrient;
}
const decoded=(data:string)=>{
 const source=Buffer.from(data,'base64');
 if(source.length<100||source.length>10_000_000)throw new InputError('Invalid image size');
 return source;
};
const orInvalid=(error:unknown)=>{throw error instanceof InputError?error:new InputError('Invalid photo');};
/** An uploaded receipt page (base64) as it is stored: upright, at most 1800 pixels wide, JPEG. The height is not
 *  limited beyond the pixel limit: shrinking a long narrow till receipt is what would make it unreadable. */
export async function normalizePage(data:string){
 const source=decoded(data);
 try{
  const {width,height}=await checkPhoto(source,MAX_PIXELS),scale=Math.min(1,1800/width);
  return await sharp(source,{limitInputPixels:MAX_PIXELS}).rotate().resize({width:1800,withoutEnlargement:true})
   .jpeg({quality:83,optimiseCoding:width*height*scale**2<=OPTIMISED_PIXELS}).toBuffer();
 }catch(error){return orInvalid(error);}
}
/** A photo of a stay or a plan (base64) and its thumbnail, as they are stored. */
export async function normalizePhoto(data:string){
 const source=decoded(data),limitInputPixels=40_000_000;
 try{
  await checkPhoto(source,limitInputPixels);
  const upright=sharp(source,{limitInputPixels}).rotate();
  return {image:await upright.clone().resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).jpeg({quality:82,mozjpeg:true}).toBuffer(),
   thumb:await upright.clone().resize({width:480,height:360,fit:'cover'}).jpeg({quality:76,mozjpeg:true}).toBuffer()};
 }catch(error){return orInvalid(error);}
}

/** How much of the uploads may be in memory: one body of the largest size for each person, and half as much again
 *  in all, so that one large upload does not keep everybody else waiting. */
export const LARGEST=16_000_000;
const ROOM=1.5*LARGEST;
/** Bodies up to this size need no room. All but the longest receipts are saved in far less. */
export const ORDINARY=1_000_000;
/** The longest a body may take to arrive once there is room for it. */
const ARRIVAL_MS=300_000;
/** Holds back the bodies of uploads until there is room for them. A photo in a JSON body takes several
 *  times its size in memory, so this has to happen before the body is read: `enter` is an `onRequest` hook, and
 *  `hold` wraps the handler. `enterLarge` lets ordinary bodies through at once. Waiting costs the sender time and the server next to nothing. */
export function uploadRoom(who:(request:FastifyRequest)=>string){
 type Seat={user:string;size:number;reading:boolean;working:boolean;admit:()=>void;leave:()=>void};
 const seats=new WeakMap<object,Seat>(),held=new Map<string,number>();let waiting:Seat[]=[],used=0;
 const next=()=>{
  for(const seat of [...waiting]){
   if(used+seat.size>ROOM)return;   // in turn, so that small uploads cannot keep a large one out
   if((held.get(seat.user)??0)+seat.size>LARGEST)continue;
   waiting=waiting.filter(other=>other!==seat);seat.reading=true;
   used+=seat.size;held.set(seat.user,(held.get(seat.user)??0)+seat.size);seat.admit();
  }
 };
 const enter=(request:FastifyRequest,reply:FastifyReply)=>new Promise<void>((resolve,reject)=>{
  const stated=Number(request.headers['content-length']??LARGEST),user=who(request);let timer:NodeJS.Timeout|undefined;
  const seat:Seat={user,size:Math.min(stated,LARGEST),reading:false,working:false,
   admit(){timer=setTimeout(()=>{if(!seat.working)request.raw.destroy();},ARRIVAL_MS);timer.unref();resolve();},
   leave(){
    seat.leave=()=>{};clearTimeout(timer);
    if(seat.reading){
     used-=seat.size;const rest=held.get(user)!-seat.size;
     if(rest)held.set(user,rest);else held.delete(user);
    }else{waiting=waiting.filter(other=>other!==seat);reject(Object.assign(new Error('Upload stopped'),{statusCode:400}));}
    next();
   }};
  // A sender can hang up while the photo is being worked on. The photo is still in memory then.
  const gone=()=>{if(!seat.working)seat.leave();};
  reply.raw.once('finish',gone).once('close',gone);
  seats.set(request,seat);waiting.push(seat);next();
 });
 const enterLarge=async(request:FastifyRequest,reply:FastifyReply)=>{
  if(Number(request.headers['content-length']??LARGEST)>ORDINARY)await enter(request,reply);
 };
 const hold=<T>(handler:(request:FastifyRequest,reply:FastifyReply)=>Promise<T>)=>async(request:FastifyRequest,reply:FastifyReply)=>{
  const seat=seats.get(request);if(!seat)return handler(request,reply);
  seat.working=true;
  try{return await handler(request,reply);}finally{seat.leave();}
 };
 return {enter,enterLarge,hold};
}

const staging=(root:string)=>join(root,'.receipt-work');
const sameFile=(a:string,b:string)=>{
 const left=statSync(a,{throwIfNoEntry:false}),right=statSync(b,{throwIfNoEntry:false});
 return !!left&&!!right&&left.dev===right.dev&&left.ino===right.ino;
};

// Stage and verify the bytes asynchronously. No other request in the single writer can
// run between linking the first page, committing SQLite and rolling back failed links.
// A page given as a function is made only when its turn comes, so one page at a time is in memory.
// `published` can answer from what is already there instead, once every page is staged.
export async function publishPages<T>(root:string,tripId:string,id:string,first:number,pages:(Buffer|(()=>Promise<Buffer>))[],commit:()=>T,published?:(staged:string[])=>Promise<T|undefined>){
 await mkdir(join(root,'receipts',tripId),{recursive:true});
 await mkdir(staging(root),{recursive:true,mode:0o700});
 const dir=await mkdtemp(join(staging(root),tripId+'.'));
 const files=pages.map((page,i)=>{
  const dest=receiptPage(root,tripId,id,first+i);
  return {page,dest,temp:join(dir,basename(dest))};
 });
 let clean=true;
 try{
  for(const {page,temp} of files)await heavy(async()=>{
   const bytes=typeof page==='function'?await page():page;
   if(!bytes.length)throw new Error('Empty receipt page');
   await writeFile(temp,bytes,{flag:'wx',mode:0o600,flush:true});
   if(!bytes.equals(await readFile(temp)))throw new Error('Page verification failed');
  });
  const earlier=await published?.(files.map(file=>file.temp));if(earlier!==undefined)return earlier;
  try{
   for(const {temp,dest} of files)linkSync(temp,dest);
   return commit();
  }catch(error){
   clean=false;
   for(const {temp,dest} of files)if(sameFile(temp,dest))unlinkSync(dest);
   clean=true;
   if((error as NodeJS.ErrnoException).code==='EEXIST')throw new ConflictError('Receipt pages already exist');
   throw error;
  }
 }finally{
  if(clean)await rm(dir,{recursive:true,force:true}).catch(()=>{/* startup recovery */});
 }
}

// Delete only the specific links this process installed. An interrupted write or a
// different upload with the same name must never cause a committed page to disappear.
export async function recoverPages(store:Store,root:string){
 const dirs=await readdir(staging(root),{withFileTypes:true}).catch(error=>{
  if(error.code==='ENOENT')return [];
  throw error;
 });
 for(const entry of dirs){
  if(!entry.isDirectory()||!/^[-\da-f]{36}\.[a-z0-9]{6}$/i.test(entry.name))continue;
  const dir=join(staging(root),entry.name),tripId=entry.name.slice(0,36);
  const row=store.db.prepare('SELECT data FROM trips WHERE id=?').get(tripId);
  let trip:Trip|undefined;
  if(row){
   try{trip=JSON.parse(String(row.data));}catch{continue;}
   if(trip?.id!==tripId||!Array.isArray(trip.receipts))continue;
  }
  for(const name of await readdir(dir)){
   const page=name.match(/^([-\da-f]{36})(?:\.p([2-8]))?\.jpg$/i);
   if(!page||trip?.receipts.some(r=>r.id===page[1]&&(r.pages??1)>=Number(page[2]??1)))continue;
   const dest=join(root,'receipts',tripId,name);
   if(sameFile(join(dir,name),dest))unlinkSync(dest);
  }
  await rm(dir,{recursive:true,force:true});
 }
 await retireSources(store,root);
}

export async function retireSources(store:Store,root:string,tripId?:string){
 const rows=store.db.prepare('SELECT * FROM receipt_sources WHERE pending=1 AND (? IS NULL OR trip_id=?)').all(tripId??null,tripId??null);
 for(const row of rows){
  const trip=String(row.trip_id),id=String(row.source_id),target=String(row.target_id);
  const count=JSON.parse(String(row.source)).pages??1;
  for(let i=0;i<count;i++){
   const path=receiptPage(root,trip,id,i+1);
   const bytes=await readFile(path).catch(error=>{if(error.code!=='ENOENT')throw error;});
   if(!bytes)continue;
   const copy=await readFile(receiptPage(root,trip,target,Number(row.first_page)+i));
   if(!bytes.equals(copy))throw new Error('Merged pages differ');
   await rm(path,{force:true});
  }
  store.db.prepare('UPDATE receipt_sources SET pending=0 WHERE trip_id=? AND source_id=?').run(trip,id);
 }
}
