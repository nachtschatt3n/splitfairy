import {describe,expect,it,vi} from 'vitest';
import {mails,oneTrip,owner,shown,start,store,type App} from './support/one-trip.js';

oneTrip();
const ask=(app:App,email:string,ip:string,browser?:string)=>app.inject({method:'POST',url:'/api/v1/auth/request',remoteAddress:ip,headers:browser?{cookie:browser}:{},payload:{email}});
const enter=(app:App,email:string,code:string,ip:string,browser?:string)=>app.inject({method:'POST',url:'/api/v1/auth/verify',remoteAddress:ip,headers:browser?{cookie:browser}:{},payload:{email,code}});
const browserOf=(answer:Awaited<ReturnType<typeof ask>>)=>answer.cookies.filter(c=>c.name==='splitfairy_browser').map(c=>`${c.name}=${c.value}`)[0];
const mailed=()=>mails.at(-1)!.text.match(/\b\d{6}\b/)![0],wrong=(code:string)=>code==='000000'?'111111':'000000';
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

describe('wrong codes of a stranger',()=>{
 it('do not block the right code in the browser that asked for it',async()=>{
  const app=await start(),mine=await ask(app,owner.email,'192.0.2.1'),code=mailed();
  const theirs=await ask(app,owner.email,'198.51.100.1');expect(browserOf(theirs)).not.toBe(browserOf(mine));
  for(let i=0;i<10;i++)expect((await enter(app,owner.email,wrong(mailed()),`198.51.100.${i}`,browserOf(theirs))).statusCode).toBe(401);
  const right=await enter(app,owner.email,code,'192.0.2.1',browserOf(mine));
  expect(right.statusCode).toBe(200);expect(right.json().email).toBe(owner.email);
  // It is used up, also for a browser that knows nothing of the first.
  expect((await enter(app,owner.email,code,'192.0.2.1',browserOf(mine))).statusCode).toBe(401);
  expect(store.db.prepare('SELECT count(*) n FROM browser_codes').get()).toEqual({n:0});
 });
 it('lock everyone else out with a message that says what to do, also where nobody has access',async()=>{
  const app=await start();await ask(app,owner.email,'192.0.2.1');const code=mailed();await ask(app,'stranger@example.invalid','192.0.2.2');
  const answers=[];
  for(const email of [owner.email,'stranger@example.invalid']){
   const seen=[];for(let i=0;i<12;i++)seen.push((await enter(app,email,wrong(code),`198.51.100.${i}`)).json());
   answers.push(seen.map(x=>x.code));expect(shown(401,seen[11])).toEqual([
    'Too many wrong codes for this address. Wait up to an hour, or ask the administrator for a sign-in link.',
    'Zu viele falsche Codes für diese Adresse. Warte bis zu einer Stunde oder bitte den Administrator um einen Anmeldelink.']);
  }
  expect(answers[0]).toEqual([...Array(10).fill('SIGN_IN_CODE_INVALID'),'SIGN_IN_LOCKED','SIGN_IN_LOCKED']);expect(answers[1]).toEqual(answers[0]);
  expect((await enter(app,owner.email,code,'203.0.113.1')).json().code).toBe('SIGN_IN_LOCKED');
 });
 it('cannot be repeated without end by asking for codes in many browsers',async()=>{
  const app=await start(),browsers:string[]=[];let compared=0;
  for(let i=0;i<8;i++)browsers.push(browserOf(await ask(app,owner.email,`198.51.100.${i}`))!);
  expect(mails).toHaveLength(5);
  const tries=()=>Number(store.db.prepare('SELECT coalesce(sum(attempts),0) n FROM browser_codes').get()!.n);
  for(let round=0;round<8;round++)for(const [i,browser] of browsers.entries()){await enter(app,owner.email,'000000',`203.0.${round}.${i}`,browser);}
  compared=tries();expect(compared).toBeLessThanOrEqual(20);
 });
 it('leaves a code usable in another browser than the one that asked',async()=>{
  const app=await start(),laptop=browserOf(await ask(app,owner.email,'192.0.2.1'));await ask(app,owner.email,'192.0.2.2');
  expect((await enter(app,owner.email,mailed(),'192.0.2.1',laptop)).statusCode).toBe(200);
 });
});
