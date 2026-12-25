import {execFileSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,readFile,realpath,rm,symlink} from 'node:fs/promises';
import {request as httpRequest} from 'node:http';
import type {AddressInfo} from 'node:net';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import sharp from 'sharp';
import {afterAll,beforeAll,describe,expect,it,vi} from 'vitest';
import {createApp} from '../apps/server/src/app.js';
import {announceFeedback,pruneFeedback} from '../apps/server/src/feedback.js';
import {feedbackEmail} from '../apps/server/src/mail.js';
import {Store} from '../apps/server/src/store.js';
import {readTechnical,REPORT_LIMITS,REPORT_NUMBER,TECHNICAL_FIELDS} from '../packages/domain/src/reports.js';
import {createBackup,databaseName} from '../scripts/backup.js';
import {restoreBackup} from '../scripts/restore.js';
import {addSession,cookie,dataDir,mails,oneTrip,other,owner,start,store,trip,type App} from './support/one-trip.js';
import {ensureFlock,missing} from './support/tools.js';

const noFlock=missing(ensureFlock(),'flock (util-linux)');
const HOUR=3_600_000,DAY=24*HOUR;
const viewer={id:'viewer',admin:false,name:'Viola',email:'viewer@example.invalid'};
const technical={screen:'expenses',screens:['trips','today','expenses'],requests:[{method:'GET',route:'/api/v1/trips/:tripId',status:200,ms:12,id:null}],errors:[{class:'TypeError',at:['index-Ab.js:1:2']}],build:'Ab-1',browser:'safari',system:'ios',width:375,height:667,ratio:2,installed:true};
const report=(more:object={})=>({submission:randomUUID(),kind:'problem',text:'The total is missing.',technical,...more});
const as=(user:{id:string},more:Record<string,string>={})=>({cookie:cookie(user),...more});
const send=(app:App,user:{id:string},body:object,more:Record<string,string>={})=>app.inject({method:'POST',url:'/api/v1/feedback',headers:as(user,more),payload:body});
const list=async(app:App,user:{id:string}=owner)=>(await app.inject({url:'/api/v1/admin/feedback',headers:as(user)})).json();
const admin=(app:App,method:'GET'|'PATCH'|'DELETE',path:string,user:{id:string}=owner,payload?:object)=>app.inject({method,url:`/api/v1/admin/feedback/${path}`,headers:as(user),payload});
const rows=(db=store.db)=>['feedback','feedback_pictures'].map(table=>(db.prepare(`SELECT count(*) n FROM ${table}`).get() as {n:number}).n);
const flat=(width=640,height=400)=>sharp({create:{width,height,channels:3,background:'#1f6f5f'}});
/** Every pixel different, so that no encoding makes it small. */
const noise=(width:number,height:number)=>{const data=Buffer.alloc(width*height*3);let n=1;for(let i=0;i<data.length;i++){n=n*48271%2147483647;data[i]=n;}return sharp(data,{raw:{width,height,channels:3}});};
const jpeg=async()=>(await flat().jpeg().toBuffer()).toString('base64');
const see=()=>{store.addUser(viewer);addSession(viewer);store.db.prepare('INSERT INTO memberships(trip_id,email,role) VALUES(?,?,?)').run(trip,viewer.email,'viewer');};
oneTrip();

