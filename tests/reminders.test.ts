import {describe,it,expect} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {Store} from '../apps/server/src/store.js';
import {sendSettleReminders} from '../apps/server/src/reminders.js';
import {settleStatus} from '../packages/domain/src/settle-status.js';
import type {Command} from '../packages/domain/src/model.js';

const actor={id:'u',email:'ana@example.com',name:'Ana',admin:true};
let n=0;const cmd=(entity:Command['entity'],value:any,expectedVersion=0,action:'save'|'delete'='save'):Command=>({mutationId:`r${n++}`,entity,action,expectedVersion,value:{version:0,...value}});
const will={id:'w',email:'will@example.com',name:'Will',admin:false};
function trip(currency:'EUR'|'USD'='EUR'){
 const store=new Store(new DatabaseSync(':memory:'));store.addUser(actor);
 const t=store.createTrip(actor,'Algarve','2026-09-20','2026-09-27','classic',false,currency);
 store.mutate(actor,t.id,cmd('family',{id:'U',name:'Uhl',solo:false}));store.mutate(actor,t.id,cmd('family',{id:'M',name:'Moncrief',solo:false}));
 store.mutate(actor,t.id,cmd('person',{id:'a',name:'Ana',familyId:'U',weight:1,email:'ana@example.com'}));
 store.mutate(actor,t.id,cmd('person',{id:'w',name:'Will',familyId:'M',weight:1,email:'will@example.com'}));
 store.mutate(actor,t.id,cmd('person',{id:'k',name:'Kid',familyId:'M',weight:0.5}));
 // Uhl paid 100, split evenly between the families: Moncrief owes Uhl 50.
 store.mutate(actor,t.id,cmd('expense',{id:'x',title:'House',date:'2026-09-20',category:'stay',total:10000,payers:[{familyId:'U',amount:10000}],lines:[{id:'l',label:'House',amount:10000,splits:[{amount:10000,eventId:null,weights:[],fixed:[{familyId:'U',amount:5000},{familyId:'M',amount:5000}]}]}],notes:'',receiptIds:[],status:'posted'}));
 store.addUser(will);
 store.respondToInvite(will,store.addMember(actor,t.id,will.email,'member'),'accept');
 return {store,id:t.id};
}
const at=(iso:string)=>({now:new Date(iso),timeZone:'Europe/Berlin'});

it('knows when a trip is overdue',()=>{
 const {store,id}=trip();const t=store.getTrip(actor,id);
 expect(settleStatus(t,'2026-09-27')).toMatchObject({open:true,ended:false,overdueDays:0,owed:5000});
 expect(settleStatus(t,'2026-10-06')).toMatchObject({open:true,ended:true,overdueDays:9});
});

it('emails families that still owe, weekly after the trip, in the daytime, until settled',async()=>{
 const {store,id}=trip();const mails:{to:string;subject:string;text:string}[]=[];
 const send=async(to:string,subject:string,text:string)=>{mails.push({to,subject,text});};
 expect(await sendSettleReminders(store,send,'https://trips.example',at('2026-09-27T10:00:00Z'))).toEqual([]);// last day: not yet
 expect(await sendSettleReminders(store,send,'https://trips.example',at('2026-09-28T03:00:00Z'))).toEqual([]);// night
 const first=await sendSettleReminders(store,send,'https://trips.example',at('2026-09-28T08:00:00Z'));
 expect(first).toEqual([{tripId:id,familyId:'M',to:['will@example.com']}]);
 expect(mails[0].subject).toMatch(/^Reminder: Moncrief still owes 50,00\s€ for Algarve$/);
 expect(mails[0].text).toMatch(/50,00\s€ to Uhl/);expect(mails[0].text).toContain(`https://trips.example/trips/${id}/settle`);expect(mails[0].text).toContain('ended 1 day ago');
 expect(await sendSettleReminders(store,send,'https://trips.example',at('2026-10-02T08:00:00Z'))).toEqual([]);// within the week
 expect(await sendSettleReminders(store,send,'https://trips.example',at('2026-10-05T07:30:00Z'))).toHaveLength(1);// a week later
 expect(mails.at(-1)!.text).toContain('ended 8 days ago');
 // Paused by an organizer: no reminders.
 let t=store.getTrip(actor,id);store.mutate(actor,id,cmd('trip',{reminders:false},t.version));
 expect(await sendSettleReminders(store,send,'https://trips.example',at('2026-10-13T08:00:00Z'))).toEqual([]);
 t=store.getTrip(actor,id);store.mutate(actor,id,cmd('trip',{reminders:true},t.version));
 // Archiving is refused while money is owed; once repaid, reminders stop and the trip can be archived.
 t=store.getTrip(actor,id);expect(()=>store.mutate(actor,id,cmd('trip',{archived:true},t.version))).toThrow(/Settle up first: 1 repayment is still open/);
 store.mutate(actor,id,cmd('payment',{id:'p',from:'M',to:'U',amount:5000,date:'2026-10-13'}));
 expect(await sendSettleReminders(store,send,'https://trips.example',at('2026-10-20T08:00:00Z'))).toEqual([]);
 t=store.getTrip(actor,id);expect(store.mutate(actor,id,cmd('trip',{archived:true},t.version)).archived).toBe(true);
});

