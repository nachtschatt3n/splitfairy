import {DatabaseSync,backup} from 'node:sqlite';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {Store} from '../apps/server/src/store.js';
import {createApp} from '../apps/server/src/app.js';

const admin={id:'a',name:'A <script>',email:'a@example.com',admin:true};
const guest={id:'g',name:'Guest',email:'g@example.com',admin:false};
const messages:{to:string;subject:string;text:string;html?:string}[]=[];
let store:Store,app:Awaited<ReturnType<typeof createApp>>,dataDir:string;
const auth=(user:typeof admin)=>({authorization:'Bearer '+store.createAccessToken(user,'test').token});
beforeEach(async()=>{
 dataDir=await mkdtemp(join(tmpdir(),'sf-language-'));
 messages.length=0;
 const db=new DatabaseSync(':memory:');
 db.exec("CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,admin INTEGER NOT NULL DEFAULT 0)");
 db.prepare('INSERT INTO users VALUES(?,?,?,1)').run(admin.id,admin.email,admin.name);
 store=new Store(db);
 store.addUser(guest);
 app=await createApp({store,adminEmail:admin.email,secret:'synthetic testing only',dataDir,startWorker:false,
  placesUrl:'https://places.example/api',sendMail:async(to,subject,text,html)=>{messages.push({to,subject,text,html});}});
});
afterEach(async()=>{
 vi.unstubAllGlobals();
 await app.close();
 store.db.close();
 await rm(dataDir,{recursive:true,force:true});
});

it('upgrades a legacy account without changing grants or exposing language to another user, and restores from SQLite',async()=>{
 const url='/api/v1/me',headers=auth(admin);
 const put=(payload:object)=>app.inject({method:'PUT',url,headers,payload});
 expect((await app.inject({method:'GET',url,headers})).json()).toEqual(admin);
 expect((await put({language:'de'})).json()).toEqual({...admin,language:'de'});
 expect((await put({name:'Renamed'})).json()).toEqual({...admin,language:'de',name:'Renamed'});
 expect((await put({name:'Invalid',language:'xx'})).statusCode).toBe(400);
 expect((await put({})).json()).toMatchObject({code:'INVALID_INPUT'});
 expect((await app.inject({method:'GET',url,headers:auth(guest)})).json()).toEqual(guest);
 expect((await app.inject({method:'PUT',url,headers:{...headers,'x-splitfairy-account':guest.id},payload:{language:'en'}})).statusCode).toBe(401);
 const path=join(dataDir,'restore.sqlite');
 await backup(store.db,path);
 const restored=new Store(new DatabaseSync(path));
 try{
  expect(restored.languageOf(admin.id)).toBe('de');
  expect(restored.userById(admin.id)?.name).toBe('Renamed');
  expect(restored.listTrips(guest)).toEqual([]);
 }finally{restored.db.close();}
 expect((await put({language:null})).json()).toEqual({...admin,name:'Renamed'});
});

it('uses requested sign-in language without changing saved preferences and returns the saved choice after sign-in',async()=>{
 const email=admin.email;
 await app.inject({method:'PUT',url:'/api/v1/me',headers:auth(admin),payload:{language:'en'}});
 const request=(email:string,language:string)=>app.inject({method:'POST',url:'/api/v1/auth/request',payload:{email,language}});
 expect((await request(email,'de')).json()).toEqual((await request('unknown@example.com','de')).json());
 expect((await request(email,'invalid')).statusCode).toBe(400);
 expect(messages).toHaveLength(1);
 const [{subject,text,html}]=messages;
 expect(subject).toContain('Anmeldecode');
 expect(html).toContain('lang="de"');
 expect(text).toContain('30 Minuten');
 const code=text.match(/\b\d{6}\b/)?.[0];
 expect(code).toBeTruthy();
 const result=await app.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email,code}});
 expect(result.json()).toMatchObject({...admin,language:'en'});
});

it('prioritizes the invitee language, respects an invitation choice for unknown addresses and escapes HTML',async()=>{
 const trip=store.createTrip(admin,'Test & <Team>','2026-03-01','2026-03-01');
 await app.inject({method:'PUT',url:'/api/v1/me',headers:auth(guest),payload:{language:'de'}});
 const headers=auth(admin);
 const invite=(email:string,language?:string)=>app.inject({method:'POST',url:'/api/v1/trips/'+trip.id+'/invites',headers,payload:{email,language}});
 expect((await invite(guest.email,'en')).statusCode).toBe(200);
 expect((await invite('new@example.com','de')).statusCode).toBe(200);
 expect((await invite('legacy@example.com')).statusCode).toBe(200);
 expect((await invite('invalid@example.com','!')).statusCode).toBe(400);
 expect(messages).toHaveLength(3);
 for(const {text,html} of messages.slice(0,2)){
  expect(text).toContain('sieben Tagen');
  expect(html).toContain('lang="de"');
  expect(html).toContain('Test &amp; &lt;Team&gt;');
  expect(html).not.toContain('<script>');
 }
 expect(messages[2].html).toContain('lang="en"');
 expect(store.hasMembership(guest.email,trip.id)).toBe(false);
});

it('forwards only a supported place search language',async()=>{
 const fetch=vi.fn(async(_url:URL,_options:RequestInit)=>Response.json([]));
 vi.stubGlobal('fetch',fetch);
 const headers=auth(guest);
 const search=(language:string)=>app.inject({method:'GET',url:'/api/v1/places?q=Berlin'+language,headers});
 expect((await search('&language=de')).statusCode).toBe(200);
 expect((await search('&language=de%2Cfr')).statusCode).toBe(400);
 expect((await search('')).statusCode).toBe(200);
 expect(fetch.mock.calls.map(([,options])=>new Headers(options.headers).get('Accept-Language'))).toEqual(['de','en']);
});

import {inviteEmail,signInEmail,settleReminderEmail} from '../apps/server/src/mail.js';
import {regions} from '../packages/domain/src/languages.js';

it.each([
 ['es','Ya tengo un código','Pagar a'],
 ['fr','J’ai déjà un code','Payer'],
 ['it','Ho già un codice','Paga'],
 ['pt-PT','Já tenho um código','Pagar a'],
] as const)('supports %s in profiles, invitation, code and reminder mail',async(language,existing,pay)=>{
 const headers=auth(admin);
 const update=await app.inject({method:'PUT',url:'/api/v1/me',headers,payload:{language}});
 expect(update.statusCode).toBe(200);
 expect((await app.inject({method:'GET',url:'/api/v1/me',headers})).json().language).toBe(language);
 const code=signInEmail('123456',language);
 expect(code.text).toContain(existing);
 const tripName='<b>XYZ</b>',url='https://example.test';
 const invite=inviteEmail({inviter:'A',tripName,url,language});
 expect(invite.text).toContain(tripName);
 for(const currency of ['EUR','USD'] as const){
  const mail=settleReminderEmail({language,tripName,url,currency,family:'A',owes:[{to:'B',amount:12345}],overdueDays:2});
  expect(mail.text).toContain(new Intl.NumberFormat(regions[language],{style:'currency',currency}).format(123.45));
  expect(mail.html).toContain(pay+' B');
  for(const sample of [code,invite,mail]){
   expect(sample.html).toContain('lang="'+language+'"');
   expect(sample.html).not.toContain(tripName);
  }
 }
});
