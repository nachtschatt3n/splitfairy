import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {expect,it,vi} from 'vitest';
import {estimateTilt,MAX_PIXELS} from '../apps/server/src/deskew.js';
import {claimReceipt,processReceipt,receiptPage} from '../apps/server/src/receipt.js';
import {Store} from '../apps/server/src/store.js';

// These tests render and measure real images, up to 33 in one case. At vitest's 5 s default a CI runner timed
// out at 5.06 s with every measurement right, so the default measured the machine rather than the code.
vi.setConfig({testTimeout:60_000});

/** A repeatable random source, so a failure here is a failure tomorrow. */
function random(seed:number){return()=>{seed=(seed*1664525+1013904223)>>>0;return seed/2**32;};}
const WIDTH=560,HEIGHT=760;
/** Letter-sized boxes in lines, a label on the left and a price on the right. Boxes rather than
 *  text, so the result does not depend on which fonts the machine has. */
function paper(seed=1,{width=WIDTH,height=HEIGHT}={}){
 const next=random(seed);let boxes='';
 for(let y=50;y<height-50;y+=26){
  const word=(from:number,letters:number)=>{for(let i=0;i<letters;i++)if(next()>.15){const tall=next()>.6?14:10;boxes+=`<rect x="${from+i*11}" y="${y-tall}" width="${4+Math.floor(next()*5)}" height="${tall}"/>`;}};
  word(36,5+Math.floor(next()*16));
  if(next()>.3)word(width-36-55,5);
 }
 return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#fff"/>${boxes}</svg>`)).png().toBuffer();
}
/** The same paper as a phone sees it, turned clockwise by `degrees`. */
async function photo(degrees:number,seed=1){
 return sharp(await paper(seed)).rotate(degrees,{background:'#d8d4cc'}).blur(1.1).modulate({brightness:.94}).jpeg({quality:62}).toBuffer();
}
/** Grey noise of the given strength over an optional picture. */
async function noisy(strength:number,under?:Buffer){
 const next=random(7),base=under?await sharp(under).grayscale().raw().toBuffer({resolveWithObject:true}):null;
 const width=base?.info.width??WIDTH,height=base?.info.height??HEIGHT,channels=base?.info.channels??1;
 const pixels=Buffer.alloc(width*height);
 for(let i=0;i<pixels.length;i++)pixels[i]=Math.max(0,Math.min(255,(base?base.data[i*channels]:128)+(next()+next()+next()-1.5)*strength));
 return sharp(pixels,{raw:{width,height,channels:1}}).jpeg({quality:90}).toBuffer();
}

