import {expect,type Page} from '@playwright/test';
import {execFileSync,spawn,type ChildProcess} from 'node:child_process';
import {existsSync,mkdtempSync,readdirSync,readFileSync,rmSync} from 'node:fs';
import {createServer,type AddressInfo} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {E2E_ENV} from './env.js';

const freePort=()=>new Promise<number>((resolve,reject)=>{const probe=createServer().on('error',reject).listen(0,'127.0.0.1',()=>{const {port}=probe.address() as AddressInfo;probe.close(()=>resolve(port));});});
/** The built server for one test alone, with a database that may be broken, a log that can be read, and restarts. */
export async function ownServer(){
 const root=mkdtempSync(join(tmpdir(),'sf-e2e-')),port=await freePort(),origin=`http://127.0.0.1:${port}`,mailDir=join(root,'mail');
 const env={...process.env,...E2E_ENV,PORT:String(port),PUBLIC_URL:origin,DATA_DIR:join(root,'data'),MAIL_CAPTURE_DIR:mailDir,LOG_LEVEL:'info'};
 let child:ChildProcess,log='';
 const start=async()=>{
  child=spawn(process.execPath,['dist/server/apps/server/src/index.js'],{env,stdio:['ignore','pipe','pipe']});
  for(const stream of [child.stdout!,child.stderr!])stream.on('data',data=>{log+=data;});
  await expect.poll(()=>fetch(`${origin}/readyz`).then(r=>r.status,()=>0),{timeout:20_000}).toBe(200);
 };
 const stop=async()=>{if(child.exitCode===null&&child.signalCode===null){const gone=new Promise(done=>child.once('exit',done));child.kill('SIGTERM');await gone;}};
 await start();
 return {
  origin,database:join(root,'data','splitfairy.sqlite'),
  /** Everything the server wrote since the first start. */
  log:()=>log,
  mails:():{to:string;subject:string;text:string}[]=>existsSync(mailDir)?readdirSync(mailDir).map(f=>JSON.parse(readFileSync(join(mailDir,f),'utf8'))):[],
  signIn:async(page:Page,email:string,name:string)=>{
   const code=execFileSync(process.execPath,['dist/server/scripts/signin-code.js',email],{env,encoding:'utf8'}).match(/\b\d{6}\b/)![0];
   await expect(await page.request.post(`${origin}/api/v1/auth/verify`,{data:{email,code,name}})).toBeOK();
  },
  restart:async()=>{await stop();await start();},
  close:async()=>{await stop();rmSync(root,{recursive:true,force:true});},
 };
}