describe('sending',()=>{
 it('takes a report of a viewer to the administrator',async()=>{
  const app=await start();see();
  const body=report({picture:await jpeg()}),sent=await send(app,viewer,body);
  expect(sent.statusCode).toBe(201);expect(sent.json()).toEqual({number:expect.stringMatching(REPORT_NUMBER),picture:'kept'});
  const {reports,open,total}=await list(app);expect([open,total]).toEqual([1,1]);
  expect(reports).toEqual([{number:sent.json().number,kind:'problem',text:body.text,technical,picture:true,createdAt:expect.any(String),doneAt:null,sender:{name:'Viola',email:viewer.email}}]);
  expect(Math.abs(Date.parse(reports[0].createdAt)-Date.now())).toBeLessThan(60_000);
  const picture=await admin(app,'GET',`${sent.json().number}/picture`);
  expect(picture.headers).toMatchObject({'content-type':'image/jpeg','cache-control':'no-store','x-content-type-options':'nosniff'});
  expect(await sharp(picture.rawPayload).metadata()).toMatchObject({format:'jpeg',width:640,height:400});
 });
 it('stores one report when it is sent again, with the text and the picture of the last time',async()=>{
  const app=await start(),body=report({picture:await jpeg()}),first=(await send(app,other,body)).json();
  expect((await send(app,other,body)).json()).toEqual(first);expect(rows()).toEqual([1,1]);
  expect((await send(app,other,{...body,submission:body.submission.toUpperCase(),kind:'idea',text:'Better words',picture:null})).json()).toEqual({number:first.number,picture:'none'});
  expect(rows()).toEqual([1,0]);expect((await list(app)).reports).toMatchObject([{number:first.number,kind:'idea',text:'Better words',picture:false}]);
  // The same ID from somebody else is another report.
  expect((await send(app,owner,body)).json().number).not.toBe(first.number);
  const twice=await Promise.all([1,2,3].map(async()=>send(app,other,report({submission:'00000000-0000-4000-8000-000000000001',picture:await jpeg()}))));
  expect(new Set(twice.map(r=>r.json().number)).size).toBe(1);expect(rows()[0]).toBe(3);
 });
 it('is new again when it was done and is sent with other words, and stays done when nothing changed',async()=>{
  const app=await start(),body=report(),tell=()=>announceFeedback(store,async()=>{},'https://x.invalid',owner.email),{number}=(await send(app,other,body)).json();
  expect(await tell()).toBe(1);await admin(app,'PATCH',number,owner,{done:true});
  await send(app,other,body);expect((await list(app)).open).toBe(0);expect(await tell()).toBe(0);
  await send(app,other,{...body,text:'Now with more words'});expect((await list(app)).reports).toMatchObject([{number,doneAt:null}]);expect(await tell()).toBe(1);
  await admin(app,'PATCH',number,owner,{done:true});await send(app,other,{...body,text:'Now with more words',kind:'idea'});expect((await list(app)).open).toBe(1);expect(await tell()).toBe(1);
 });
 it('stores nothing when the session ends while the picture is being made',async()=>{
  const app=await start({freeSpace:async()=>{store.db.prepare('DELETE FROM sessions WHERE user_id=?').run(other.id);return 1e12;}});
  expect((await send(app,other,report({picture:await jpeg()}))).statusCode).toBe(401);expect(rows()).toEqual([0,0]);
 });
 it('takes ten an hour from each account; one sent again does not count',async()=>{
  const app=await start(),bodies=Array.from({length:REPORT_LIMITS.perHour},()=>report());
  for(const body of bodies)expect((await send(app,other,body)).statusCode).toBe(201);
  expect((await send(app,other,bodies[0])).statusCode).toBe(201);
  const refused=await send(app,other,report());expect(refused.statusCode).toBe(429);expect(refused.json().code).toBe('FEEDBACK_LIMIT');
  expect((await send(app,owner,report())).statusCode).toBe(201);
  store.db.prepare('UPDATE feedback SET created=created-? WHERE submission=?').run(HOUR,bodies[0].submission);
  expect((await send(app,other,report())).statusCode).toBe(201);expect((await send(app,other,report())).statusCode).toBe(429);expect(rows()[0]).toBe(12);
 });
 it('takes ten also when they arrive together',async()=>{
  const app=await start(),picture=await jpeg(),answers=await Promise.all(Array.from({length:15},()=>send(app,other,report({picture}))));
  expect(answers.filter(r=>r.statusCode===201)).toHaveLength(10);expect(answers.filter(r=>r.statusCode===429)).toHaveLength(5);expect(rows()).toEqual([10,10]);
 });
 it('stops an account that sends and takes back without an end, and nobody else',async()=>{
  const app=await start();let refused=0;
  for(let i=0;i<70;i++){const body=report(),sent=await send(app,other,body);if(sent.statusCode===429)refused++;else await app.inject({method:'DELETE',url:`/api/v1/feedback/${body.submission}`,headers:as(other)});}
  expect(refused).toBe(10);expect((await send(app,owner,report())).statusCode).toBe(201);
 });
 it('takes a report with a broken or an endless technical part, and keeps no word of it',async()=>{
  const app=await start(),mark='Zebrafish 1234.56 alice@example.invalid';
  for(const bad of [undefined,null,mark,{screens:Array(3000).fill(mark),message:mark},{errors:[{class:mark,message:mark,stack:mark,at:[mark]}],requests:[{method:'POST',route:`/api/v1/trips/${mark}`,status:500,ms:1,id:mark}]},
   {requests:[{method:'POST',route:'/api/v1/me/wise-links',status:201,ms:3,id:null}]}])expect((await send(app,other,report({technical:bad}))).statusCode).toBe(201);
  const stored=JSON.stringify(store.db.prepare('SELECT * FROM feedback').all());
  expect(stored).not.toMatch(/Zebrafish|1234\.56|alice|wise/i);
  for(const {technical:read} of (await list(app)).reports)expect(Object.keys(read)).toEqual(TECHNICAL_FIELDS);
 });
 it('refuses a report without words, and unknown fields',async()=>{
  const app=await start();
  for(const [more,code] of [[{text:' '},'FEEDBACK_EMPTY'],[{text:'x'.repeat(2001)},'FEEDBACK_TOO_LONG'],[{trip},'INVALID_INPUT'],[{submission:'1'},'INVALID_INPUT']] as const){
   const answer=await send(app,other,report(more));expect(answer.statusCode).toBe(400);expect(answer.json().code).toBe(code);
  }
  expect(rows()).toEqual([0,0]);
 });
 it('says nothing of a report in the log',async()=>{
  const app=await start({logLevel:'trace'}),lines:string[]=[],stream=Object.getOwnPropertySymbols(app.log).find(s=>s.description==='pino.stream')!;
  (app.log as any)[stream]={write:(line:string)=>{lines.push(line);}};
  await send(app,other,report({text:'Zebrafish',picture:'nonsense'}));vi.spyOn(store.db,'exec').mockImplementation(()=>{throw new Error('Zebrafish');});
  expect((await send(app,other,report({text:'Zebrafish'}))).statusCode).toBe(500);vi.restoreAllMocks();
  expect(lines).toHaveLength(1);expect(JSON.parse(lines[0])).toMatchObject({event:'request_failed',method:'POST',route:'/api/v1/feedback',status:500});expect(lines[0]).not.toContain('Zebrafish');
 });
});

