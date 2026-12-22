import {DatabaseSync} from 'node:sqlite';
import {readdirSync,readFileSync} from 'node:fs';
import {afterEach,expect,it} from 'vitest';
import {createApp} from '../apps/server/src/app.js';
import {Store} from '../apps/server/src/store.js';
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

it('leaves no refusal without a code in what the app talks to',()=>{
 const found:string[]=[];
 for(const dir of ['apps/server/src','packages/domain/src'])for(const file of readdirSync(dir))readFileSync(`${dir}/${file}`,'utf8').split('\n').forEach((line,i)=>{
  if(/message:\s*['"`]|\.(status|code)\([45]\d\d\)[^;]*;?\s*return \{error:|new (Input|Access|Conflict|Coded)Error\(['"`][^'"`]*[a-z ]/.test(line))found.push(`${file}:${i+1}`);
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
