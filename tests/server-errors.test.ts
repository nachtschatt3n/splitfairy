import {request,type ClientRequest} from 'node:http';
import type {AddressInfo} from 'node:net';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync,readFileSync} from 'node:fs';
import sharp from 'sharp';
import {afterEach,describe,expect,it} from 'vitest';
import {createApp} from '../apps/server/src/app.js';
import {normalizePage,normalizePhoto} from '../apps/server/src/receipt-files.js';
import {Store,TRIP_LIMIT} from '../apps/server/src/store.js';
import {settleReminderEmail,signInEmail} from '../apps/server/src/mail.js';
import {ApiError} from '../apps/web/src/api.js';
import {setLanguage} from '../apps/web/src/language.js';
import {errorText} from '../apps/web/src/i18n/errors.js';
import {ERRORS,inputCode} from '../packages/domain/src/errors.js';
import {gearSchema,RATE_PLACES} from '../packages/domain/src/model.js';

afterEach(()=>setLanguage('en'));

it('names the exact check that refused a form, in English as before and in German',async()=>{
 const store=new Store(new DatabaseSync(':memory:'));let code='';
 const app=await createApp({store,adminEmail:'admin@example.com',secret:'a very long integration test secret',sendMail:async(_to,subject)=>{code=subject.slice(0,6);},dataDir:'/tmp/splitfairy-api-tests',startWorker:false});
 await app.inject({method:'POST',url:'/api/v1/auth/request',payload:{email:'admin@example.com'}});
 const session=await app.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email:'admin@example.com',code}}),cookie=`splitfairy_session=${session.cookies[0].value}`;
 const trip=store.createTrip(store.userByEmail('admin@example.com')!,'T','2026-10-01','2026-10-03');
 const post=async(path:string,payload:object)=>{const res=await app.inject({method:'POST',url:`/api/v1/trips/${trip.id}/${path}`,headers:{cookie},payload});expect(res.statusCode).toBe(400);return res.json();};
 const save=(entity:string,value:object)=>post('commands',{entity,action:'save',mutationId:crypto.randomUUID(),expectedVersion:0,value:{id:'x',version:0,...value}});
 const stay={name:'S',from:'2026-10-01',to:'2026-10-03'},leg={transportId:'c',from:'A',to:'B',departDate:'2026-10-02',arriveDate:'2026-10-02'};
 const expense=(more:object)=>save('expense',{title:'E',date:'2026-10-01',category:'food',total:100,payers:[{familyId:'a',amount:100}],lines:[{id:'l',label:'E',amount:100,splits:[]}],status:'posted',...more});
 const cases:[any,keyof typeof ERRORS,RegExp][]=[
  [await save('stay',{...stay,to:'2026-09-30'}),'STAY_DATES',/Check-out/],
  [await save('stay',{...stay,schedule:[{id:'s'}]}),'ARRIVAL_WHO',/Familie oder eine Person/],
  [await save('stay',{...stay,schedule:[{id:'s',familyId:'a',arriveDate:'2026-10-02',departDate:'2026-10-01'}]}),'ARRIVAL_ORDER',/Abreise/],
  [await save('leg',{...leg,flightNo:'nope!'}),'FLIGHT_NUMBER',/Flugnummer/],
  [await save('leg',{...leg,arriveDate:'2026-10-01'}),'LEG_ORDER',/Ankunft/],
  [await expense({entryCurrency:'USD'}),'FOREIGN_INCOMPLETE',/Währung, Betrag und Wechselkurs/],
  [await expense({entryCurrency:'USD',entryTotal:-100,entryRate:1}),'FOREIGN_SIGN',/Erstattung/],
  [await expense({entryCurrency:'USD',entryTotal:200,entryRate:1}),'FOREIGN_MISMATCH',/umgerechnete/],
  [await expense({entryCurrency:'USD',entryTotal:100,entryRate:1.0000001}),'RATE_DECIMALS',/höchstens 6 Stellen/],
  [await post('photos',{image:'x'}),'PHOTO_TARGET',/Unterkunft oder einen Programmpunkt/],
 ];
 for(const [body,wanted,german] of cases){
  expect(body.code).toBe(wanted);
  // English keeps sending the whole list of issues.
  expect(JSON.parse(body.error).map((i:{message:string})=>i.message),wanted).toContain(ERRORS[wanted]);
  const error=new ApiError(body.error,400,false,body.code,body.params);
  setLanguage('en');expect(errorText(error)).toBe(body.error);setLanguage('de');expect(errorText(error)).toMatch(german);
 }
 expect((await save('gear',{text:''})).code).toBe('INVALID_INPUT');expect(inputCode([])).toBe('INVALID_INPUT');
 // The store refuses this one earlier, with a text of its own.
 expect(inputCode(gearSchema.safeParse({id:'x',text:'G',visibility:'family'}).error!.issues)).toBe('PRIVATE_ITEM_NO_FAMILY');
 expect(ERRORS.RATE_DECIMALS).toBe(`Use at most ${RATE_PLACES} decimal places`);
 await app.close();
});

