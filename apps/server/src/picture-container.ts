import {InputError} from './store.js';

/** What a picture may carry besides itself. Colour profiles, camera data and edit history are far below it. */
const EXTRA=1_000_000;
/** The parts a WebP file may be cut into. */
const PIECES=10_000;
const tooMuch=()=>{throw new InputError('This photo carries too much besides the picture. Save it as a JPEG');};

/** Leaves only what the picture needs: a PNG's texts are compressed, and a decoder unpacks and keeps all of them.
 *  Works within `source` and returns the part of it that is left. */
function barePng(source:Buffer<ArrayBuffer>){
 const seen=new Set<string>();let to=8;
 for(let at=8;at+12<=source.length;){
  const size=source.readUInt32BE(at),type=source.toString('latin1',at+4,at+8),end=at+12+size;
  if(end>source.length)break;
  const small=/^(PLTE|tRNS|gAMA|cHRM|sRGB|iCCP|cICP|sBIT|bKGD|pHYs|eXIf)$/.test(type)&&size<=EXTRA&&!seen.has(type);
  if(small||/^I(HDR|DAT|END)$/.test(type)){seen.add(type);source.copyWithin(to,at,end);to+=end-at;}
  if(type==='IEND')break;
  at=end;
 }
 return source.subarray(0,to);
}
function checkWebp(source:Buffer){
 let extra=0,pieces=0;
 for(let at=12;at+8<=source.length;){
  const size=source.readUInt32LE(at+4);
  if(!/^(VP8.|ALPH|ANIM|ANMF)$/.test(source.toString('latin1',at,at+4)))extra+=size;
  if(extra>EXTRA||++pieces>PIECES)tooMuch();
  at+=8+size+size%2;
 }
}
/** The boxes of a HEIF or AVIF file between two offsets: their type and where their content starts and ends. */
function* boxes(source:Buffer,at:number,end:number):Generator<[string,number,number]>{
 while(at+8<=end){
  let size=source.readUInt32BE(at),start=at+8;
  if(size===1){if(at+16>end)return;size=Number(source.readBigUInt64BE(at+8));start=at+16;}
  const next=size?Math.min(at+size,end):end;if(next<start)return;
  yield [source.toString('latin1',at+4,at+8),start,next];at=next;
 }
}
/** An item of a HEIF or AVIF file is a list of places in the file, and many items can name the same place. The
 *  decoder copies every item out, so together they may not be larger than the file. */
function checkHeif(source:Buffer){
 let named=0;
 for(const [type,start,end] of boxes(source,0,source.length)){
  if(type==='moov')tooMuch();   // a film
  if(type!=='meta')continue;
  for(const [inner,from,to] of boxes(source,start+4,end)){
   if(inner!=='iloc')continue;
   let at=from;const read=(bytes:number)=>{if(at+bytes>to)tooMuch();let n=0;for(let i=0;i<bytes;i++)n=n*256+source[at++];return n;};
   const version=read(1);read(3);
   const sizes=read(2),offset=sizes>>12,length=sizes>>8&15,base=sizes>>4&15,index=version?sizes&15:0,wide=version===2?4:2;
   for(let items=read(wide);items>0;items--){
    read(wide+(version?2:0)+2+base);
    for(let parts=read(2);parts>0;parts--){
     read(index+offset);named+=read(length)||source.length;   // no length means the whole file
     if(named>source.length)tooMuch();
    }
   }
  }
 }
}
/** Everything a decoder unpacks or copies before the size of the picture is known, checked without one. Only the
 *  first bytes decide the format, as in the decoder. Extra data in a JPEG is not compressed and is read once. */
export function checkContainer(source:Buffer<ArrayBuffer>){
 const start=source.toString('latin1',0,12);
 if(start.startsWith('\x89PNG'))return barePng(source);
 if(start.startsWith('RIFF'))checkWebp(source);
 else if(start.endsWith('ftyp',8))checkHeif(source);
 return source;
}
