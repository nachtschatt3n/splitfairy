/** Run in a process of its own: prints the peak memory in MB of preparing one stored page for the model.
 *  `plain` is the same page without deskewing, as v0.18.0 did it; `measure` only finds the tilt; `idle` does nothing. */
import {copyFile,mkdir,mkdtemp,readFile,rm} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {estimateTilt} from '../../apps/server/src/deskew.js';
import {claimReceipt,processReceipt,receiptPage} from '../../apps/server/src/receipt.js';
import {Store} from '../../apps/server/src/store.js';

const [mode,file]=process.argv.slice(2);
if(mode==='plain')await sharp(await readFile(file)).rotate().grayscale().normalize().sharpen({sigma:1}).jpeg({quality:90}).toBuffer();
else if(mode==='measure')await estimateTilt(await readFile(file));
else if(mode==='worker'){
 const store=new Store(new DatabaseSync(':memory:')),user={id:'u',email:'a@example.com',name:'A',admin:true};store.addUser(user);
 const trip=store.createTrip(user,'Italy','2026-10-01','2026-10-03');
 trip.receipts.push({id:'r',status:'queued',items:[],total:null,merchant:'',date:'',error:null,version:1,authorId:'u'});
 store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),trip.id);
 const dir=await mkdtemp(join(tmpdir(),'splitfairy-memory-'));
 try{
  await mkdir(join(dir,'receipts',trip.id),{recursive:true});await copyFile(file,receiptPage(dir,trip.id,'r',1));
  await processReceipt(store,dir,'http://ollama.local:11434','m',claimReceipt(store)!,async()=>new Response('{}'));
 }finally{await rm(dir,{recursive:true,force:true});}
}
// On Linux maxRSS can carry over from the parent process; VmHWM starts at zero with this one.
const own=process.platform==='linux'?(await readFile('/proc/self/status','utf8')).match(/VmHWM:\s*(\d+)/)?.[1]:undefined;
console.log(Math.round(Number(own??process.resourceUsage().maxRSS)/1024));