describe('the limits of the server',()=>{
 const owner={id:'u',email:'a@example.com',name:'A',admin:true};
 /** What a person reads of a refusal in each language. */
 const both=(error:unknown)=>(['en','de'] as const).map(language=>{setLanguage(language);return errorText(error);});
 it('refuses a request before its handler runs with a code, in words of both languages',async()=>{
  const store=new Store(new DatabaseSync(':memory:'));store.addUser(owner);const trip=store.createTrip(owner,'T','2026-10-01','2026-10-03');
  const authorization='Bearer '+store.createAccessToken(owner,'test').token,json={authorization,'content-type':'application/json'},commands=`/api/v1/trips/${trip.id}/commands`,live:ClientRequest[]=[];
  const app=await createApp({store,adminEmail:owner.email,secret:'a very long integration test secret',sendMail:async()=>{},dataDir:'/nonexistent',startWorker:false});
  try{
   const post=async(url:string,payload:string,headers:Record<string,string>=json)=>{const reply=await app.inject({method:'POST',url,headers,payload});return {status:reply.statusCode,...reply.json()};};
   // The structure of a body, its size, broken JSON and another format.
   expect(await post(commands,'['.repeat(40))).toEqual({status:413,error:ERRORS.TOO_MANY_PARTS,code:'TOO_MANY_PARTS'});
   expect(await post(`/api/v1/trips/${trip.id}/photos`,JSON.stringify({image:Array(100).fill('')}))).toMatchObject({status:413,code:'TOO_MANY_PARTS'});
   expect(await post('/api/v1/auth/request',JSON.stringify({email:'x'.repeat(20_000)}))).toEqual({status:413,error:ERRORS.TOO_LARGE,code:'TOO_LARGE'});
   expect(await post('/mcp','['.repeat(40),{...json,accept:'application/json, text/event-stream'})).toMatchObject({status:413,code:'TOO_MANY_PARTS'});
   expect(await post('/mcp','{}',{'content-type':'application/json'})).toMatchObject({status:401,code:'SIGN_IN_REQUIRED'});
   expect(await post('/mcp','{}',{...json,authorization:'Bearer sfp_wrong'})).toEqual({status:401,error:'Invalid or revoked access token',code:'ACCESS_TOKEN_INVALID'});
   for(const body of ['{"a":','{"__proto__":{}}',''])expect(await post(commands,body),body).toMatchObject({status:400,code:'INVALID_INPUT'});
   expect(await post(commands,'<a/>',{...json,'content-type':'text/xml'})).toMatchObject({status:415,code:'INVALID_INPUT'});
   // Too many attempts, and too much at once: the first is a rate, the second passes as soon as something is finished.
   let last;for(let i=0;i<20&&last?.status!==429;i++)last=await post('/api/v1/auth/verify','{}');
   expect(last).toMatchObject({status:429,code:'RATE_LIMITED'});
   await app.listen({port:0,host:'127.0.0.1'});const {port}=app.server.address() as AddressInfo;
   const watch=()=>new Promise<{status:number;text:string}>((resolve,reject)=>{const call=request({port,host:'127.0.0.1',path:`/api/v1/trips/${trip.id}/events`,headers:{authorization},agent:false});live.push(call);
    call.on('error',reject).on('response',response=>{let text='';if(response.statusCode===200)return resolve({status:200,text});response.on('data',part=>{text+=part;}).on('end',()=>resolve({status:response.statusCode!,text}));}).end();});
   for(let i=0;i<20;i++)expect((await watch()).status).toBe(200);
   const busy=await watch();expect(busy.status).toBe(429);expect(JSON.parse(busy.text)).toEqual({error:'Too much at once. Try again in a moment.',code:'TOO_MUCH_AT_ONCE'});
   expect(both(new ApiError(JSON.parse(busy.text).error,429,false,'TOO_MUCH_AT_ONCE'))).toEqual(['Too much at once. Try again in a moment.','Das war zu viel auf einmal. Versuch es gleich noch einmal.']);
  }finally{for(const call of live)call.on('error',()=>{}).destroy();app.server.closeAllConnections();await app.close();store.db.close();}
 });
 it('names a photo with too much in it and a trip that is full',async()=>{
  const film=Buffer.concat([await sharp({create:{width:300,height:400,channels:3,background:'#fff'}}).avif().toBuffer(),Buffer.from('\0\0\0\x08moov','latin1')]).toString('base64');
  for(const normalize of [normalizePage,normalizePhoto]){
   const refused=await normalize(film).catch(e=>e);expect(refused).toMatchObject({statusCode:400,code:'PHOTO_EXTRAS'});
   expect(both(refused)).toEqual(['This photo carries too much besides the picture. Save it as a JPEG','In diesem Foto steckt zu viel außer dem Bild. Speichere es als JPEG.']);
  }
  const store=new Store(new DatabaseSync(':memory:'));store.addUser(owner);const trip=store.createTrip(owner,'T','2026-10-01','2026-10-03');
  trip.name='n'.repeat(TRIP_LIMIT);store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),trip.id);
  let full:any;try{store.mutate(owner,trip.id,{mutationId:'m',entity:'shopping',action:'save',expectedVersion:0,value:{id:'s',text:'Milk',eventId:null,done:false}});}catch(error){full=error;}
  expect(full).toMatchObject({statusCode:400,code:'TRIP_FULL'});
  expect(both(full)).toEqual(['This trip has reached its size limit. Remove or shorten something first, or continue in a new trip.','Diese Reise hat ihre maximale Größe erreicht. Entferne oder kürze zuerst etwas, oder mach in einer neuen Reise weiter.']);
  // Kept with a queued change by v0.20.0, which stored no code.
  setLanguage('de');for(const code of ['TRIP_FULL','PHOTO_EXTRAS','TOO_MUCH_AT_ONCE'] as const)expect(errorText({error:ERRORS[code]})).not.toBe(ERRORS[code]);
  store.db.close();
 });
});

