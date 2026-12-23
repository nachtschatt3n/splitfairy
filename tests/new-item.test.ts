import {DatabaseSync} from 'node:sqlite';
import {describe,expect,it} from 'vitest';
import {ConflictError,Store} from '../apps/server/src/store.js';
import {ApiError} from '../apps/web/src/api.js';
import type {Remove,Save} from '../apps/web/src/common.js';
import {LocalError} from '../apps/web/src/i18n/errors.js';
import {newStay} from '../apps/web/src/new-stay.js';
import {newItem} from '../apps/web/src/new-item.js';

const ana={id:'a',name:'Ana',email:'ana@example.invalid',admin:true};
/** The real store behind a connection that can lose a change on the way there, or the answer on the way back. */
function world(){
 const store=new Store(new DatabaseSync(':memory:'));store.addUser(ana);
 const id=store.createTrip(ana,'Lake','2026-05-01','2026-05-08').id,next:('drop'|'lose'|'ok')[]=[],sent:string[]=[],refused:string[]=[],values:any[]=[];
 let removals=0;
 const save:Save=async(entity,value,old,opts)=>{
  const how=next.shift()??'ok';
  try{
   if(how==='drop')throw new TypeError('Failed to fetch');
   sent.push(opts!.mutationId!);values.push(value);
   try{store.mutate(ana,id,{mutationId:opts!.mutationId!,entity,action:'save',expectedVersion:old?.version??0,value});}
   catch(error){refused.push((error as Error).message);throw new ApiError((error as Error).message,error instanceof ConflictError?409:400,false,(error as {code?:string}).code);}
   if(how==='lose')throw new TypeError('Failed to fetch');
   return true;
  }catch(error){opts?.onFailure?.(error);return false;}
 };
 const remove:Remove=async(entity,old)=>{store.mutate(ana,id,{mutationId:`remove-${++removals}`,entity,action:'delete',expectedVersion:old.version,value:{id:old.id}});return true;};
 return {id,store,save,remove,next,sent,values,refused,families:()=>store.getTrip(ana,id).families.map(f=>[f.name,f.version]),people:()=>store.getTrip(ana,id).people.map(p=>p.name)};
}
const family=(name:string)=>({name,solo:false});

