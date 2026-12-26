import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {setLanguage} from '../apps/web/src/language.js';
import {describeExpense,describeItem,propose} from '../apps/web/src/compare.js';
import {RefusedChange} from '../apps/web/src/conflicts.js';
import {Expenses} from '../apps/web/src/expenses.js';
import {RepaymentList} from '../apps/web/src/money.js';
import {CUSTOM,draftFromReceipt,expenseFromDraft,reviewSummary,type ReceiptDraft} from '../apps/web/src/receipt-draft.js';
import {compileSplit,describeSplit,initialSplit,splitWho,SplitEditor} from '../apps/web/src/split.js';
import type {Command,Expense,Trip} from '../packages/domain/src/model.js';

beforeEach(()=>setLanguage('de'));
afterEach(()=>setLanguage('en'));
const plain=(text:string)=>text.replace(/[\u00a0\u202f]/g,' ');
const shown=(html:string)=>plain(html.replace(/<[^>]*>/g,'|').replace(/\|+/g,'|'));
const trip={id:'t',name:'Herbst',start:'2026-10-01',end:'2026-10-09',version:1,archived:false,currency:'EUR',
 families:[{id:'U',name:'Ulme',version:1},{id:'W',name:'Weide',version:1}],
 people:[{id:'m',name:'Mika',familyId:'U',weight:1,version:1},{id:'a',name:'Ada',familyId:'U',weight:.5,version:1},{id:'r',name:'Rui',familyId:'W',weight:1,version:1}],
 events:[{id:'e',title:'Pasta',date:'2026-10-05',kind:'dinner',owner:'',notes:'',participants:[{id:'m',weight:1}],version:1}],
 shopping:[],receipts:[],activity:[],expenses:[],payments:[]} as unknown as Trip;
const split=(over:object)=>({amount:1000,eventId:null,weights:[],fixed:[],personFixed:[],...over}) as any;
const expense=(splits:any[],over:object={})=>({id:'x',title:'Taxi',date:'2026-10-05',category:'transport',total:1000,payers:[{familyId:'U',amount:1000}],allocations:[{familyId:'U',personId:'m',amount:1000}],
 lines:splits.map((s,i)=>({id:`l${i}`,label:`L${i}`,amount:1000,splits:[s]})),notes:'',receiptIds:[],status:'posted',version:1,authorId:'u',...over}) as unknown as Expense;
const each=(...ids:string[])=>ids.map(id=>({id,weight:1}));

describe('describing a split in German',()=>{
 it('says who shares it, inside a line and at its start',()=>{
  const all=(start?:boolean)=>[{eventId:'e'},{eventId:'weg'},{weights:each('m','a','r')},{weights:each('m','a')},{weights:each('a')},{weights:each('m','r')}].map(s=>splitWho(trip,split(s),start));
  expect(all()).toEqual(['für Pasta','für einen entfernten Programmpunkt','alle','nur Ulme','nur Ada','2 Personen']);
  expect(all(true)).toEqual(['Für Pasta','Für einen entfernten Programmpunkt','Alle','Nur Ulme','Nur Ada','2 Personen']);
 });
 it('says how it is split and counts correctly',()=>{
  expect(describeSplit(trip,expense([split({mode:'equal',weights:each('m')})]))).toBe('gleichmäßig · 1 Person');
  expect(describeSplit(trip,expense([split({mode:'equal',weights:each('m','r')})]),true)).toBe('Gleichmäßig · 2 Personen');
  expect(plain(describeSplit(trip,expense([split({eventId:'e'}),split({weights:each('m','a','r')}),split({weights:each('a')})])))).toBe('3 Positionen · für Pasta 10,00 €, alle 10,00 € +1 weitere');
 });
 it('explains what is missing with German amounts, and reads them',()=>{
  const state=(over:object)=>compileSplit({...initialSplit(trip,trip.people,null,'exact'),...over},trip.people,123456,trip);
  expect(plain((state({exact:{m:'1.000,00'}}) as {error:string}).error)).toBe('Die Beträge ergeben 1.000,00 €, nicht 1.234,56 €.');
  expect(state({exact:{m:'x'}})).toEqual({error:'Gib Beträge wie 12,50 ein.'});
  expect(state({exact:{m:'1.234,56'}})).toMatchObject({personFixed:[{personId:'m',amount:123456}]});
  expect(state({mode:'percent',percent:{m:'33,5'}})).toEqual({error:'Die Prozentsätze ergeben 33,5 %, nicht 100 %.'});
  const html=shown(renderToStaticMarkup(createElement(SplitEditor,{trip,people:trip.people,total:1000,value:initialSplit(trip,trip.people,null,'exact'),onChange:()=>{}})));
  expect(html).toContain('|1,23|Genaue Beträge|');expect(html).toContain('0,00 € von 10,00 € · 10,00 € übrig');
 });
});