describe('access',()=>{
 it('is refused for nobody, for a token and after a change of account, on every route',async()=>{
  const app=await start(),body=report({picture:await jpeg()}),{number}=(await send(app,owner,body)).json();
  const token=`Bearer ${store.createAccessToken(owner,'t').token}`;
  const calls=[['POST','/feedback'],['DELETE',`/feedback/${body.submission}`],['GET','/admin/feedback'],['GET',`/admin/feedback/${number}/picture`],['PATCH',`/admin/feedback/${number}`],['DELETE',`/admin/feedback/${number}`]] as const;
  for(const [method,path] of calls)for(const headers of [{},{authorization:token},{cookie:'splitfairy_session=wrong'},as(owner,{'x-splitfairy-account':other.id})]){
   const answer=await app.inject({method,url:`/api/v1${path}`,headers,payload:method==='POST'?report():method==='PATCH'?{done:true}:undefined});
   expect(answer.statusCode,`${method} ${path}`).toBe(401);expect(answer.body).not.toContain(body.text);
  }
  // From another page the browser would add the cookie by itself.
  for(const [method,path] of calls.filter(([m])=>m!=='GET'))expect((await app.inject({method,url:`/api/v1${path}`,headers:as(owner,{origin:'https://elsewhere.invalid'}),payload:method==='POST'?report():method==='PATCH'?{done:true}:undefined})).statusCode).toBe(403);
  expect(rows()).toEqual([1,1]);expect((await list(app)).reports[0].doneAt).toBeNull();
  expect((await send(app,other,report(),{'x-splitfairy-account':other.id})).statusCode).toBe(201);
 });
 it('gives a member the same answer for a report that exists and one that does not, also for their own',async()=>{
  const app=await start(),{number}=(await send(app,other,report({picture:await jpeg()}))).json(),none='SF-33333333';
  expect((await app.inject({url:'/api/v1/admin/feedback',headers:as(other)})).statusCode).toBe(403);
  for(const [method,path,payload] of [['GET','/picture'],['PATCH','',{done:true}],['DELETE','']] as ['GET',string,object?][]){
   const [real,unreal]=await Promise.all([number,none].map(n=>admin(app,method,n+path,other,payload)));
   expect(real.statusCode).toBe(403);expect(unreal.statusCode).toBe(403);expect(real.body).toBe(unreal.body);
   const gone=await admin(app,method,none+path,owner,payload);expect(gone.statusCode).toBe(404);expect(gone.json().code).toBe('REPORT_NOT_FOUND');
  }
  expect(rows()).toEqual([1,1]);
 });
 it('lets only the sender take a report back, with its picture, and does not tell others that it exists',async()=>{
  const app=await start(),body=report({picture:await jpeg()});await send(app,other,body);
  const take=(user:{id:string},id:string)=>app.inject({method:'DELETE',url:`/api/v1/feedback/${id}`,headers:as(user)});
  const foreign=await take(owner,body.submission),unknown=await take(owner,randomUUID());
  expect(foreign.statusCode).toBe(404);expect(foreign.body).toBe(unknown.body);expect(rows()).toEqual([1,1]);
  expect((await take(other,body.submission.toUpperCase())).json()).toEqual({ok:true});expect(rows()).toEqual([0,0]);
  expect((await take(other,body.submission)).body).toBe(unknown.body);
 });
 it('refuses a large body before it is read, also with a token',async()=>{
  const app=await start();await app.listen({port:0,host:'127.0.0.1'});const {port}=app.server.address() as AddressInfo;
  const refused=(headers:Record<string,string>,length:number)=>new Promise<number>((done,failed)=>{
   const request=httpRequest({port,host:'127.0.0.1',method:'POST',path:'/api/v1/feedback',headers:{'content-type':'application/json','content-length':String(length),...headers}},response=>{done(response.statusCode!);request.destroy();});
   request.on('error',failed);request.write('{');   // the rest never comes
  });
  expect(await refused({},400_000)).toBe(401);expect(await refused({authorization:`Bearer ${store.createAccessToken(owner,'t').token}`},400_000)).toBe(401);
  expect(await refused(as(other),REPORT_LIMITS.body+1)).toBe(413);
 });
});

