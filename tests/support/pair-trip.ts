import {DatabaseSync} from 'node:sqlite';
import {Store} from '../../apps/server/src/store.js';
import type {Command,Expense,PairAnswer,Receipt,Role,Trip,User} from '../../packages/domain/src/model.js';
import {expense,scanned,sent} from './currency-trip.js';

const person=(id:string,admin=false):User=>({id,email:`${id}@example.invalid`,name:id,admin});
/** Olga organizes, Ana and Ben are members, Vic only looks, Max is on another trip. */
export const people={olga:person('olga',true),ana:person('ana'),ben:person('ben'),vic:person('vic'),max:person('max')};
type Who=keyof typeof people;
let sequence=0;
export const freshId=()=>`p${++sequence}`;

/** A trip of three families where several people enter expenses, and answer whether two of them are one payment. */
export function pairTrip(db=new DatabaseSync(':memory:')){
 const store=new Store(db);
 for(const user of Object.values(people))store.addUser(user);
 const {id}=store.createTrip(people.olga,'Coast','2026-03-02','2026-03-09','classic',false,'EUR');
 const hills=store.createTrip(people.olga,'Hills','2026-03-02','2026-03-09').id;
 const join=(who:Who,role:Role,to=id)=>db.prepare('INSERT INTO memberships(trip_id,email,role) VALUES(?,?,?)').run(to,people[who].email,role);
 join('ana','member');join('ben','member');join('vic','viewer');join('max','organizer',hills);
 const send=(who:Who,command:Partial<Command>)=>store.mutate(people[who],id,{mutationId:freshId(),entity:'expense',action:'save',expectedVersion:0,value:undefined,...command});
 const trip=():Trip=>store.getTrip(people.olga,id);
 const find=(expenseId:string)=>trip().expenses.find(e=>e.id===expenseId)!;
 const save=(who:Who,value:object,more:Partial<Command>={})=>send(who,{value,expectedVersion:(value as Expense).version??0,...more});
 for(const [family,who] of [['cedar','ana'],['elm','ben'],['oak','olga']] as const){
  send('olga',{entity:'family',value:{id:family,name:family}});send('olga',{entity:'person',value:{id:who,name:who,familyId:family,weight:1}});
 }
 return {db,store,id,hills,send,trip,find,save,
  settings:(value:object)=>send('olga',{entity:'trip',value,expectedVersion:trip().version}),
  /** Somebody edits a stored expense. */
  edit:(who:Who,expenseId:string,over:object)=>save(who,{...sent(find(expenseId)),...over}),
  /** An answer built from what the device shows, as the app sends it. */
  resolve:(who:Who,answer:PairAnswer,kept:string,other:string,{value={},shown=trip(),...more}:Partial<Command>&{value?:object;shown?:Trip}={})=>{
   const [k,o]=[kept,other].map(x=>shown.expenses.find(e=>e.id===x)!);
   return send(who,{action:'resolve',value:{...sent(k),...value},expectedVersion:k.version,pair:{answer,id:other,version:o.version},...more});
  },
  scan:(...receipts:Partial<Receipt>[])=>{const value=trip();value.receipts.push(...receipts.map(r=>scanned({authorId:'ana',...r}) as unknown as Receipt));db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(value),id);},
  /** Everything stored, to see that nothing changed. */
  dump:()=>JSON.stringify(['trips','expense_revisions','mutations','wise_links','memberships'].map(table=>db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all())),
 };
}
/** 20.00 on 3 March for food, paid by Cedar and shared by Ana and Ben. */
export const dinner=(id:string,over:Record<string,unknown>={},total=2000)=>expense(total,{id,title:`Dinner ${id}`,...over},[[String(over.payer??'cedar'),total]]);
export type PairTrip=ReturnType<typeof pairTrip>;
