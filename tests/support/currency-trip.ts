import {DatabaseSync} from 'node:sqlite';
import {Store} from '../../apps/server/src/store.js';
import type {Command,Currency,Trip} from '../../packages/domain/src/model.js';

export const organizer={id:'u1',email:'organizer@example.invalid',name:'Organizer',admin:true};
let sequence=0;
export const command=(entity:Command['entity'],value:unknown,expectedVersion=0):Command=>({mutationId:`m${++sequence}`,entity,action:'save',expectedVersion,value});
type Payers=[family:string,amount:number][];
/** Shared equally between the two people of `currencyTrip`, one line per amount. */
export const expense=(total:number,over:Record<string,unknown>={},payers:Payers=[['cedar',total]],lines=[total])=>({id:'e1',title:'Dinner',date:'2026-03-03',category:'food',total,
 payers:payers.map(([familyId,amount])=>({familyId,amount})),
 lines:lines.map((amount,i)=>({id:`l${i}`,label:`Item ${i+1}`,amount,splits:[{amount,eventId:null,weights:[{id:'ana',weight:1},{id:'ben',weight:1}],fixed:[],personFixed:[]}]})),
 notes:'',receiptIds:[],status:'posted',version:0,...over});
/** What a client sends back for a stored expense. */
export const sent=(e:object)=>{const {allocations:_a,authorId:_b,...value}=e as Trip['expenses'][number];return value;};

/** Families Cedar and Elm with one adult each, on any version of the store. */
export function currencyTrip(currency:Currency='EUR',store:Store=new Store(new DatabaseSync(':memory:'))){
 store.addUser(organizer);
 const {id}=store.createTrip(organizer,'Coast','2026-03-02','2026-03-09','classic',false,currency);
 const save=(entity:Command['entity'],value:unknown,version=0)=>store.mutate(organizer,id,command(entity,value,version));
 const trip=()=>store.getTrip(organizer,id);
 for(const family of ['cedar','elm'])save('family',{id:family,name:family,version:0});
 save('person',{id:'ana',name:'Ana',familyId:'cedar',weight:1,version:0});
 save('person',{id:'ben',name:'Ben',familyId:'elm',weight:1,version:0});
 return {store,id,save,trip,
  find:(expenseId='e1')=>trip().expenses.find(e=>e.id===expenseId)!,
  settings:(value:Record<string,unknown>)=>save('trip',value,trip().version),
  /** Writes the stored document directly, as the receipt worker or an older version may have. */
  put:(change:(trip:any)=>void)=>{const value=trip();change(value);store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(value),id);}};
}
export const scanned=(over:Record<string,unknown>={})=>({id:'r1',status:'review',items:[],total:null,merchant:'Shop',date:'2026-03-03',error:null,version:1,authorId:organizer.id,...over});