describe('one item per open form',()=>{
 it.each(['lose','drop'] as const)('sends the same change again after a %s',async how=>{
  const w=world(),item=newItem('family');w.next.push(how,how);
  expect(await item.save(w.save,family('Hazel'))).toBe(false);
  expect(await item.save(w.save,family('Hazel'))).toBe(false);
  expect(await item.save(w.save,family('Hazel'))).toBe(true);
  expect(w.families()).toEqual([['Hazel',1]]);
  expect(new Set(w.sent).size).toBe(1);expect(w.refused).toEqual([]);
 });
 it.each(['lose','drop'] as const)('settles the first change before a changed one (%s)',async how=>{
  const w=world(),item=newItem('family');w.next.push(how,'lose');
  expect(await item.save(w.save,family('Hazel'))).toBe(false);
  // Still nobody knows about the first one. The second is sent as the same change, so it counts only if the first never arrived.
  expect(await item.save(w.save,family('Birch'))).toBe(false);
  expect(w.families()).toEqual([[how==='lose'?'Hazel':'Birch',1]]);
  expect(await item.save(w.save,family('Birch'))).toBe(true);
  expect(w.families()).toEqual([['Birch',2]]);
  expect(new Set(w.sent).size).toBe(2);expect(w.refused).toEqual([]);
 });
 it('starts afresh after a refusal, and does not send what is stored',async()=>{
  const w=world(),item=newItem('family');
  expect(await item.save(w.save,family(''))).toBe(false);
  expect(await item.save(w.save,family('Hazel'))).toBe(true);
  expect(await item.save(w.save,family('Hazel'))).toBe(true);
  expect(w.sent).toHaveLength(2);expect(w.families()).toEqual([['Hazel',1]]);
 });
 it('takes one change after the other when a button is pressed twice',async()=>{
  const w=world(),item=newItem('family');
  expect(await Promise.all([item.save(w.save,family('Hazel')),item.save(w.save,family('Hazel'))])).toEqual([true,true]);
  expect(w.families()).toEqual([['Hazel',1]]);expect(w.sent).toHaveLength(1);
 });
 it('takes back what the form did without in the end, and nothing else',async()=>{
  const w=world(),item=newItem('family'),unused=newItem('family');w.next.push('lose');
  await item.save(w.save,family('Hazel'));
  await item.undo(w.save,w.remove);await unused.undo(w.save,w.remove);
  expect(w.families()).toEqual([]);
  // Chosen once more, it can be added once more.
  expect(await item.save(w.save,family('Hazel'))).toBe(true);
  expect(w.families()).toEqual([['Hazel',1]]);
 });
 /** One packing item that was meant for everyone at first. */
 const packing=(visibility:string)=>({text:'Gift',quantity:1,familyId:'cedar',route:[],transportId:null,note:'',packed:false,visibility});
 function packingWorld(){
  const w=world();let n=0;
  const direct=(entity:'family'|'person'|'gear',value:object,expectedVersion=0)=>w.store.mutate(ana,w.id,{mutationId:`direct-${++n}`,entity,action:'save',expectedVersion,value});
  direct('family',{id:'cedar',name:'Cedar'});direct('person',{id:'ana',name:'Ana',familyId:'cedar',weight:1,email:ana.email});
  return {...w,direct,gear:()=>w.store.getTrip(ana,w.id).gear!.map(g=>[g.visibility,g.version])};
 }
 it.each(['lose','drop'] as const)('never sends a wider visibility again once a narrower one was chosen (%s)',async how=>{
  // The request with the new choice can get lost in either way, too.
  for(const second of ['ok','lose','drop'] as const)for(const third of ['ok','lose','drop'] as const){
   const w=packingWorld(),item=newItem('gear');w.next.push(how,second,third);
   expect(await item.save(w.save,packing('everyone'))).toBe(false);
   const before=w.values.length;
   for(let i=0;i<4&&!await item.save(w.save,packing('family'));i++);
   expect(w.values.slice(before).map(v=>v.visibility)).not.toContain('everyone');
   expect(w.gear()).toEqual([['family',2]]);expect(w.refused).toEqual([]);
  }
 });
 it('sends only the last choice when it changes more than once',async()=>{
  const w=packingWorld(),item=newItem('gear');w.next.push('drop','lose','lose');
  await item.save(w.save,packing('everyone'));await item.save(w.save,{...packing('everyone'),quantity:2});
  const before=w.values.length;
  await item.save(w.save,packing('family'));
  expect(await item.save(w.save,packing('family'))).toBe(true);
  expect(w.values.slice(before).map(v=>v.visibility)).not.toContain('everyone');
  expect(w.gear()).toMatchObject([['family',expect.any(Number)]]);expect(w.refused).toEqual([]);
 });
 it('does not overwrite what someone else changed since',async()=>{
  const w=packingWorld(),item=newItem('gear');w.next.push('lose');
  await item.save(w.save,packing('everyone'));
  w.direct('gear',{...packing('everyone'),id:item.id,note:'wrapped'},1);
  expect(await item.save(w.save,packing('family'))).toBe(false);
  expect(w.store.getTrip(ana,w.id).gear).toMatchObject([{note:'wrapped',version:2}]);
 });
 it('is on the list only when the list shows the last value',async()=>{
  const w=packingWorld(),item=newItem('gear'),listed=()=>item.listed(w.store.getTrip(ana,w.id).gear!);
  w.next.push('lose','drop','ok','drop');
  await item.save(w.save,packing('everyone'));expect(listed()).toBe(true);
  // The narrower choice did not get through: the item there is still the wider one.
  await item.save(w.save,packing('family'));expect(listed()).toBe(false);
  await item.save(w.save,packing('family'));expect(listed()).toBe(false);
  await item.save(w.save,packing('family'));expect(listed()).toBe(true);
  expect(w.gear()).toEqual([['family',2]]);
 });
 it.each(['lose','drop'] as const)('corrects a repayment whose answer was lost (%s)',async how=>{
  const w=world(),item=newItem('payment');let n=0;
  for(const id of ['cedar','elm'])w.store.mutate(ana,w.id,{mutationId:`family-${++n}`,entity:'family',action:'save',expectedVersion:0,value:{id,name:id}});
  const paid=(amount:number)=>({from:'cedar',to:'elm',amount,date:'2026-05-02'});
  w.next.push(how);
  expect(await item.save(w.save,paid(2500))).toBe(false);const before=w.values.length;
  expect(await item.save(w.save,paid(2000))).toBe(true);
  expect(w.store.getTrip(ana,w.id).payments.map(p=>[p.amount,p.version])).toEqual([[2000,2]]);
  expect(w.values.slice(before).map(v=>v.amount)).not.toContain(2500);
 });
 it('goes on when this device has queued the earlier value already',async()=>{
  const item=newItem('gear'),queue=new Map<string,any>();let broken=true;
  // As in the queue: the change was kept, but showing it failed.
  const save:Save=async(_entity,value,old,opts)=>{
   const prior=queue.get(opts!.mutationId!);
   if(prior&&JSON.stringify(prior.value)!==JSON.stringify(value)){opts?.onFailure?.(new LocalError('RETRY_MISMATCH'));return false;}
   queue.set(opts!.mutationId!,{value,version:old?.version??0});
   if(broken){broken=false;opts?.onFailure?.(new Error('synthetic'));return false;}
   return true;
  };
  expect(await item.save(save,packing('everyone'))).toBe(false);
  expect(await item.save(save,packing('family'))).toBe(true);
  expect([...queue.values()].map(e=>[e.value.visibility,e.version])).toEqual([['everyone',0],['family',1]]);
 });
 describe('a new stay with its cost',()=>{
  const cost=(amount:number)=>({id:'form',title:'Cabin',date:'2026-05-01',category:'stay' as const,total:amount,payers:[{familyId:'cedar',amount}],notes:'',receiptIds:[],status:'posted' as const,version:0,
   lines:[{id:'line',label:'Cabin',amount,splits:[{amount,eventId:null,weights:[{id:'ana',weight:1}],fixed:[],excludedFamilyIds:[]}]}]});
  const stay=(name:string,amount:number|null)=>({name,from:'2026-05-01',to:'2026-05-03',guests:[{id:'ana',weight:1}],expenseId:amount?'form':null,...(amount?{bookingExpense:cost(amount) as any}:{})});
  const amounts=[null,20000,21000],ways=['ok','lose','drop'] as const;
  it.each(amounts.flatMap(first=>amounts.map(second=>[first,second])))('is one stay with the last cost, whatever got lost (first %s, then %s)',async(first,second)=>{
   for(const a of ['lose','drop'] as const)for(const b of ways)for(const c of ways)for(const third of [second,first]){
    const w=packingWorld(),item=newStay();w.next.push(a,b,c);
    expect(await item.save(w.save,stay('Cabin',first))).toBe(false);
    // The second try, given up after one failure, and then the third until it is saved.
    await item.save(w.save,stay('Hut',second));
    let tries=0;while(!await item.save(w.save,stay('Lodge',third)))expect(++tries).toBeLessThan(5);
    const trip=w.store.getTrip(ana,w.id),posted=trip.expenses.filter(e=>e.status==='posted');
    expect(trip.stays!.map(s=>s.name)).toEqual(['Lodge']);
    expect(posted.map(e=>e.total)).toEqual(third?[third]:[]);
    expect(trip.stays![0].expenseId).toBe(posted[0]?.id??null);
    expect(w.refused).toEqual([]);
   }
  });
  it('keeps what someone else did with the cost meanwhile',async()=>{
   const w=packingWorld(),item=newStay();w.next.push('lose');
   await item.save(w.save,stay('Cabin',20000));
   const {allocations:_a,authorId:_b,...there}=w.store.getTrip(ana,w.id).expenses[0];
   w.store.mutate(ana,w.id,{mutationId:'spend',entity:'expense',action:'save',expectedVersion:1,value:{...there,notes:'deposit paid'}});
   expect(await item.save(w.save,stay('Cabin',21000))).toBe(false);
   expect(w.store.getTrip(ana,w.id).expenses).toMatchObject([{total:20000,notes:'deposit paid',version:2}]);
  });
 });
});