import {localDay} from '../apps/server/src/day.js';
describe('local day',()=>{
 it('uses the group time zone, not UTC, around midnight',()=>{
  const lateUtc=new Date('2026-09-29T22:30:00Z');
  expect(localDay('Europe/Berlin',lateUtc)).toBe('2026-09-30');
  expect(localDay('UTC',lateUtc)).toBe('2026-09-29');
 });
});
it('sends USD amounts only to accepted, active trip members',async()=>{
 const {store,id}=trip('USD');
 const messages:string[]=[];
 const remind=()=>sendSettleReminders(store,async(_to,subject)=>{messages.push(subject);},'https://trips.example',at('2026-09-28T08:00:00Z'));
 store.removeMember(actor,id,will.email);
 expect(await remind()).toEqual([]);
 const invitation=store.addMember(actor,id,will.email,'member');
 expect(await remind()).toEqual([]);
 store.respondToInvite(will,invitation,'accept');
 expect(await remind()).toHaveLength(1);
 expect(messages[0]).toContain('$50.00');
});
it('reports invalid balances separately, prevents archiving and sends no reminders',async()=>{
 const {store,id}=trip();
 const t=store.getTrip(actor,id);
 t.expenses[0].allocations[0].amount++;
 store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(t),id);
 expect(settleStatus(t,'2026-09-28')).toMatchObject({valid:false,open:true,transfers:[],optimal:false});
 expect(()=>store.mutate(actor,id,cmd('trip',{archived:true},t.version))).toThrow(/invalid/i);
 let mailed=false;
 await sendSettleReminders(store,async()=>{mailed=true;},'https://trips.example',at('2026-09-28T08:00:00Z'));
 expect(mailed).toBe(false);
 t.expenses[0].allocations.forEach(a=>a.amount=5000.5);
 t.expenses[0].total=10001;
 t.expenses[0].payers[0].amount=10001;
 expect(settleStatus(t,'2026-09-28').valid).toBe(false);
});
it('uses the active recipient’s latest language for USD reminders without changing the amount or recipient',async()=>{
 const {store}=trip('USD');
 const messages:{to:string;subject:string;text:string;html?:string}[]=[];
 const remind=(day:string)=>sendSettleReminders(store,async(to,subject,text,html)=>{messages.push({to,subject,text,html});},'https://trips.example',at(day));
 store.updateProfile(will.id,{language:'de'});
 await remind('2026-09-28T08:00:00Z');
 expect(messages[0].to).toBe(will.email);
 expect(messages[0].subject).toContain('Moncrief schuldet');
 expect(messages[0].text).toMatch(/50,00\s\$ an Uhl/);
 expect(messages[0].text).toContain('vor 1 Tag');
 expect(messages[0].html).toContain('lang="de"');
 store.updateProfile(will.id,{language:'en'});
 await remind('2026-10-05T08:00:00Z');
 expect(messages[1].text).toContain('$50.00 to Uhl');
});
