import {afterEach,describe,expect,it,vi} from 'vitest';
import {readdirSync,readFileSync} from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {setLanguage} from '../apps/web/src/language.js';
import {messages} from '../apps/web/src/i18n/messages.js';
import Dexie from 'dexie';
import {errorText,LocalError,notKept,storedError} from '../apps/web/src/i18n/errors.js';
import {api,ApiError} from '../apps/web/src/api.js';
import {t} from '../apps/web/src/i18n/welcome.js';
import {dateTime,fmt,fmtTime,formatCurrency,list,money,month,number,setDisplay,weekday} from '../apps/web/src/format.js';
import {AmountRead,cents,expenseCents,parseCents,unclearAmount} from '../apps/web/src/amount.js';
import {weightLabel,weightOptions} from '../apps/web/src/common.js';
import {buildStatements,statementCsv} from '../apps/web/src/statements.js';
import {readContributions} from '../apps/web/src/expenses.js';
import {isLanguage,pickLanguage,plural} from '../packages/domain/src/language.js';
import {CodedError} from '../packages/domain/src/errors.js';
import {freshTrip} from '../apps/server/src/store.js';
import type {Trip} from '../packages/domain/src/model.js';

afterEach(()=>{setLanguage('en');setDisplay({date:'dmy',time:'24h'});vi.unstubAllGlobals();vi.resetModules();});
/** Intl separates with no-break spaces, which a person does not see. */
const plain=(text:string)=>text.replace(/[\u00a0\u202f]/g,' ');

describe('choosing a language',()=>{
 it('takes the first language of the device that we have, English otherwise',()=>{
  expect(pickLanguage(['de-DE','en'])).toBe('de');expect(pickLanguage(['fr-FR','de-AT','en'])).toBe('de');
  expect(pickLanguage(['en-GB','de'])).toBe('en');expect(pickLanguage(['fr'])).toBe('en');expect(pickLanguage([])).toBe('en');expect(pickLanguage(['den'])).toBe('en');
  expect(isLanguage('de')).toBe(true);expect(isLanguage('fr')).toBe(false);expect(isLanguage(undefined)).toBe(false);
 });
 /** language.ts as a page loads it. */
 const load=async(device:string[],stored:Record<string,string>={},broken=false)=>{
  vi.resetModules();const store=new Map(Object.entries(stored)),html={lang:'en'},on:Record<string,(e:any)=>void>={};
  const fail=()=>{throw new Error('blocked');};
  vi.stubGlobal('document',{documentElement:html});vi.stubGlobal('navigator',{languages:device});
  vi.stubGlobal('window',{addEventListener:(type:string,run:(e:any)=>void)=>{on[type]=run;}});
  vi.stubGlobal('localStorage',broken?{getItem:fail,setItem:fail,removeItem:fail}:{getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>store.set(k,v),removeItem:(k:string)=>store.delete(k)});
  return {...await import('../apps/web/src/language.js'),store,html,on};
 };
 it('starts in the device language, or in the one the last account chose, before anything is drawn',async()=>{
  const a=await load(['de-DE']);expect([a.getLanguage(),a.html.lang]).toEqual(['de','de']);
  const b=await load(['de-DE'],{'splitfairy-language':'en'});expect([b.getLanguage(),b.html.lang]).toEqual(['en','en']);
  const c=await load(['en-GB'],{'splitfairy-language':'xx'});expect(c.getLanguage()).toBe('en');
  expect((await load(['de'],{},true)).getLanguage()).toBe('de');
 });
 it('switches with the account and forgets the last one',async()=>{
  const l=await load(['de-DE']);
  l.followAccount('en');expect([l.getLanguage(),l.html.lang,l.store.get('splitfairy-language')]).toEqual(['en','en','en']);
  l.followAccount(undefined);expect([l.getLanguage(),l.html.lang,l.store.has('splitfairy-language')]).toEqual(['de','de',false]);
  l.followAccount('en');l.store.set('splitfairy-language','de');l.on.storage({key:'splitfairy-language'});expect(l.getLanguage()).toBe('de');
  l.followAccount('en');l.on.languagechange({});expect(l.getLanguage()).toBe('en');
 });
 it('works without storage',async()=>{const l=await load(['en'],{},true);l.followAccount('de');expect(l.getLanguage()).toBe('de');});
});