it.each([-14,-9,-4.5,-2,-1,1,2,4.5,9,14])('measures a receipt turned %s degrees',async degrees=>{
 for(const seed of [1,2,3])expect(Math.abs(await estimateTilt(await photo(degrees,seed))-degrees)).toBeLessThanOrEqual(.3);
});
it('measures between half degrees, not only at them',async()=>{
 for(const degrees of [-6.7,-3.3,3.3,7.2])expect(Math.abs(await estimateTilt(await photo(degrees))-degrees)).toBeLessThanOrEqual(.15);
});
it('leaves a tilt too small to matter alone',async()=>{
 for(const degrees of [-.2,.2])expect(await estimateTilt(await photo(degrees))).toBe(0);
});
it('answers exactly zero for a receipt that is already level',async()=>{
 for(const seed of [1,2,3]){
  expect(await estimateTilt(await paper(seed))).toBe(0);
  expect(await estimateTilt(await photo(0,seed))).toBe(0);
 }
});
it('still measures a tilt through camera noise',async()=>{
 expect(Math.abs(await estimateTilt(await noisy(60,await photo(-6)))+6)).toBeLessThanOrEqual(.3);
});
it.each(['#fff','#808080','#000'])('leaves a blank %s page alone',async background=>{
 expect(await estimateTilt(await sharp({create:{width:WIDTH,height:HEIGHT,channels:3,background}}).jpeg().toBuffer())).toBe(0);
});
it.each([20,120,500])('leaves pure noise of strength %s alone',async strength=>{
 expect(await estimateTilt(await noisy(strength))).toBe(0);
});
it('does not take scattered blobs for lines of text',async()=>{
 for(let seed=1;seed<=12;seed++){
  const next=random(seed);let blobs='';
  for(let i=0;i<450;i++)blobs+=`<rect x="${next()*550}" y="${next()*750}" width="${4+next()*6}" height="${8+next()*6}"/>`;
  expect(await estimateTilt(await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="560" height="760"><rect width="100%" height="100%" fill="#fff"/>${blobs}</svg>`)).png().toBuffer())).toBe(0);
 }
});
it('is not steered by the table: long slanted edges are not text',async()=>{
 const grain=Array.from({length:14},(_,i)=>`<line x1="0" y1="${i*55}" x2="760" y2="${i*55+80}" stroke="#444" stroke-width="3"/>`).join('');
 const table=(inside:Buffer|null)=>sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="760" height="900"><rect width="100%" height="100%" fill="#b89878"/>${grain}</svg>`)).composite(inside?[{input:inside,left:100,top:70}]:[]).jpeg().toBuffer();
 expect(await estimateTilt(await table(null))).toBe(0);
 expect(await estimateTilt(await table(await paper()))).toBe(0);
});
it('leaves a tilt outside its range alone instead of guessing at the limit',async()=>{
 for(const degrees of [-30,-20,-18,-17,-16,16,17,18,20,30,45])for(const seed of [1,2,3])expect(await estimateTilt(await photo(degrees,seed))).toBe(0);
});
it('leaves too little print to judge alone',async()=>{
 const few='<rect x="100" y="100" width="8" height="12"/><rect x="300" y="116" width="8" height="12"/><rect x="450" y="128" width="8" height="12"/>';
 expect(await estimateTilt(await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="560" height="760"><rect width="100%" height="100%" fill="#fff"/>${few}</svg>`)).png().toBuffer())).toBe(0);
});
it('answers zero for bytes that are not a picture, and for one too large to decode',async()=>{
 expect(await estimateTilt(Buffer.from([1,2,3]))).toBe(0);
 const side=Math.ceil(Math.sqrt(MAX_PIXELS))+50;
 const huge=await sharp(await photo(6)).resize(side,side,{fit:'fill'}).jpeg({quality:40}).toBuffer();
 expect(await estimateTilt(huge)).toBe(0);
});

/** Runs the real worker over stored pages and returns what the model was sent. */
async function sent(pages:Buffer[]){
 const store=new Store(new DatabaseSync(':memory:')),user={id:'u',email:'a@example.com',name:'A',admin:true};store.addUser(user);
 const trip=store.createTrip(user,'Italy','2026-10-01','2026-10-03');
 trip.receipts.push({id:'r',status:'queued',items:[],total:null,merchant:'',date:'',error:null,version:1,authorId:'u',pages:pages.length});
 store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),trip.id);
 const dir=await mkdtemp(join(tmpdir(),'splitfairy-deskew-'));
 try{
  await mkdir(join(dir,'receipts',trip.id),{recursive:true});
  for(const [i,page] of pages.entries())await writeFile(receiptPage(dir,trip.id,'r',i+1),page);
  let images:Buffer[]=[];
  await processReceipt(store,dir,'http://ollama.local:11434','m',claimReceipt(store)!,async(_url,init)=>{
   images=JSON.parse(String(init!.body)).messages[0].images.map((i:string)=>Buffer.from(i,'base64'));
   return new Response(JSON.stringify({message:{content:JSON.stringify({merchant:'Shop',date:'',total:1,items:[{label:'A',amount:1}]})}}));
  });
  expect(store.getTrip(user,trip.id).receipts[0].status).toBe('review');
  const stored=await Promise.all(pages.map((_,i)=>readFile(receiptPage(dir,trip.id,'r',i+1))));
  return {images,stored};
 }finally{await rm(dir,{recursive:true,force:true});}
}
const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
/** What the model was sent before there was any deskewing. */
const undeskewed=(image:Buffer)=>sharp(image).rotate().grayscale().normalize().sharpen({sigma:1}).jpeg({quality:90}).toBuffer();

it('levels each page by its own angle, in order, and leaves the stored photos untouched',async()=>{
 const pages=[await photo(4.5,1),await photo(-7,2),await photo(0,3),Buffer.from([1,2,3])];
 const {images,stored}=await sent(pages);
 expect(images).toHaveLength(4);
 for(const image of images.slice(0,2))expect(Math.abs(await estimateTilt(image))).toBeLessThanOrEqual(.3);
 // Nothing of the page is cut off: the canvas grows to hold the turned photo.
 for(const i of [0,1]){
  const before=await sharp(pages[i]).metadata(),after=await sharp(images[i]).metadata();
  expect(after.width).toBeGreaterThan(before.width);expect(after.height).toBeGreaterThan(before.height);
 }
 expect(sha(images[2])).toBe(sha(await undeskewed(pages[2])));
 expect(images[3]).toEqual(pages[3]);
 expect(stored.map(sha)).toEqual(pages.map(sha));
});
it('turns a photo the way its orientation tag says before measuring it',async()=>{
 // The tag says "turn me a quarter clockwise", so the pixels are stored turned the other way.
 const upright=await photo(5),tagged=await sharp(await sharp(upright).rotate(-90).toBuffer()).withMetadata({orientation:6}).jpeg().toBuffer();
 expect(Math.abs(await estimateTilt(tagged)-5)).toBeLessThanOrEqual(.3);
 const [image]=(await sent([tagged])).images,{width,height}=await sharp(image).metadata();
 expect(height).toBeGreaterThan(width);
 expect(Math.abs(await estimateTilt(image))).toBeLessThanOrEqual(.3);
});
it('does not turn a very long page whose levelled canvas would be enormous',async()=>{
 // Within the decode limit as it stands, but turning it would swing the corners out to three times the area.
 const next=random(4);let boxes='';
 for(let y=60;y<19_700;y+=52)for(let x=60;x<1040;x+=22)if(next()>.3)boxes+=`<rect x="${x}" y="${y-24}" width="${8+Math.floor(next()*10)}" height="24"/>`;
 const long=await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="20000"><rect width="100%" height="100%" fill="#fff"/><g transform="skewY(8)">${boxes}</g></svg>`)).jpeg({quality:60}).toBuffer();
 expect(1100*20_000).toBeLessThan(MAX_PIXELS);
 expect(Math.abs(await estimateTilt(long)-8)).toBeLessThanOrEqual(.3);
 const [image]=(await sent([long])).images,after=await sharp(image).metadata();
 expect([after.width,after.height]).toEqual([1100,20_000]);
},30_000);

/** Slanted lines of letter-sized boxes, painted straight into pixels: SVG cannot draw a page this tall. */
function tall(width:number,height:number,degrees:number){
 const next=random(4),pixels=Buffer.alloc(width*height,240),slope=Math.tan(degrees*Math.PI/180),unit=width/1100;
 for(let y=-width*slope;y<height;y+=52*unit)for(let x=60*unit;x<width-60*unit;x+=22*unit)if(next()>.3){
  const letter=(8+next()*10)*unit;
  for(let j=0;j<24*unit;j++)for(let i=0;i<letter;i++){const at=Math.floor(x+i),line=Math.round(y+j+at*slope);if(line>=0&&line<height)pixels[line*width+at]=20;}
 }
 return sharp(pixels,{raw:{width,height,channels:1}}).toColourspace('srgb').jpeg({quality:80}).toBuffer();
}
/** Peak memory in MB of a fresh process, because a peak never goes down. The lowest of three: noise only adds. */
async function peaks(page:Buffer,modes:string[]){
 const dir=await mkdtemp(join(tmpdir(),'splitfairy-tall-')),file=join(dir,'page.jpg');
 try{
  await writeFile(file,page);
  return modes.map(mode=>Math.min(...[1,2,3].map(()=>Number(execFileSync(process.execPath,['--import','tsx','tests/support/receipt-memory.ts',mode,file],{encoding:'utf8'})))));
 }finally{await rm(dir,{recursive:true,force:true});}
}
it('turning a very long page needs about as much memory as sending it as it is',async()=>{
 const page=await tall(1800,12_000,14.5),[image]=(await sent([page])).images;
 expect((await sharp(image).metadata()).width).toBeGreaterThan(4000);
 expect(Math.abs(await estimateTilt(image))).toBeLessThanOrEqual(.3);
 const [plain,deskewed]=await peaks(page,['plain','worker']);
 expect(plain).toBeGreaterThan(100);
 expect(deskewed,`${deskewed} MB, against ${plain} MB without deskewing`).toBeLessThan(plain*1.4);
},60_000);
it('measures the tallest possible page without holding all of it in memory',async()=>{
 const [idle,measuring]=await peaks(await tall(455,65_000,6),['idle','measure']);
 expect(measuring-idle,'MB for measuring').toBeLessThan(80);
},60_000);
