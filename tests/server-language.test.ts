import {DatabaseSync} from 'node:sqlite';
import {expect,it,describe} from 'vitest';
import {createApp} from '../apps/server/src/app.js';
import {Store} from '../apps/server/src/store.js';
import {inviteEmail,settleReminderEmail,signInEmail} from '../apps/server/src/mail.js';
import {sendSettleReminders} from '../apps/server/src/reminders.js';
import type {User} from '../packages/domain/src/model.js';

type Sent={to:string;subject:string;text:string;html?:string};
async function setup(){
 const store=new Store(new DatabaseSync(':memory:')),mails:Sent[]=[];
 const app=await createApp({store,adminEmail:'admin@example.com',secret:'a very long integration test secret',sendMail:async(to,subject,text,html)=>{mails.push({to,subject,text,html});},dataDir:'/tmp/splitfairy-api-tests',startWorker:false});
 const signIn=async(email:string)=>{
  await app.inject({method:'POST',url:'/api/v1/auth/request',payload:{email}});
  const res=await app.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email,code:mails.at(-1)!.subject.slice(0,6)}});
  return {user:res.json() as User,cookie:`splitfairy_session=${res.cookies.find(c=>c.name==='splitfairy_session')!.value}`};
 };
 return {app,store,mails,signIn};
}
const plain=(text:string)=>text.replace(/[\u00a0\u202f]/g,' ');

describe('the language of an account',()=>{
 it('is absent until chosen, kept by a plain rename, and can be given up again',async()=>{
  const {app,signIn}=await setup(),{user,cookie}=await signIn('admin@example.com');
  expect(user).not.toHaveProperty('language');
  const put=async(payload:object)=>app.inject({method:'PUT',url:'/api/v1/me',headers:{cookie},payload}),me=async()=>(await app.inject({url:'/api/v1/me',headers:{cookie}})).json();
  expect((await put({name:'Ana',language:'de'})).json()).toMatchObject({name:'Ana',language:'de'});expect((await me()).language).toBe('de');
  // What an app from before the setting sends.
  expect((await put({name:'Ana Maria'})).json()).toMatchObject({name:'Ana Maria',language:'de'});
  expect((await put({name:'Ana',language:'fr'})).statusCode).toBe(400);
  expect((await signIn('admin@example.com')).user.language).toBe('de');
  expect((await put({name:'Ana',language:null})).json()).not.toHaveProperty('language');expect(await me()).not.toHaveProperty('language');
 });
 it('lives beside the users table, and a language this version does not have counts as none',()=>{
  const db=new DatabaseSync(':memory:'),store=new Store(db),user:User={id:'u',email:'u@example.com',name:'U',admin:false};
  const columns=db.prepare('PRAGMA table_info(users)').all().map(c=>(c as {name:string}).name);
  expect(columns).toEqual(['id','email','name','admin']);
  store.registerUser(user);store.setLanguage('u','de');expect(new Store(db).userByEmail('U@example.com')).toEqual({...user,language:'de'});
  db.prepare("UPDATE user_language SET language='fr'").run();expect(store.userById('u')).toEqual(user);
  store.setLanguage('u','en');store.resetForTests();expect(db.prepare('SELECT count(*) AS n FROM user_language').get()).toMatchObject({n:0});
 });
});

