import {describe,expect,it,vi} from 'vitest';
import {mails,oneTrip,owner,start,type App} from './support/one-trip.js';

oneTrip();
const ask=(app:App,email:string,ip:string)=>app.inject({method:'POST',url:'/api/v1/auth/request',remoteAddress:ip,payload:{email}});
/** All an answer tells whoever sent the request, with the random value replaced. */
const visible=(answer:Awaited<ReturnType<typeof ask>>)=>({status:answer.statusCode,body:answer.json(),names:Object.keys(answer.headers).sort(),cookies:answer.cookies.map(c=>({...c,value:c.value.length}))});

describe('asking for a sign-in code',()=>{
 it('answers at once and the same, whether or not the address has access and the mail server works',async()=>{
  let release=()=>{};const waiting=new Promise<void>(resolve=>release=resolve);
  const slow=await start({sendMail:async(to,_s,text)=>{mails.push({to,text});await waiting;}});
  const known=await Promise.race([ask(slow,owner.email,'192.0.2.1'),new Promise<null>(resolve=>setTimeout(resolve,2000,null))]);
  release();expect(known).not.toBeNull();expect(mails).toHaveLength(1);
  const broken=await start({sendMail:async()=>{throw new Error('synthetic outage');}});
  const failed=await ask(broken,owner.email,'192.0.2.1'),unknown=await ask(slow,'stranger@example.invalid','192.0.2.2');
  expect(visible(known!)).toEqual(visible(unknown));
  // The two servers count requests on their own.
  expect({...visible(failed)}).toEqual(visible(unknown));expect(unknown.json()).toEqual({ok:true});
 });
 it('still tells the operator that the email failed, and not whose it was',async()=>{
  const app=await start({logLevel:'info',sendMail:async()=>{throw new Error('synthetic outage');}});
  const lines:string[]=[],write=vi.spyOn(app.log,'error').mockImplementation((...args:any[])=>{lines.push(JSON.stringify(args));});
  await ask(app,owner.email,'192.0.2.1');await new Promise(resolve=>setImmediate(resolve));
  expect(lines).toEqual([JSON.stringify(['sign-in email failed'])]);write.mockRestore();
 });
 it('waits for emails on their way before the server stops',async()=>{
  let release=()=>{},stopped=false;
  const app=await start({sendMail:()=>new Promise(resolve=>release=resolve)});
  await ask(app,owner.email,'192.0.2.1');const closing=app.close().then(()=>{stopped=true;});
  await new Promise(resolve=>setTimeout(resolve,50));expect(stopped).toBe(false);release();await closing;
 });
});
