/** Run in a process of its own: prints the peak memory in MB of preparing one stored page for the model.
 *  `plain` is the same page without deskewing, as v0.18.0 did it; `measure` only finds the tilt; `idle` does nothing. `worker` takes a number of pages (default 1) and
 *  `upload` sends the file as that many pages of one receipt to the real server, from this many members at once. `refuse` is one page that must not be taken. */
import {copyFile,mkdir,mkdtemp,readFile,rm} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {request as httpRequest} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {estimateTilt} from '../../apps/server/src/deskew.js';
import {normalizePage} from '../../apps/server/src/receipt-files.js';
import {claimReceipt,processReceipt,receiptPage} from '../../apps/server/src/receipt.js';
import {Store} from '../../apps/server/src/store.js';

const [mode,file,pages='1',members='1']=process.argv.slice(2);
if(mode==='plain')await sharp(await readFile(file)).rotate().grayscale().normalize().sharpen({sigma:1}).jpeg({quality:90}).toBuffer();
else if(mode==='measure')await estimateTilt(await readFile(file));
else if(mode==='refuse')await normalizePage((await readFile(file)).toString('base64')).then(()=>{throw new Error('Not refused');},()=>{});
else if(mode==='worker'){
 const store=new Store(new DatabaseSync(':memory:')),user={id:'u',email:'a@example.com',name:'A',admin:true};store.addUser(user);
 const trip=store.createTrip(user,'Italy','2026-10-01','2026-10-03');
 trip.receipts.push({id:'r',status:'queued',items:[],total:null,merchant:'',date:'',error:null,version:1,authorId:'u',pages:Number(pages)});
 store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),trip.id);
 const dir=await mkdtemp(join(tmpdir(),'splitfairy-memory-'));
 try{
  await mkdir(join(dir,'receipts',trip.id),{recursive:true});for(let page=1;page<=Number(pages);page++)await copyFile(file,receiptPage(dir,trip.id,'r',page));
  await processReceipt(store,dir,'http://ollama.local:11434','m',claimReceipt(store)!,async()=>new Response('{}'));
 }finally{await rm(dir,{recursive:true,force:true});}
}else if(mode==='upload'){
 const {createApp}=await import('../../apps/server/src/app.js');
 const store=new Store(new DatabaseSync(':memory:')),dir=await mkdtemp(join(tmpdir(),'splitfairy-memory-'));
 const app=await createApp({store,adminEmail:'u0@example.com',secret:'a very long integration test secret',sendMail:async()=>{},dataDir:dir,startWorker:false});
 try{
  const users=Array.from({length:Number(members)},(_,i)=>({id:'u'+i,email:`u${i}@example.com`,name:'A',admin:true}));for(const user of users)store.addUser(user);
  const url=await app.listen({port:0,host:'127.0.0.1'}),image=(await readFile(file)).toString('base64');
  const body=Buffer.from(JSON.stringify({image,more:Array(Number(pages)-1).fill(image)}));
  // Not `fetch`, which would keep several copies of each body in the process being measured.
  const send=(path:string,token:string)=>new Promise<number|undefined>((resolve,reject)=>{
   httpRequest(url+path,{method:'POST',headers:{'Content-Type':'application/json','Content-Length':body.length,authorization:'Bearer '+token}},
    response=>{response.resume();resolve(response.statusCode);}).on('error',reject).end(body);
  });
  const answers=await Promise.all(users.map(async user=>{
   const trip=store.createTrip(user,'Italy','2026-10-01','2026-10-03');
   return send(`/api/v1/trips/${trip.id}/receipts`,store.createAccessToken(user,'test').token);
  }));
  if(answers.some(status=>status!==201))throw new Error('Upload answered '+answers);
 }finally{await app.close();await rm(dir,{recursive:true,force:true});}
}
// On Linux maxRSS can carry over from the parent process; VmHWM starts at zero with this one.
const own=process.platform==='linux'?(await readFile('/proc/self/status','utf8')).match(/VmHWM:\s*(\d+)/)?.[1]:undefined;
console.log(Math.round(Number(own??process.resourceUsage().maxRSS)/1024));