describe('the picture',()=>{
 it('is drawn again: turned upright, small, and without what the file carried',async()=>{
  const app=await start(),source=await flat(2000,1000).withMetadata({orientation:6}).withExif({IFD0:{Copyright:'Zebrafish'}}).jpeg().toBuffer();
  expect(source.toString('latin1')).toContain('Zebrafish');
  const {number,picture}=(await send(app,other,report({picture:source.toString('base64')}))).json();expect(picture).toBe('kept');
  const {rawPayload}=await admin(app,'GET',`${number}/picture`),seen=await sharp(rawPayload).metadata();
  expect(seen).toMatchObject({format:'jpeg',width:640,height:1280});expect(seen.exif).toBeUndefined();expect(rawPayload.toString('latin1')).not.toContain('Zebrafish');
 });
 it('is refused without the report when it is no JPEG, cut off or too large',async()=>{
  const app=await start(),good=await flat().jpeg().toBuffer(),noisy=await noise(700,600).jpeg({quality:95}).toBuffer();
  expect(noisy.length).toBeGreaterThan(REPORT_LIMITS.pictureBytes);
  const bad:[string,string][]=[['png',(await flat().png().toBuffer()).toString('base64')],['webp',(await flat().webp().toBuffer()).toString('base64')],['svg',Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9">'+' '.repeat(100)+'</svg>').toString('base64')],
   ['words','not a picture'],['cut off',good.subarray(0,good.length/2).toString('base64')],['only a start',Buffer.concat([Buffer.from([0xff,0xd8,0xff]),Buffer.alloc(500)]).toString('base64')],['too many bytes',noisy.subarray(0,REPORT_LIMITS.pictureBytes+1).toString('base64')],
   ['more pixels than the app sends',(await flat(3000,2300).jpeg({quality:20}).toBuffer()).toString('base64')],
   ['too many pixels',(await flat(8000,6000).jpeg({quality:20}).toBuffer()).toString('base64')]];
  for(const [name,picture] of bad){
   const answer=await send(app,other,report({picture}));expect(answer.statusCode,name).toBe(201);expect(answer.json().picture,name).toBe('refused');
   expect((await admin(app,'GET',`${answer.json().number}/picture`)).statusCode).toBe(404);
  }
  expect(rows()).toEqual([bad.length,0]);expect((await list(app)).reports.every((r:any)=>!r.picture)).toBe(true);
 });
 it('stays within its bytes when the second encoding would be larger',async()=>{
  const app=await start(),source=await noise(1100,700).jpeg({quality:40}).toBuffer();
  expect(source.length).toBeLessThanOrEqual(REPORT_LIMITS.pictureBytes);expect((await sharp(source).jpeg({quality:82,mozjpeg:true}).toBuffer()).length).toBeGreaterThan(REPORT_LIMITS.pictureBytes);
  const {number,picture}=(await send(app,other,report({picture:source.toString('base64')}))).json();expect(picture).toBe('kept');
  expect((await admin(app,'GET',`${number}/picture`)).rawPayload.length).toBeLessThanOrEqual(REPORT_LIMITS.pictureBytes);
 });
 /** Reports of long ago with pictures of this size. */
 const fill=(user:{id:string},count:number,bytes:number)=>{for(let i=0;i<count;i++){
  store.db.prepare("INSERT INTO feedback(number,user_id,submission,kind,text,technical,created) VALUES(?,?,?,'idea','x','{}',?)").run(`${user.id}${i}`,user.id,String(i),Date.now()-DAY);
  store.db.prepare('INSERT INTO feedback_pictures(number,data) VALUES(?,?)').run(`${user.id}${i}`,Buffer.alloc(bytes));}};
 it('is left out when the account has twenty, and there is room again when one goes',async()=>{
  const app=await start(),picture=await jpeg();fill(other,REPORT_LIMITS.picturesEach-1,1000);
  const body=report({picture});expect((await send(app,other,body)).json().picture).toBe('kept');
  expect((await send(app,other,body)).json().picture).toBe('kept');   // takes the place it has
  expect((await send(app,other,report({picture}))).json().picture).toBe('full');expect((await send(app,owner,report({picture}))).json().picture).toBe('kept');
  await admin(app,'DELETE','other0');expect((await send(app,other,report({picture}))).json().picture).toBe('kept');
 });
 it('is left out when all pictures take 20 MB, or the disk is full, and the report is taken',async()=>{
  const picture=await jpeg(),bytes=REPORT_LIMITS.picturesBytes/10;
  const low=await start({freeSpace:async()=>0});expect((await send(low,other,report({picture}))).json().picture).toBe('full');expect((await send(low,other,report())).json().picture).toBe('none');
  const app=await start();fill(owner,10,bytes);
  expect((await send(app,other,report({picture}))).json().picture).toBe('full');expect(rows()).toEqual([13,10]);
  store.db.exec("DELETE FROM feedback WHERE number='owner0'");expect((await send(app,other,report({picture}))).json().picture).toBe('kept');
 });
});

describe('the overview',()=>{
 it('shows open reports first, then the newest, and counts all of them',async()=>{
  const app=await start(),numbers:string[]=[];
  for(const text of ['a','b','c']){numbers.push((await send(app,other,report({text}))).json().number);store.db.exec('UPDATE feedback SET created=created-1000');}
  const done=await admin(app,'PATCH',numbers[2],owner,{done:true});expect(done.json()).toMatchObject({number:numbers[2],text:'c',doneAt:expect.any(String)});
  expect((await admin(app,'PATCH',numbers[2],owner,{done:true})).json().doneAt).toBe(done.json().doneAt);
  const seen=await list(app);expect(seen.reports.map((r:any)=>r.text)).toEqual(['b','a','c']);expect([seen.open,seen.total]).toEqual([2,3]);
  expect((await admin(app,'PATCH',numbers[2],owner,{done:false})).json().doneAt).toBeNull();expect((await list(app)).reports.map((r:any)=>r.text)).toEqual(['c','b','a']);
  expect((await admin(app,'PATCH',numbers[2],owner,{text:'x'})).statusCode).toBe(400);
  expect((await admin(app,'DELETE',numbers[2])).json()).toEqual({ok:true});expect((await list(app)).total).toBe(2);
 });
 it('lists two hundred, and a report whose account is gone or whose technical part is of another version',async()=>{
  const app=await start(),add=store.db.prepare("INSERT INTO feedback(number,user_id,submission,kind,text,technical,created) VALUES(?,?,?,'idea','x','{\"later\":1}',?)");
  for(let i=0;i<=REPORT_LIMITS.listed;i++)add.run(`N${i}`,'gone',String(i),i);
  const {reports,open,total}=await list(app);expect(reports).toHaveLength(REPORT_LIMITS.listed);expect([open,total]).toEqual([201,201]);
  expect(reports[0]).toMatchObject({number:'N200',sender:null,technical:readTechnical({})});
 });
});

describe('the hourly job',()=>{
 it('sends one mail with the number and a link, in the language of the administrator',async()=>{
  const app=await start(),origin='https://split.example.invalid',tell=()=>announceFeedback(store,async(to,_subject,text)=>{mails.push({to,text});},origin,owner.email);
  expect(await tell()).toBe(0);
  for(let i=0;i<2;i++)await send(app,other,report({text:'Zebrafish'}));
  const seen=(await send(app,other,report())).json().number;await admin(app,'PATCH',seen,owner,{done:true});
  store.setLanguage(owner.id,'de');expect(await tell()).toBe(2);expect(await tell()).toBe(0);
  expect(mails).toEqual([{to:owner.email,text:expect.stringContaining(`2 neue Meldungen.\n\nHier kannst du sie lesen: ${origin}/account/reports\n`)}]);
  await send(app,other,report());expect(await tell()).toBe(1);expect(mails).toHaveLength(2);
 });
 it('tries again after a failure, and does not swallow a report that came in meanwhile',async()=>{
  const app=await start();await send(app,other,report());
  await expect(announceFeedback(store,async()=>{throw new Error('down');},'https://x.invalid',owner.email)).rejects.toThrow('down');
  expect(await announceFeedback(store,async()=>{await send(app,other,report());},'https://x.invalid',owner.email)).toBe(1);
  expect(await announceFeedback(store,async()=>{},'https://x.invalid',owner.email)).toBe(1);
 });
 it('says how many and where, and nothing else, in both languages',()=>{
  const url='https://split.example.invalid/account/reports',en=feedbackEmail({count:1,url}),de=feedbackEmail({count:3,url,language:'de'});
  expect([en.subject,de.subject]).toEqual(['1 new report in Splitfairy','3 neue Meldungen in Splitfairy']);expect(feedbackEmail({count:1,url,language:'de'}).subject).toBe('1 neue Meldung in Splitfairy');
  for(const mail of [en,de]){expect(mail.text).toContain(url);expect(mail.html).toContain(`href="${url}"`);expect(mail.html).not.toMatch(/planning a trip|Reiseplanung/);}
 });
 it('runs in the server: a minute after the start and every hour, with what is too old removed',async()=>{
  vi.useFakeTimers({toFake:['setTimeout','setInterval','clearTimeout','clearInterval','Date']});
  const app=await start({startWorker:true}),{number}=(await send(app,other,report({picture:await jpeg()}))).json();
  await vi.advanceTimersByTimeAsync(61_000);expect(mails.filter(m=>m.text.includes('/account/reports'))).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(HOUR);expect(mails.filter(m=>m.text.includes('/account/reports'))).toHaveLength(1);
  await send(app,other,report());store.db.prepare('UPDATE feedback SET created=? WHERE number=?').run(Date.now()-REPORT_LIMITS.days*DAY,number);
  await vi.advanceTimersByTimeAsync(HOUR);expect(mails.filter(m=>m.text.includes('/account/reports'))).toHaveLength(2);expect(rows()).toEqual([1,0]);
 });
 it('keeps a report for 180 days, done or not, and its picture as long',async()=>{
  const app=await start(),{number}=(await send(app,other,report({picture:await jpeg()}))).json();
  const {created}=store.db.prepare('SELECT created FROM feedback').get() as {created:number};
  pruneFeedback(store,created+180*DAY);expect(rows()).toEqual([1,1]);
  await admin(app,'PATCH',number,owner,{done:true});pruneFeedback(store,created+180*DAY+1);expect(rows()).toEqual([0,0]);
 });
});

/** A folder with a database as the server has it, with two reports of `other`, one of them with a picture, and a server on it. */
async function onDisk(folder:string){
 await mkdir(folder,{recursive:true});const db=new DatabaseSync(join(folder,databaseName)),kept=new Store(db);
 for(const user of [owner,other])kept.addUser(user);
 for(const user of [owner,other])db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update(user.id).digest('hex'),user.id,Date.now()+DAY);
 const app=await serve(kept,folder);
 for(const more of [{text:'With a picture',picture:await jpeg()},{text:'Without'}])expect((await send(app,other,report(more))).statusCode).toBe(201);
 return {db,store:kept,app};
}
const serve=(on:Store,folder:string,create=createApp)=>create({store:on,dataDir:folder,adminEmail:owner.email,secret:'a very long integration test secret',sendMail:async()=>{},startWorker:false});
const withPicture=(seen:any)=>seen.reports.find((r:any)=>r.picture).number as string;

