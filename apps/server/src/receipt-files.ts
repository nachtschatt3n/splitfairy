import {linkSync,renameSync,rmSync,statSync,unlinkSync} from 'node:fs';
import {mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {basename,join} from 'node:path';
import sharp from 'sharp';
import type {Trip} from '../../../packages/domain/src/model.js';
import {REPORT_LIMITS} from '../../../packages/domain/src/reports.js';
import {heavy,MAX_PIXELS,OPTIMISED_PIXELS} from './deskew.js';
import {checkContainer} from './picture-container.js';
import {receiptPage} from './receipt.js';
import {ConflictError,InputError,type Store} from './store.js';

/** What decoding one photo may hold in memory. Ordinary JPEG and PNG are read a few lines at a time and are far
 *  below it at any accepted size. */
const DECODE_BYTES=125_000_000;
/** More passes than any camera or program writes. Each one goes over the whole picture again, and a crafted file has thousands. */
const MAX_PASSES=100;
function passes(source:Buffer){let n=0;for(let at=source.indexOf('ffda','hex');at>=0;at=source.indexOf('ffda',at+2,'hex'))n++;return n;}
/** Refuses anything but a photo in a format we take, of at most `maxPixels`, that can be decoded within
 *  DECODE_BYTES. The first bytes are looked at first, so that no other decoder ever sees the upload. */
async function checkPhoto(source:Buffer,maxPixels:number){
 const start=source.subarray(0,12).toString('latin1');
 if(!/^(\xff\xd8\xff|\x89PNG|RIFF[^]{4}WEBP|[^]{4}ftyp)/.test(start))throw new InputError('PHOTO_INVALID');
 const photo=await sharp(source).metadata(),{format,depth,channels,isProgressive,chromaSubsampling,orientation=1,autoOrient}=photo;
 const pixels=autoOrient.width*autoOrient.height;
 if(format==='jpeg'&&isProgressive&&passes(source)>MAX_PASSES)throw new InputError('PHOTO_INVALID');
 if(!['jpeg','png','webp','heif'].includes(format)||pixels>maxPixels)throw new InputError('PHOTO_INVALID');
 // Bytes held for each pixel, measured: WebP and AVIF decode the whole picture at once, more than once over.
 // So does a picture stored in passes, and one that has to be turned must be whole before it can be.
 const raw=channels*(depth==='uchar'?1:2);let held=orientation>1?raw:0;
 if(format==='heif')held+=raw*7;
 else if(format==='webp')held+=10;
 else if(isProgressive)held+=format==='png'?raw:2*(channels===3&&chromaSubsampling==='4:2:0'?1.5:channels);
 if(pixels*held>DECODE_BYTES)throw new InputError('PHOTO_TOO_LARGE');
 return autoOrient;
}
const decoded=(data:string)=>{
 const source=Buffer.from(data,'base64');
 if(source.length<100||source.length>10_000_000)throw new InputError('IMAGE_SIZE');
 return source;
};
/** Whether two stored pages show the same: compared in strips, so that neither is decoded whole. */
export async function samePicture(a:string,b:string){
 const [one,two]=[await sharp(a).metadata(),await sharp(b).metadata()],{width,height}=one;
 if(two.width!==width||two.height!==height)return false;
 const strip=Math.max(1,Math.floor(8_000_000/width));
 for(let top=0;top<height;top+=strip){
  const pixels=(page:string)=>sharp(page).extract({left:0,top,width,height:Math.min(strip,height-top)}).raw().toBuffer();
  if(!(await pixels(a)).equals(await pixels(b)))return false;
 }
 return true;
}
const orInvalid=(error:unknown)=>{throw error instanceof InputError?error:new InputError('PHOTO_INVALID');};
/** An uploaded receipt page (base64) as it is stored: upright, at most 1800 pixels wide, JPEG. The height is not
 *  limited beyond the pixel limit: shrinking a long narrow till receipt is what would make it unreadable. */
export async function normalizePage(data:string){
 let source=decoded(data);
 try{
  source=checkContainer(source);
  const {width,height}=await checkPhoto(source,MAX_PIXELS),scale=Math.min(1,1800/width);
  return await sharp(source,{limitInputPixels:MAX_PIXELS}).rotate().resize({width:1800,withoutEnlargement:true})
   .jpeg({quality:83,optimiseCoding:width*height*scale**2<=OPTIMISED_PIXELS}).toBuffer();
 }catch(error){return orInvalid(error);}
}
/** A photo of a stay or a plan (base64) and its thumbnail, as they are stored. */
export async function normalizePhoto(data:string){
 let source=decoded(data);const limitInputPixels=40_000_000;
 try{
  source=checkContainer(source);
  await checkPhoto(source,limitInputPixels);
  const upright=sharp(source,{limitInputPixels}).rotate();
  return {image:await upright.clone().resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).jpeg({quality:82,mozjpeg:true}).toBuffer(),
   thumb:await upright.clone().resize({width:480,height:360,fit:'cover'}).jpeg({quality:76,mozjpeg:true}).toBuffer()};
 }catch(error){return orInvalid(error);}
}
/** The picture in a report (base64) as it is stored. The app sends a small JPEG, so nothing else is taken. It is drawn
 *  again, which leaves out all that a file can carry besides its pixels. */
