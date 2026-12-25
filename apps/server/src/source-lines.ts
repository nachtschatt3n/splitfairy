import {readdirSync,readFileSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {SourceMap} from 'node:module';
import {join} from 'node:path';
import {heavy} from './deskew.js';

/** Places that were looked up already. Anyone can invent more, so the list starts again when it is full. */
const REMEMBERED=2000;
const SOURCE=/^[\w@./-]{1,200}$/;
export type ShippedApp=ReturnType<typeof shippedApp>;
/** The app as the build left it in `dist`: `web` is served, and `maps` leads from its files back to the source. Without a build
 *  nothing is known. */
export function shippedApp(dist:string|undefined,unusable:()=>void){
 const read=<T>(work:(dist:string)=>T,none:T)=>{try{return dist?work(dist):none;}catch{return none;}};
 /** As `runningBuild` in the app names it. */
 const build=read(from=>readFileSync(join(from,'web/index.html'),'utf8').match(/\/assets\/index-([\w-]+)\.js/)?.[1]??null,null);
 const files=new Set(read(from=>readdirSync(join(from,'web/assets')).filter(name=>name.endsWith('.js')),[]));
 const fileOf=(position:string)=>position.split(':')[0];
 const seen=new Map<string,string|null>();
 /** `path:line`, the position itself where no source is known, or null for one that would tell about Wise (decision 014). */
 function lineOf(map:SourceMap,position:string){
  const [,line,column]=position.split(':').map(Number),at=map.findEntry(line-1,column-1);
  // The nearest entry before it may be of another line, and then it says nothing about this one.
  if(!('originalSource' in at)||at.generatedLine!==line-1||typeof at.originalSource!=='string')return position;
  return /wise/i.test(at.originalSource)?null:SOURCE.test(at.originalSource)?`${at.originalSource}:${at.originalLine+1}`:position;
 }
 return {build,has:(position:string)=>files.has(fileOf(position)),
  /** Never fails. A map takes about fifty megabytes while it is read, so one is open at a time, and none is kept. */
  async lines(positions:readonly string[]):Promise<Map<string,string|null>>{
   const found=new Map<string,string|null>(),open=new Map<string,string[]>();
   for(const position of new Set(positions)){
    const known=seen.get(position);
    if(known!==undefined)found.set(position,known);else open.set(fileOf(position),[...open.get(fileOf(position))??[],position]);
   }
   for(const [file,wanted] of open)await heavy(async()=>{
    let map:SourceMap|null=null;
    try{if(dist&&files.has(file))map=new SourceMap(JSON.parse(await readFile(join(dist,'maps',`${file}.map`),'utf8')));}catch{unusable();}
    for(const position of wanted){
     let line:string|null=position;try{if(map)line=lineOf(map,position);}catch{unusable();}
     if(seen.size>=REMEMBERED)seen.clear();
     seen.set(position,line);found.set(position,line);
    }
   });
   return found;
  }};
}