describe('backup and restore',()=>{
 it.skipIf(noFlock)('bring back reports with their pictures, and nothing of one that was taken back',async()=>{
  const work=await realpath(await mkdtemp(join(tmpdir(),'sf-feedback-'))),data=join(work,'data'),{db,app}=await onDisk(data);
  try{
   const gone=report({text:'Zebrafish'});await send(app,other,gone);await app.inject({method:'DELETE',url:`/api/v1/feedback/${gone.submission}`,headers:as(other)});
   const before=await list(app),number=withPicture(before),bytes=(await admin(app,'GET',`${number}/picture`)).rawPayload;
   const snapshot=await createBackup(data,join(work,'backups'));expect((await readFile(join(snapshot,databaseName))).includes('Zebrafish')).toBe(false);
   await admin(app,'DELETE',number);
   await restoreBackup(snapshot,join(work,'restored'),data);
   const back=new DatabaseSync(join(work,'restored',databaseName)),again=await serve(new Store(back),join(work,'restored'));
   try{expect(await list(again)).toEqual(before);expect((await admin(again,'GET',`${number}/picture`)).rawPayload).toEqual(bytes);}finally{await again.close();back.close();}
  }finally{await app.close();db.close();await rm(work,{recursive:true,force:true});}
 });
});

/** The release a rollback goes back to, run from its tag. Until that tag is here, the reviewed commit it is made from stands in for it. */
const RELEASE='v1.1.0',CANDIDATE='b4bc7d1';
const commitOf=(ref:string)=>{try{return execFileSync('git',['rev-parse','--verify','--quiet',`${ref}^{commit}`],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();}catch{return null;}};
const commit=commitOf(`refs/tags/${RELEASE}`)??commitOf(CANDIDATE);
if(!commit&&process.env.CI)throw new Error(`CI must provide the ${RELEASE} tag`);

describe.skipIf(missing(commit,`the ${RELEASE} tag`))(`${RELEASE} on a database with reports, run from its own code`,{timeout:30_000},()=>{
 let work='',old:any;
 beforeAll(async()=>{
  work=await realpath(await mkdtemp(join(tmpdir(),'sf-feedback-old-')));
  const source=join(work,'old');await mkdir(source);
  execFileSync('tar',['-x','-C',source],{input:execFileSync('git',['archive',commit!,'apps','packages','scripts','package.json','tsconfig.json'],{maxBuffer:1e8})});
  await symlink(await realpath(resolve('node_modules')),join(source,'node_modules'));
  const load=(path:string)=>import(join(source,path));
  old={...await load('apps/server/src/store.ts'),...await load('apps/server/src/app.ts'),...await load('scripts/backup.ts'),...await load('scripts/restore.ts')};
 },60_000);
 afterAll(()=>rm(work,{recursive:true,force:true}));

 it('works as before, leaves the reports alone, and this version finds them again',async()=>{
  const data=join(work,'data'),{db,app}=await onDisk(data),before=await list(app),number=withPicture(before);await app.close();db.close();
  const oldDb=new DatabaseSync(join(data,databaseName)),oldStore=new old.Store(oldDb),previous:App=await serve(oldStore,data,old.createApp);
  expect((await previous.inject({url:'/api/v1/admin/feedback',headers:as(owner)})).statusCode).toBe(404);
  const made=await previous.inject({method:'POST',url:'/api/v1/trips',headers:as(owner),payload:{name:'Coast',start:'2026-10-01',end:'2026-10-03'}});expect(made.statusCode).toBe(201);
  expect((await previous.inject({url:`/api/v1/trips/${made.json().id}`,headers:as(owner)})).json().trip.name).toBe('Coast');
  expect((await previous.inject({method:'PUT',url:'/api/v1/me',headers:as(other),payload:{name:'Renamed'}})).statusCode).toBe(200);
  expect((await previous.inject({method:'DELETE',url:`/api/v1/trips/${made.json().id}`,headers:as(owner)})).statusCode).toBe(200);
  oldStore.prune();await previous.close();oldDb.close();
  const back=new DatabaseSync(join(data,databaseName)),again=await serve(new Store(back),data);
  try{
   expect(await list(again)).toEqual({...before,reports:before.reports.map((r:any)=>({...r,sender:{...r.sender,name:'Renamed'}}))});
   expect((await admin(again,'GET',`${number}/picture`)).statusCode).toBe(200);expect((await send(again,other,report())).statusCode).toBe(201);
  }finally{await again.close();back.close();}
 });
 it.skipIf(noFlock)('makes and restores backups with them',async()=>{
  const data=join(work,'more'),{db,app}=await onDisk(data);
  try{
   const ours=await createBackup(data,join(work,'backups')),theirs=await old.createBackup(data,join(work,'old-backups'));
   await old.restoreBackup(ours,join(work,'from-ours'),data);await restoreBackup(theirs,join(work,'from-theirs'),data);
   for(const folder of ['from-ours','from-theirs']){const copy=new DatabaseSync(join(work,folder,databaseName));try{expect(rows(copy)).toEqual([2,1]);}finally{copy.close();}}
  }finally{await app.close();db.close();}
 });
});