const receipt={id:'r1',status:'review',merchant:'',date:'2026-10-05',total:1000,items:[{label:'Brot',amount:1100},{label:'',amount:-100}],error:null,version:1,authorId:'u'} as any;
describe('checking a receipt in German',()=>{
 let keys=0;
 const draft=(over:Partial<ReceiptDraft>={},target='')=>{const d=draftFromReceipt(receipt,trip,'',()=>`k${keys++}`);return {...d,items:d.items.map(i=>({...i,label:i.label||'Rabatt',target,needsTarget:false})),...over};};
 it('proposes a title in the language of the person and stores the typed cents',()=>{
  const d=draft();expect([d.title,d.total,d.items[1].amount]).toEqual(['Beleg','10,00','-1,00']);
  expect(expenseFromDraft(d,trip,'r1',()=>'id')).toMatchObject({title:'Beleg',total:1000,lines:[{label:'Brot',amount:1100},{label:'Rabatt',amount:-100}]});
  setLanguage('en');expect(draft().title).toBe('Receipt');
 });
 it('names every problem in German',()=>{
  const d=draft({total:'12,00',payer:'',date:'',title:''},'weg');
  expect(reviewSummary(d,trip).problems.map(plain)).toEqual(['Die Positionen liegen 2,00 € unter der Summe des Belegs.','Hier fehlt jemand, der die Kosten teilt: Entfernter Programmpunkt.','Wähle, wer bezahlt hat.','Wähle ein Datum.','Gib der Ausgabe einen Namen.']);
  expect(reviewSummary(draft({},CUSTOM),trip).problems[0]).toBe('Brot: Die Aufteilung ist noch nicht fertig.');
 });
 it('finds the missing rate by its place, not by its words',()=>{
  for(const language of ['en','de'] as const){
   setLanguage(language);
   const without=reviewSummary(draft({currency:'USD',rate:'',date:''}),trip),given=reviewSummary(draft({currency:'USD',rate:'0,5',date:''}),trip);
   expect(without.problems).toHaveLength(2);expect(without.problems[without.missingRate]).toMatch(/USD (into|in) EUR/);
   expect([given.missingRate,given.rate,given.problems.length]).toEqual([-1,.5,1]);
  }
 });
});

