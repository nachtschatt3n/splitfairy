/** Valid pictures with more in them than a picture. */
import {crc32} from 'node:zlib';

/** A PNG with these chunks before its pixels. */
export function withChunks(png:Buffer,chunks:[type:string,data:Buffer][]){
 const made=chunks.map(([type,data])=>{
  const body=Buffer.concat([Buffer.from(type,'latin1'),data]),length=Buffer.alloc(4),sum=Buffer.alloc(4);
  length.writeUInt32BE(data.length);sum.writeUInt32BE(crc32(body));return Buffer.concat([length,body,sum]);
 });
 return Buffer.concat([png.subarray(0,33),...made,png.subarray(33)]);
}
const u16=(n:number)=>{const b=Buffer.alloc(2);b.writeUInt16BE(n);return b;},u32=(n:number)=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;};
const box=(type:string,...parts:Buffer[])=>{const data=Buffer.concat(parts);return Buffer.concat([u32(data.length+8),Buffer.from(type,'latin1'),data]);};
function* boxes(data:Buffer):Generator<[string,Buffer]>{
 for(let at=0;at<data.length;){const size=data.readUInt32BE(at);yield [data.toString('latin1',at+4,at+8),data.subarray(at+8,at+size)];at+=size;}
}
/** An AVIF of one image with these metadata items beside it. Each names the same `text` this many times over. */
export function withItems(avif:Buffer,items:number,times:number,text:Buffer){
 const outer=new Map(boxes(avif)),meta=new Map(boxes(outer.get('meta')!.subarray(4))),picture=outer.get('mdat')!,ftyp=box('ftyp',outer.get('ftyp')!);
 const ids=Array.from({length:items},(_,i)=>100+i),first=meta.get('iinf')!.subarray(6);
 const build=(data:number)=>{
  const place=(id:number,count:number,at:number,size:number)=>[u16(id),u16(0),u16(count),...Array(count).fill(Buffer.concat([u32(at),u32(size)]))];
  meta.set('iloc',Buffer.concat([Buffer.from([0,0,0,0,0x44,0]),u16(items+1),...place(1,1,data,picture.length),...ids.flatMap(id=>place(id,times,data+picture.length,text.length))]));
  meta.set('iinf',Buffer.concat([Buffer.alloc(4),u16(items+1),first,...ids.map(id=>box('infe',Buffer.from([2,0,0,0]),u16(id),u16(0),Buffer.from('mime\0application/rdf+xml\0')))]));
  meta.set('iref',Buffer.concat([Buffer.alloc(4),...ids.map(id=>box('cdsc',u16(id),u16(1),u16(1)))]));
  return box('meta',Buffer.alloc(4),...[...meta].map(([type,content])=>box(type,content)));
 };
 const at=ftyp.length+build(0).length+8;
 return Buffer.concat([ftyp,build(at),box('mdat',picture,text)]);
}