export async function normalizeReportPicture(data:string){
 const {pictureBytes,pictureSide}=REPORT_LIMITS,source=decoded(data);
 if(source.length>pictureBytes)throw new InputError('IMAGE_SIZE');
 if(source.toString('latin1',0,3)!=='\xff\xd8\xff')throw new InputError('PHOTO_INVALID');
 return heavy(async()=>{
  try{
   // Not much larger than the app makes it: a small file can hold thousands of passes over a large picture.
   const limitInputPixels=(2*pictureSide)**2;await checkPhoto(source,limitInputPixels);
   const upright=sharp(source,{limitInputPixels}).rotate().resize({width:pictureSide,height:pictureSide,fit:'inside',withoutEnlargement:true});
   // A second encoding can come out larger than the first.
   for(const quality of [82,65,45]){const image=await upright.clone().jpeg({quality,mozjpeg:true}).toBuffer();if(image.length<=pictureBytes)return image;}
   throw new InputError('IMAGE_SIZE');
  }catch(error){return orInvalid(error);}
 });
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
   if((error as NodeJS.ErrnoException).code==='EEXIST')throw new ConflictError('RECEIPT_PAGES_EXIST');
   throw error;
  }
 }finally{
  if(clean)await rm(dir,{recursive:true,force:true}).catch(()=>{/* startup recovery */});
 }
}

// Photos and documents of a stay or plan. The bytes are written elsewhere first, so a file in `folder` is either
// linked by the trip or left over, never one still arriving: `commit` checks, calls `place` and saves the trip
// without letting any other request run in between. What an upload that failed had placed is removed again.
export async function publishFiles<T>(root:string,tripId:string,folder:string,files:Record<string,Buffer>,commit:(place:()=>void)=>T){
 await mkdir(staging(root),{recursive:true,mode:0o700});
 const dir=await mkdtemp(join(staging(root),tripId+'.')),names=Object.keys(files),placed:string[]=[];
 try{
  for(const name of names)await writeFile(join(dir,name),files[name],{flag:'wx',mode:0o600,flush:true});
  await mkdir(folder,{recursive:true});
  return commit(()=>{for(const name of names){renameSync(join(dir,name),join(folder,name));placed.push(join(folder,name));}});
 }catch(error){
  for(const path of placed)rmSync(path,{force:true});
  throw error;
 }finally{await rm(dir,{recursive:true,force:true}).catch(()=>{/* startup recovery */});}
}
/** Removes the files in `folder` that the trip no longer has. `kept` is asked after the folder was listed, and nothing
 *  else runs until the rest is gone, so an upload that finished meanwhile counts. */
export async function removeUnlinked(folder:string,kept:()=>Set<string>){
 const names=await readdir(folder).catch(()=>[] as string[]),keep=kept();
 for(const name of names)if(!keep.has(name.replace(/(-thumb)?\.jpg$/,'')))rmSync(join(folder,name),{force:true});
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