it('shows spending, repayments and unknown payers as sentences',()=>{
 const full={...trip,foreignRate:undefined,expenses:[expense([split({mode:'equal',weights:each('m')})]),expense([split({eventId:'e'})],{id:'y',title:'Kino',payers:[{familyId:'U',amount:500},{familyId:'W',amount:500}]}),expense([split({eventId:'e'})],{id:'z',title:'Eis',payers:[{familyId:'weg',amount:1000}],status:'void'})],
  payments:[{id:'p',from:'U',to:'weg',amount:50,date:'2026-10-03',authorId:'u',version:1}],receipts:[{...receipt,status:'failed',error:'Extraction failed. Retry or enter the receipt manually.'},{...receipt,id:'r2',items:[{label:'Brot',amount:1000}]}]} as Trip;
 const none=()=>{},html=shown(renderToStaticMarkup(createElement(Expenses,{trip:full,user:{id:'u'} as any,role:'organizer',save:none as any,resolve:none as any,onScan:none,onReceiptAction:none,busy:false})));
 expect(html).toContain('20,00 €|2 Ausgaben · etwa 6,67 € pro Person · 10,00 € in Belegen zum Prüfen|');
 expect(html).toContain('Ulme hat bezahlt · gleichmäßig · 1 Person');expect(html).toContain('2 Familien haben bezahlt · für Pasta');
 expect(html).toMatch(/Nicht lesbar \(Der Beleg konnte nicht gelesen werden/);expect(html).toContain('1 Position · 10,00 € · bereit zum Prüfen');
 expect(shown(renderToStaticMarkup(createElement(RepaymentList,{trip:full,user:{id:'u'} as any,role:'organizer',onOpen:none})))).toContain('Ulme hat an Entfernte Familie gezahlt');
});

describe('comparing refused changes in German',()=>{
 const entities=['family','person','event','shopping','gear','transport','stay','leg','expense','payment','trip'] as const;
 const value={id:'weg',name:'N',title:'T',text:'X',kind:'car',theme:'coast',status:'posted',date:'2026-10-02',start:'2026-10-02',end:'2026-10-03',from:'U',to:'W',amount:5,total:5,weight:1,foreignRate:.9,archived:true,reminders:true,
  bookingExpense:{id:'c',title:'Hütte',date:'2026-10-02',status:'posted',total:5,payers:[],lines:[],allocations:[]}};
 // differences() pairs the rows of two versions by their label, so two equal labels would hide a change.
 it.each(entities)('gives every field of a %s its own label',entity=>{
  const labels=describeItem(entity,value,trip).map(([label])=>label);
  expect(labels.length).toBeGreaterThan(1);expect(new Set(labels).size).toBe(labels.length);
 });
 it('uses words for stored values, and shows an unknown one as it is',()=>{
  const row=(entity:Command['entity'],v:object,label:string)=>describeItem(entity,{...value,...v},trip).find(([l])=>l===label)?.[1];
  expect([row('event',{kind:'dinner'},'Art'),row('transport',{kind:'train'},'Art'),row('transport',{kind:'boat'},'Art'),row('trip',{},'Aussehen'),row('trip',{},'Wechselkurs'),row('expense',{status:'void'},'Status')])
   .toEqual(['Abendessen','Zug','Boat','Küste','0,9','Storniert']);
 });
 const refused=(entity:Command['entity'],v:object,action:Command['action']='save',state='conflict')=>shown(renderToStaticMarkup(createElement(RefusedChange,{
  entry:{id:'m',tripId:'t',seq:1,state,error:'Trip is archived',command:{mutationId:'m',entity,action,expectedVersion:1,value:v}} as any,server:{trip,role:'organizer',members:[]} as any,shown:trip,refresh:()=>{}})));
 it('puts each noun in the right case',()=>{
  expect(refused('event',{...value,kind:'dinner',participants:[]})).toContain('Dieser Programmpunkt ist nicht auf dem Server');
  expect(refused('event',{id:'e'},'delete')).toContain('Du hast diesen Programmpunkt entfernt');
  expect(refused('transport',{id:'weg'},'delete')).toContain('Dieses Auto oder dieser Flug wurde schon entfernt.');
  expect(refused('family',{id:'weg'},'delete','rejected')).toMatch(/Familie: Deine Änderung wurde nicht angenommen\|Die Reise ist archiviert\.\|.*Ich will diese Familie entfernen.*Unverändert noch einmal senden/);
 });
 it('describes a refused expense in words, with every field and no stored record',()=>{
  const queued=expense([split({eventId:'e',weights:each('m')}),split({mode:'exact',personFixed:[{personId:'m',amount:300},{personId:'r',amount:700}]}),split({mode:'families',fixed:[{familyId:'U',amount:1000}]}),split({weights:each('weg')})],
   {total:4000,payers:[{familyId:'U',amount:1500},{familyId:'weg',amount:2500}],notes:'Bar bezahlt',receiptIds:['r1','weg'],entryCurrency:'USD',entryTotal:5000,entryRate:.8});
  const withReceipt={...trip,receipts:[{...receipt,merchant:'Markt'}]} as Trip,rows=Object.fromEntries(Object.entries(describeExpense(queued,withReceipt)).map(([field,row])=>[field,row.map(plain)]));
  expect(rows).toEqual({title:['Titel','Taxi'],date:['Tag','Mo 05.10.26'],category:['Kategorie','Transport'],total:['Summe','40,00 €'],
   entryCurrency:['Bezahlt in','USD'],entryTotal:['Bezahlter Betrag','50,00 $'],entryRate:['Wechselkurs','0,8'],payers:['Bezahlt von','Ulme 15,00 €\nNicht mehr auf dieser Reise 25,00 €'],
   lines:['Positionen','L0 10,00 € · für Pasta · Mika 10,00 €\nL1 10,00 € · genaue Beträge · 2 Personen · Mika 3,00 €, Rui 7,00 €\nL2 10,00 € · nur Ulme · Ulme 10,00 €\nL3 10,00 € · nach Reiseanteilen · 1 Person · Lässt sich nicht berechnen'],
   notes:['Notizen','Bar bezahlt'],receiptIds:['Belege','Markt 10,00 €, Nicht mehr auf dieser Reise'],status:['Status','Eingetragen']});
  const html=refused('expense',queued,'save','rejected');
  for(const text of ['Summe: 40,00 €','Bezahlt von: \nUlme 15,00 €','Bezahlter Betrag: 50,00 $'])expect(html).toContain(text);
  expect(html).not.toMatch(/entryTotal|&quot;|4000|posted/);
  // A record an older version stored may lack fields.
  expect(refused('expense',{id:'x',title:'Alt'},'save','rejected')).toContain('Titel: Alt');
  // Somebody left the trip: the shares cannot be worked out, but the amounts that were typed stay visible.
  const left=expense([split({mode:'exact',personFixed:[{personId:'m',amount:300},{personId:'weg',amount:700}]}),split({mode:'families',fixed:[{familyId:'weg',amount:1000}]})]);
  expect(refused('expense',left,'save','rejected')).toMatch(/Lässt sich nicht berechnen \(Mika 3,00 €, Nicht mehr auf dieser Reise 7,00 €\)[^]*· Nicht mehr auf dieser Reise 10,00 €/);
  // English says the same, and shows no stored record either.
  setLanguage('en');const english=refused('expense',queued,'save','rejected');
  for(const text of ['Total: €40.00','Paid by: \nUlme €15.00','Status: Posted'])expect(english).toContain(text);
  expect(english).not.toMatch(/entryTotal|&quot;|4000|posted/);
  expect(refused('expense',left,'save','rejected')).toContain('Cannot be worked out (Mika €3.00, No longer on this trip €7.00)');
  // A record this version cannot read is shown as stored, and can be discarded.
  for(const broken of [{entryCurrency:'JPY',entryTotal:5,entryRate:1},{title:5},{lines:[{label:'x',amount:5}]},{lines:[null]}])expect(refused('expense',{...queued,...broken},'save','rejected')).toMatch(/Your expense change was not accepted.*Discard my local change/s);
 });
 it('adds up the parts of one share, per person and per family',()=>{
  const items=(...splits:any[])=>plain(describeExpense({...expense([split({})]),lines:[{id:'l',label:'Taxi',amount:1000,splits}]},trip).lines[1]).split(' · ').at(-1);
  expect(items(split({mode:'adjust',weights:each('m','r'),personFixed:[{personId:'r',amount:400}]}))).toBe('Mika 3,00 €, Rui 7,00 €');
  expect(items(split({amount:500,weights:each('m','r')}),split({amount:500,weights:each('m')}))).toBe('Mika 7,50 €, Rui 2,50 €');
  // A family is not the person in it, also when both carry something.
  expect(items(split({amount:600,weights:each('m'),fixed:[{familyId:'U',amount:200}]}),split({amount:400,fixed:[{familyId:'U',amount:300},{familyId:'W',amount:100}]}))).toBe('Mika 4,00 €, Ulme 5,00 €, Weide 1,00 €');
  const cost={id:'c',title:'Hütte',date:'2026-10-02',status:'posted',total:1000,payers:[{familyId:'U',amount:1000}],lines:[{splits:[split({mode:'adjust',weights:each('m','r'),personFixed:[{personId:'r',amount:400}]})]}]};
  expect(describeItem('stay',{name:'Casa',from:'2026-10-02',to:'2026-10-03',bookingExpense:cost},trip).map(([,text])=>plain(text))).toContain('Mika 3,00 €\nRui 7,00 €');
 });
 it('says why a change cannot be sent',()=>expect(propose({mutationId:'m',entity:'payment',action:'save',expectedVersion:0,value:{id:'p',from:'weg',to:'U',amount:5,date:'2026-10-02'}},trip,'neu')?.blocked).toBe('Eine Familie dieser Rückzahlung ist nicht mehr auf dieser Reise.'));
});