describe('emails',()=>{
 it('go out in the language of whoever gets them, English if there is none',async()=>{
  const {app,store,mails,signIn}=await setup(),admin=await signIn('admin@example.com');
  expect(mails.at(-1)!.subject).toMatch(/^\d{6} is your Splitfairy sign-in code$/);
  const guest=store.userById(admin.user.id)!;store.registerUser({id:'g',email:'gast@example.com',name:'Gast',admin:false});store.setLanguage('g','de');
  const trip=store.createTrip(guest,'Herbst','2026-10-01','2026-10-03');
  const invite=(email:string)=>app.inject({method:'POST',url:`/api/v1/trips/${trip.id}/invites`,headers:{cookie:admin.cookie},payload:{email}});
  await invite('gast@example.com');expect(mails.at(-1)).toMatchObject({to:'gast@example.com',subject:'Einladung zu „Herbst“ auf Splitfairy'});expect(mails.at(-1)!.html).toContain('<html lang="de">');
  await invite('new@example.com');expect(mails.at(-1)).toMatchObject({to:'new@example.com',subject:'Join Herbst on Splitfairy'});
  await app.inject({method:'POST',url:'/api/v1/auth/request',payload:{email:'gast@example.com'}});
  expect(mails.at(-1)!.subject).toMatch(/^\d{6} ist dein Anmeldecode für Splitfairy$/);expect(mails.at(-1)!.text).toContain('Ich habe schon einen Code');
 });
 it('reminds two people of one family each in their own language',async()=>{
  const store=new Store(new DatabaseSync(':memory:')),actor:User={id:'o',email:'o@example.com',name:'O',admin:true};store.registerUser(actor);
  const trip=store.createTrip(actor,'Trip','2026-10-01','2026-10-03');
  const save=(entity:'family'|'person'|'expense',value:any)=>store.mutate(actor,trip.id,{entity,action:'save',mutationId:value.id,expectedVersion:0,value:{version:0,...value}});
  for(const id of ['a','b'])save('family',{id,name:id.toUpperCase()});
  for(const [id,familyId] of [['p','a'],['d','b'],['e','b']]){
   save('person',{id,name:id.toUpperCase(),familyId,weight:1,email:`${id}@example.com`});store.registerUser({id:`u${id}`,email:`${id}@example.com`,name:id,admin:false});
   store.db.prepare("INSERT INTO memberships VALUES(?,?,'member')").run(trip.id,`${id}@example.com`);
   store.db.prepare("INSERT INTO access_audit VALUES(?,'o',?,'accept','member',1)").run(trip.id,`${id}@example.com`);
  }
  store.setLanguage('ud','de');
  save('expense',{id:'x',title:'Dinner',date:'2026-10-01',category:'food',total:300000,payers:[{familyId:'a',amount:300000}],lines:[{id:'l',label:'Dinner',amount:300000,splits:[{amount:300000,eventId:null,weights:['p','d','e'].map(id=>({id,weight:1})),fixed:[],personFixed:[]}]}],notes:'',receiptIds:[],status:'posted'});
  const mails:Sent[]=[];
  await sendSettleReminders(store,async(to,subject,text)=>{mails.push({to,subject,text});},'https://example.com',{now:new Date('2026-10-05T10:00:00Z')});
  const of=(to:string)=>mails.find(m=>m.to===to)!;
  expect(plain(of('d@example.com').subject)).toBe('Erinnerung: B – noch 2.000,00 € offen für Trip');expect(plain(of('d@example.com').text)).toContain('- 2.000,00 € an A');
  expect(of('e@example.com').subject).toBe('Reminder: B still owes €2,000.00 for Trip');
 });
 it('escapes what people typed in German too, and names a removed family',()=>{
  const evil='<b>"X"</b>',mails=[inviteEmail({inviter:evil,tripName:evil,url:'https://e.example/',name:evil,language:'de'}),settleReminderEmail({name:evil,tripName:evil,family:evil,owes:[{to:evil,amount:1}],overdueDays:1,url:'https://e.example/',language:'de'})];
  for(const mail of mails)expect(mail.html).not.toContain('<b>');
  expect(settleReminderEmail({tripName:'T',family:'F',owes:[{amount:1}],overdueDays:2,url:'u',language:'de'}).text).toContain('an eine andere Familie');
  expect(settleReminderEmail({tripName:'T',family:'F',owes:[{amount:1}],overdueDays:2,url:'u'}).text).toContain('to another family');
  expect(signInEmail('123456','de').html).toContain('123 456');
 });
});

it('sends a stable code with the English text, and values where there are any',async()=>{
 const {app,store,signIn}=await setup(),{cookie,user}=await signIn('admin@example.com');
 const get=async(url:string,init:object={})=>{const res=await app.inject({url,headers:{cookie},...init});return [res.statusCode,res.json()];};
 expect(await get('/api/v1/trips',{headers:{}})).toEqual([401,{error:'Sign in required',code:'SIGN_IN_REQUIRED'}]);
 expect(await get('/api/v1/trips/none')).toEqual([403,{error:'Access denied',code:'TRIP_ACCESS_DENIED'}]);
 expect(await get('/api/v1/auth/verify',{method:'POST',payload:{email:'a@example.com',code:'000000'}})).toEqual([401,{error:'Invalid or expired code',code:'SIGN_IN_CODE_INVALID'}]);
 const [status,invalid]=await get('/api/v1/trips',{method:'POST',payload:{}});expect(status).toBe(400);expect(invalid.code).toBe('INVALID_INPUT');expect(JSON.parse(invalid.error)[0].path).toEqual(['name']);
 const trip=store.createTrip(user,'T','2026-10-01','2026-10-02');
 const command=(value:object)=>get(`/api/v1/trips/${trip.id}/commands`,{method:'POST',payload:{entity:'trip',action:'save',mutationId:crypto.randomUUID(),expectedVersion:0,value}});
 expect(await command({currency:'USD'})).toEqual([400,{error:'Trip currency cannot change',code:'TRIP_CURRENCY_FIXED'}]);
 for(let i=0;i<20;i++)store.createAccessToken(user,`t${i}`);
 expect(await get('/api/v1/me/tokens',{method:'POST',payload:{name:'x'}})).toEqual([400,{error:'You can have up to 20 access tokens; revoke one first',code:'TOKENS_LIMIT',params:{max:20}}]);
});
