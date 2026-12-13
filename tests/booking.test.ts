import {DatabaseSync} from 'node:sqlite';
import {expect,it} from 'vitest';
import {Store,ConflictError} from '../apps/server/src/store.js';
import {overlay} from '../apps/web/src/overlay.js';
import type {Command} from '../packages/domain/src/model.js';

it('C18 saves booking and cost as one operation, including retries, conflicts and clearing the cost',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  const actor={id:'a',name:'A',email:'a@example.invalid',admin:true};
  const store=new Store(db);
  store.addUser(actor);
  const from='2026-03-01',to='2026-03-04';
  const trip=store.createTrip(actor,'Stay',from,to);
  const apply=(c:Command)=>store.mutate(actor,trip.id,c);
  const start=apply({mutationId:'f',entity:'family',action:'save',value:{id:'f',name:'A'},expectedVersion:0});
  const expense={id:'cost',title:'Hotel',date:from,category:'stay',total:300,
   payers:[{familyId:'f',amount:300}],status:'posted',version:0,
   lines:[{id:'l',label:'Room',amount:300,splits:[{weights:[],fixed:[{familyId:'f',amount:300}],amount:300}]}]};
  const value={id:'hotel',from,to,name:'Hotel',expenseId:expense.id,bookingExpense:expense};
  const create:Command={mutationId:'book',entity:'stay',action:'save',expectedVersion:0,value};
  expect(()=>apply({...create,value:{...value,guests:[{id:'missing',weight:1}]}})).toThrow();
  expect(store.getTrip(actor,trip.id)).toEqual(start);
  const saved=apply(create);
  expect(apply(create)).toEqual(saved);
  for(const view of [saved,overlay(start,[create])]){
   expect(view.stays?.[0]).toMatchObject({expenseId:'cost'});
   expect(view.stays?.[0]).not.toHaveProperty('bookingExpense');
   expect(view.expenses[0]).toMatchObject({total:300,version:1,allocations:[{familyId:'f',amount:300}]});
  }
  const clear={...create,mutationId:'clear',expectedVersion:1,
   value:{...value,expenseId:null,bookingExpense:{...expense,status:'void',version:1}}};
  expect(()=>apply({...clear,expectedVersion:0})).toThrow(ConflictError);
  expect(store.getTrip(actor,trip.id)).toEqual(saved);
  expect(store.expenseRevisions(actor,trip.id,'cost')).toHaveLength(0);
  const cleared=apply(clear);
  expect(cleared.expenses[0].status).toBe('void');
  expect(cleared.stays?.[0].expenseId).toBeNull();
 }finally{db.close();}
});
