import {describe,expect,it,vi} from 'vitest';
import {Store} from '../apps/server/src/store.js';
import {addSession,cookie,mails,oneTrip,other,owner,shown,start,store,trip,type App} from './support/one-trip.js';

oneTrip();
describe('invitation emails',()=>{
 const invite=(app:App,email:string,user=owner,id=trip)=>app.inject({method:'POST',url:`/api/v1/trips/${id}/invites`,headers:{cookie:cookie(user)},payload:{email}});
 it('go to 15 relatives and twice more to each, but not without end to one address',async()=>{
  const app=await start();
  for(let round=0;round<3;round++)for(let i=0;i<15;i++)expect((await invite(app,`r${i}@example.invalid`)).statusCode).toBe(200);
  const answers=[];for(let i=0;i<12;i++)answers.push((await invite(app,'r0@example.invalid')).statusCode);
  expect(answers).toEqual([200,200,...Array(10).fill(429)]);expect(mails.filter(m=>m.to==='r0@example.invalid')).toHaveLength(5);
  const before=store.invitations({...other,email:'r0@example.invalid'}),refused=await invite(app,'r0@example.invalid');
  expect(refused.json()).toMatchObject({code:'INVITES_LIMIT',error:'Too many invitation emails. Please try again tomorrow.'});
  expect(shown(429,refused.json())).toEqual(['Too many invitation emails. Please try again tomorrow.','Zu viele Einladungen per E-Mail. Bitte versuch es morgen noch einmal.']);
  // The invitation that was sent last still stands, and others are not held up.
  expect(store.invitations({...other,email:'r0@example.invalid'})).toEqual(before);expect(before).toHaveLength(1);
  expect((await invite(app,'new@example.invalid')).statusCode).toBe(200);
 });
 it('stop at a total for each sender, over all trips and after a restart, until a day has passed',async()=>{
  vi.useFakeTimers({toFake:['Date'],now:new Date('2026-03-01T12:00:00Z')});
  let app=await start();const second=store.createTrip(owner,'Second','2026-03-01','2026-03-03').id;
  for(let i=0;i<100;i++)expect((await invite(app,`p${i}@example.invalid`,owner,i%2?trip:second)).statusCode).toBe(200);
  app=await start({store:new Store(store.db)});
  expect((await invite(app,'one-more@example.invalid')).statusCode).toBe(429);expect(mails).toHaveLength(100);
  const theirs=store.createTrip(other,'Theirs','2026-03-01','2026-03-03','classic',true).id;
  expect((await invite(app,'one-more@example.invalid',other,theirs)).statusCode).toBe(200);
  vi.setSystemTime(new Date('2026-03-02T12:00:01Z'));store.prune();
  expect((await invite(app,'one-more@example.invalid')).statusCode).toBe(200);
 });
 it('reach one address at most 20 times a day, whoever sends them',async()=>{
  const app=await start();let sent=0;
  for(let n=0;n<8;n++){
   const user={id:`s${n}`,admin:false,name:'S',email:`s${n}@example.invalid`};store.addUser(user);addSession(user);
   const id=store.createTrip(user,'T','2026-03-01','2026-03-03','classic',true).id;
   for(let i=0;i<5;i++)if((await invite(app,'target@example.invalid',user,id)).statusCode===200)sent++;
  }
  expect([sent,mails.length]).toEqual([20,20]);
 });
 it('let one person invite another to many trips on one day, and still end somewhere',async()=>{
  const app=await start(),ids=Array.from({length:16},(_,i)=>store.createTrip(owner,`T${i}`,'2026-03-01','2026-03-03').id),answers=[];
  for(const id of ids)answers.push((await invite(app,'partner@example.invalid',owner,id)).statusCode);
  expect(answers).toEqual([...Array(15).fill(200),429]);
  expect(store.invitations({...other,email:'partner@example.invalid'})).toHaveLength(15);
 });
 it('do not count when the mail server did not take them',async()=>{
  let down=true;const app=await start({sendMail:async(to:string)=>{if(down)throw new Error('down');mails.push({to} as typeof mails[number]);}});
  for(let i=0;i<8;i++)expect((await invite(app,'guest@example.invalid')).statusCode).toBe(500);
  down=false;const answers=[];for(let i=0;i<6;i++)answers.push((await invite(app,'guest@example.invalid')).statusCode);
  expect(answers).toEqual([200,200,200,200,200,429]);expect(mails).toHaveLength(5);
 });
 it('end after 300 attempts a day, also when the mail server refuses them all',async()=>{
  let asked=0;const app=await start({sendMail:async()=>{asked++;throw new Error('refused');}});
  for(let i=0;i<300;i++)expect((await invite(app,`p${i}@example.invalid`)).statusCode).toBe(500);
  expect((await invite(app,'one-more@example.invalid')).statusCode).toBe(429);expect(asked).toBe(300);
 });
 it('count when an assistant sends them, and refusals for another reason do not count',async()=>{
  const app=await start(),{token}=store.createAccessToken(owner,'assistant');
  const call=async(email:string)=>(await app.inject({method:'POST',url:'/mcp',headers:{authorization:`Bearer ${token}`,'content-type':'application/json',accept:'application/json, text/event-stream'},payload:{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'invite_member',arguments:{trip_id:trip,email}}}})).json().result;
  for(let i=0;i<8;i++)expect((await invite(app,owner.email)).json().code).toBe('ALREADY_MEMBER');
  for(let i=0;i<5;i++)expect((await call('guest@example.invalid')).isError).toBeFalsy();
  const refused=await call('guest@example.invalid');
  expect(refused.isError).toBe(true);expect(JSON.stringify(refused)).toContain('Too many invitation emails');
  expect((await invite(app,'guest@example.invalid')).statusCode).toBe(429);expect(mails).toHaveLength(5);
 });
});