describe('messages',()=>{
 it('reads the language at the moment of use',()=>{
  const m=messages({hi:'Hello',n:(n:number)=>`${n} ${plural.en(n,'day','days')}`},{hi:'Hallo',n:n=>`${n} ${plural.de(n,'Tag','Tage')}`});
  expect([m.hi,m.n(1),m.n(2),m.n(0)]).toEqual(['Hello','1 day','2 days','0 days']);
  setLanguage('de');expect([m.hi,m.n(1),m.n(2)]).toEqual(['Hallo','1 Tag','2 Tage']);
 });
 it('does not compile with a text missing, too many or with the wrong parameters',()=>{
  // @ts-expect-error a German text is missing
  messages({a:'A',b:'B'},{a:'A'});
  // @ts-expect-error a German text too many
  messages({a:'A'},{a:'A',b:'B'});
  // @ts-expect-error missing deep inside
  messages({a:{b:'B',c:'C'}},{a:{b:'B'}});
  // @ts-expect-error another parameter type
  messages({a:(n:number)=>`${n}`},{a:(s:string)=>s});
  // @ts-expect-error a text where a sentence with parameters belongs
  messages({a:(n:number)=>`${n}`},{a:'A'});
 });
 it('keeps a sentence with a bold word in one piece',()=>{
  const html=()=>renderToStaticMarkup(createElement('p',null,t.link.question('a@example.com')));
  expect(html()).toBe('<p>Continue as <strong>a@example.com</strong>?</p>');
  setLanguage('de');expect(html()).toBe('<p>Weiter als <strong>a@example.com</strong>?</p>');
 });
});