it('leaves no refusal without a code in what the app talks to',()=>{
 const found:string[]=[];
 for(const dir of ['apps/server/src','packages/domain/src'])for(const file of readdirSync(dir))readFileSync(`${dir}/${file}`,'utf8').split('\n').forEach((line,i)=>{
  if(/message:\s*['"`]|\.(status|code)\([45]\d\d\)[^;]*;?\s*return \{error:|assign\(new Error\(|new (Input|Access|Conflict|Coded)Error\(['"`][^'"`]*[a-z ]/.test(line))found.push(`${file}:${i+1}`);
 });
 // MCP answers assistants, in English.
 expect(found.filter(f=>!f.startsWith('mcp.ts'))).toEqual([]);
});

it('says in German who still has to pay whom',()=>{
 const plain=(text:string)=>text.replace(/[\u00a0\u202f]/g,' ');
 const mail=(owes:{to?:string;amount:number}[],overdueDays:number)=>settleReminderEmail({name:'Ana',tripName:'Herbst',family:'Familie A',owes,overdueDays,url:'https://example.com/t',language:'de'});
 const one=mail([{to:'Familie B',amount:1250}],1),two=mail([{to:'Familie B',amount:1250},{amount:750}],8);
 expect(plain(one.text)).toBe('Hallo Ana,\n\n„Herbst“ ist seit 1 Tag vorbei. Von Familie A fehlen noch 12,50 €:\n- 12,50 € an Familie B\n\nWenn ihr bezahlt habt, trag die Rückzahlung in Splitfairy ein, dann ist alles ausgeglichen: https://example.com/t\n\nDiese Erinnerung kommt einmal pro Woche, bis die Reise abgerechnet ist.');
 expect(plain(two.text)).toContain('seit 8 Tagen vorbei. Von Familie A fehlen noch 20,00 €:\n- 12,50 € an Familie B\n- 7,50 € an eine andere Familie');
 expect(plain(two.html)).toContain('Seit 8 Tagen überfällig');expect(plain(two.html)).toContain('Von Familie A fehlen für Herbst noch 20,00 €.');
 expect(signInEmail('123456','de').text).toContain('Öffne Splitfairy wieder und wähle „Ich habe schon einen Code“.');
});