describe('formats',()=>{
 it('writes amounts, numbers, dates, times and lists as each language does',()=>{
  const all=()=>[formatCurrency(123456,'EUR'),formatCurrency(-5,'USD'),money(123456),number(.92),fmt('2026-10-03'),weekday('2026-10-03'),month('2026-10-03'),list(['A','B','C'])].map(plain);
  expect(all()).toEqual(['€1,234.56','-$0.05','1234.56','0.92','Sat 03.10.26','Sat','Oct','A, B, C']);
  expect(dateTime('2026-10-03T12:00:00')).toBe(new Date('2026-10-03T12:00:00').toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'}));
  setLanguage('de');
  expect(all()).toEqual(['1.234,56 €','-0,05 $','1234,56','0,92','Sa 03.10.26','Sa','Okt','A, B und C']);
  expect(dateTime('2026-10-03T20:30:00')).toBe('03.10.2026, 20:30');
 });
 it('keeps the display settings in both languages',()=>{
  setDisplay({date:'written',time:'12h'});expect([fmt('2026-10-03'),fmtTime('20:30')]).toEqual(['Sat 3 Oct','8:30 pm']);
  setLanguage('de');expect([fmt('2026-10-03'),fmtTime('20:30')]).toEqual(['Sa., 3. Okt.','8:30 PM']);
  setDisplay({date:'iso',time:'24h'});expect([fmt('2026-10-03'),fmtTime('20:30'),fmt('')]).toEqual(['Sa 2026-10-03','20:30','']);
 });
 it('names shares without changing what is stored',()=>{
  expect([weightLabel(.5),weightLabel(.3)]).toEqual(['Child','Share 0.3']);expect(weightOptions('0.3').at(-1)).toEqual(['0.3','Custom · 0.3']);expect(weightOptions('1')).toHaveLength(5);
  setLanguage('de');expect([weightLabel(.5),weightLabel(.3)]).toEqual(['Kind','Anteil 0,3']);expect(weightOptions()[1]).toEqual(['0.75','Jugendlich · 0,75']);
 });
});

describe('typed amounts',()=>{
 it('reads English as it always did',()=>{
  for(const [text,value] of [['12.5',1250],['12,5',1250],['12.',1200],['0.05',5],['1234.56',123456],['1000000',100_000_000]] as const)expect(cents(text),text).toBe(value);
  for(const text of ['1.234','1,234','1.234,56','1,234.56','1.234.567','-5','.5','','12.345','1000000.01'])expect(cents(text),text).toBeNaN();
  expect([parseCents('-1 234,5'),parseCents('1.234,56'),expenseCents(',5'),expenseCents('-.5')]).toEqual([-123450,null,50,-50]);
 });
 it('reads German amounts with dots between the thousands',()=>{
  setLanguage('de');
  for(const [text,value] of [['1.234,56',123456],['1.234,5',123450],['1.234,',123400],['12.345,00',1234500],['999.999,99',99_999_999],['1.000.000',100_000_000],['12,5',1250],['12,50',1250],['12.5',1250],['12.50',1250],['1234,56',123456],[' 1.234,56 ',123456]] as const){
   expect(cents(text),text).toBe(value);expect(parseCents(text),text).toBe(value);expect(expenseCents(text),text).toBe(value);
  }
  expect([parseCents('-1.234,56'),parseCents('- 1.234,56')]).toEqual([-123456,-123456]);
 });
 it('refuses what could be wrong by a factor of 1000, or is not grouped in threes',()=>{
  setLanguage('de');
  for(const text of ['1.234','1,234','12.345','999.999','100,000','-1.234','1.23.456','1.2345','0.123','0.123,45','01.234,56','1.234,567','1,234.56','1,234,567','1.234.56','1.234.5678','1.000.000,01','1..234,5','1.234,5,6']){
   expect(cents(text),text).toBeNaN();expect(parseCents(text),text).toBeNull();expect(expenseCents(text),text).toBeNull();
  }
 });
 it('never gives one text two values, in any language or reader',()=>{
  const alphabet=['','0','1','12','234','.',',','56','-',' '],texts=new Set<string>();
  const grow=(text:string,depth:number)=>{texts.add(text);if(depth)for(const part of alphabet)grow(text+part,depth-1);};grow('',5);
  // Independent of the code: a separator is a decimal one before at most two last digits, and a thousands dot otherwise.
  const meaning=(text:string)=>{const s=text.replace(/\s/g,''),m=/^(-?)(.*?)(?:[.,](\d{0,2}))?$/.exec(s)!;return Number(`${m[1]}${m[2].replaceAll('.','')||'0'}.${m[3]||'0'}`);};
  let read=0,more=0;
  for(const text of texts){
   setLanguage('en');const en=[cents(text),parseCents(text)??NaN,expenseCents(text)??NaN];
   setLanguage('de');const de=[cents(text),parseCents(text)??NaN,expenseCents(text)??NaN];
   en.forEach((value,i)=>{if(!Number.isNaN(value)&&!Object.is(de[i],value))throw new Error(`"${text}" is ${value} in English and ${de[i]} in German`);});
   for(const [i,value] of de.entries())if(!Number.isNaN(value)){
    read++;if(Number.isNaN(en[i]))more++;
    if(!Number.isSafeInteger(value)||Math.abs(value-meaning(text)*100)>.5)throw new Error(`"${text}" read as ${value}`);
    if(unclearAmount(text))throw new Error(`"${text}" is unclear but was read`);
   }
  }
  expect(texts.size).toBeGreaterThan(20_000);expect(read).toBeGreaterThan(1000);expect(more).toBeGreaterThan(50);
 });
 it('reads back everything it writes, in either language',()=>{
  for(let n=0;n<=100_000_000;n=n*3+7)for(const wrote of ['en','de'] as const){
   setLanguage(wrote);const text=money(n),shown=plain(formatCurrency(n,'EUR')).replace(' €','');
   for(const reads of ['en','de'] as const){setLanguage(reads);expect([cents(text),parseCents(text)],text).toEqual([n,n]);}
   if(wrote==='de'){setLanguage('de');expect(cents(shown),shown).toBe(n);}
  }
 });
 it('says in German how an amount with a dot was understood, and nothing in English',()=>{
  const say=(value:string,read=cents as (v:string)=>number|null)=>plain(renderToStaticMarkup(createElement(AmountRead,{value,currency:'EUR',read})).replace(/<[^>]*>/g,''));
  for(const value of ['1.234','1.234,56','12.5'])expect(say(value)).toBe('');
  setLanguage('de');
  expect(say('1.234,56')).toBe('Verstanden: 1.234,56 €');expect(say('12.5')).toBe('Verstanden: 12,50 €');
  expect(say('1.234')).toBe('„1.234“ ist nicht eindeutig. Schreib 1234 für 1.234,00 €; Cent haben höchstens zwei Stellen.');
  expect(say('-1,234',parseCents)).toBe('„-1,234“ ist nicht eindeutig. Schreib -1234 für -1.234,00 €; Cent haben höchstens zwei Stellen.');
  for(const value of ['','12,5','1234','abc','1.2.3'])expect(say(value)).toBe('');
  // Never advice the field would refuse: this one takes no sign.
  expect(say('-1.234')).toBe('');
 });
 it('keeps the check that several payers add up',()=>{
  setLanguage('de');const families=[{id:'a'},{id:'b'}];
  expect(readContributions({a:'1.000,50',b:'234,06'},families,123456)).toEqual([{familyId:'a',amount:100050},{familyId:'b',amount:23406}]);
  expect(readContributions({a:'1.000',b:'234'},families,123400)).toBe('invalid');
 });
});

it('exports the same CSV in both languages',()=>{
 const trip:Trip={...freshTrip('t','T','2026-10-01','2026-10-03'),currency:'EUR',families:[{id:'a',name:'A',version:0},{id:'b',name:'B',version:0}] as Trip['families'],
  payments:[{id:'p',from:'a',to:'b',amount:123456,date:'2026-10-02',version:0,authorId:'u'}]};
 const csv=()=>statementCsv(buildStatements(trip),trip.currency),english=csv();
 expect(english).toContain('"Repayment to B",0,0,123456,0,123456,');
 setLanguage('de');expect(csv()).toBe(english);
});

it('explains every amount field, and only leaves out rates, shares and percentages',()=>{
 const src='apps/web/src/',other=['rateText','foreignRate','rateText(draft,trip)'];let fields=0,hints=0;
 for(const file of readdirSync(src).filter(f=>f.endsWith('.tsx'))){
  const text=readFileSync(src+file,'utf8');hints+=text.split('<AmountRead ').length-1;
  for(const {index} of text.matchAll(/inputMode="decimal"/g)){
   const input=text.slice(text.lastIndexOf('<input',index),text.indexOf('/>',index));
   const value=/value=\{(.+?)\} (?:onChange|readOnly|placeholder|inputMode)/.exec(input)?.[1];
   if(!value)throw new Error(`${file}: cannot read ${input}`);
   if(other.includes(value))continue;
   // The hint of its own, before the next field: two forms in one file can use the same name.
   const next=text.indexOf('inputMode="decimal"',index+1);
   fields++;expect(text.slice(index,next<0?undefined:next).includes(`<AmountRead value={${value}} `),`${file}: ${value} has no AmountRead of its own`).toBe(true);
  }
 }
 expect([fields,hints]).toEqual([11,11]);
});

describe('errors',()=>{
 const refused=new ApiError('Up to 12 photos each',400,false,'PHOTOS_LIMIT',{max:12});
 it('shows English exactly as the error says it',()=>{
  expect(errorText(refused,'x')).toBe('Up to 12 photos each');expect(errorText('odd','x')).toBe('odd');expect(errorText({},'Could not save')).toBe('Could not save');expect(errorText(undefined,'Could not save')).toBe('Could not save');
  expect(errorText(new CodedError('SETTLE_FIRST',{open:1}))).toBe('Settle up first: 1 repayment is still open');
 });
 it('translates by code, with values, also after it was stored',()=>{
  setLanguage('de');
  expect(errorText(refused)).toBe('Jeweils höchstens 12 Fotos.');expect(errorText(JSON.parse(JSON.stringify(storedError(refused))))).toBe('Jeweils höchstens 12 Fotos.');
  expect(errorText(new LocalError('TRIP_READ_ONLY'))).toBe('Diese Reise kannst du nur ansehen.');
  expect(errorText(new CodedError('SETTLE_FIRST',{open:1}))).toContain('1 Rückzahlung ist noch offen');
 });
 it('says that the server cannot be reached only when a request failed, and hides a fault of the app',async()=>{
  vi.stubGlobal('fetch',async()=>{throw new TypeError('Failed to fetch');});const lost=await api.me().catch(e=>e);
  vi.stubGlobal('fetch',async()=>{throw new DOMException('The operation timed out.','TimeoutError');});const slow=await api.me().catch(e=>e);
  const fault=new TypeError("Cannot read properties of undefined (reading 'x')");
  expect(lost).toBeInstanceOf(TypeError);expect([lost,slow,fault].map(e=>errorText(e,'Failed'))).toEqual(['Failed to fetch','The operation timed out.',fault.message]);
  setLanguage('de');
  for(const e of [lost,slow,storedError(lost)])expect(errorText(e,'Ging nicht')).toBe('Splitfairy ist nicht erreichbar. Prüfe deine Verbindung und versuch es noch einmal.');
  expect(errorText(fault,'Ging nicht')).toBe('Ging nicht');expect(errorText(fault)).toBe(fault.message);
 });
 it('says that the device is full only for a change that was not kept, and never blames the connection for it',()=>{
  // What Dexie rejects with when a transaction is aborted: in Chromium for lack of space, in other browsers with the reason as its name.
  const aborted=(message:string)=>Object.assign(new Error(message),{name:'AbortError'}),names=Dexie as unknown as Record<string,new(message:string)=>Error>;
  const full=()=>[aborted('QuotaExceededError '),new names.AbortError('QuotaExceededError'),new names.QuotaExceededError('no room'),new DOMException('no room','QuotaExceededError'),Object.assign(aborted('x'),{inner:new DOMException('no room','QuotaExceededError')})];
  const other=aborted('Transaction aborted');
  expect(notKept(other)).toBe(other);for(const e of full())expect(errorText(notKept(e),'Failed')).toBe('This device has no room left. Your change was not kept.');
  expect(errorText(JSON.parse(JSON.stringify(storedError(notKept(full()[0])))))).toBe('This device has no room left. Your change was not kept.');
  expect(full().map(e=>errorText(e,'Failed'))).toEqual(full().map(e=>e.message));
  setLanguage('de');
  for(const e of full())expect(errorText(notKept(e),'Ging nicht')).toBe('Auf diesem Gerät ist kein Speicherplatz mehr frei. Deine Änderung wurde nicht gespeichert.');
  // Elsewhere the change may well be on the server, so nothing is said about it.
  for(const e of [...full(),notKept(other),new DOMException('slow','TimeoutError')])expect(errorText(e,'Ging nicht')).toBe('Ging nicht');
 });
 it('recognises old texts without a code, and never hides one it does not know',()=>{
  setLanguage('de');
  expect(errorText('Extraction failed. Retry or enter the receipt manually.')).toMatch(/^Der Beleg konnte nicht gelesen werden/);
  expect(errorText({error:'Trip is archived'})).toBe('Die Reise ist archiviert.');
  expect(errorText(new ApiError('Something new',400,false,'NEW_CODE'),'x')).toBe('Something new');expect(errorText(new ApiError('Up to 9 photos each',400,false,'PHOTOS_LIMIT'))).toBe('Up to 9 photos each');
  expect(errorText(null,'Ging nicht')).toBe('Ging nicht');
 });
});
