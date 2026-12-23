import {DatabaseSync} from 'node:sqlite';
import {describe,expect,it} from 'vitest';
import {Store} from '../apps/server/src/store.js';
import {ApiError} from '../apps/web/src/api.js';
import type {Remove,Save} from '../apps/web/src/common.js';
import {newItem} from '../apps/web/src/new-item.js';

const ana={id:'a',name:'Ana',email:'ana@example.invalid',admin:true};
/** The real store behind a connection that can lose a change on the way there, or the answer on the way back. */
function world(){
 const store=new Store(new DatabaseSync(':memory:'));store.addUser(ana);
 const id=store.createTrip(ana,'Lake','2026-05-01','2026-05-08').id,next:('drop'|'lose'|'ok')[]=[],sent:string[]=[],refused:string[]=[];
 let removals=0;
 const save:Save=async(entity,value,old,opts)=>{
  const how=next.shift()??'ok';
  try{
   if(how==='drop')throw new TypeError('Failed to fetch');
   sent.push(opts!.mutationId!);
   try{store.mutate(ana,id,{mutationId:opts!.mutationId!,entity,action:'save',expectedVersion:old?.version??0,value});}
   catch(error){refused.push((error as Error).message);throw new ApiError((error as Error).message,(error as {name:string}).name==='ConflictError'?409:400);}
   if(how==='lose')throw new TypeError('Failed to fetch');
   return true;
  }catch(error){opts?.onFailure?.(error);return false;}
 };
 const remove:Remove=async(entity,old)=>{store.mutate(ana,id,{mutationId:`remove-${++removals}`,entity,action:'delete',expectedVersion:old.version,value:{id:old.id}});return true;};
 return {store,save,remove,next,sent,refused,families:()=>store.getTrip(ana,id).families.map(f=>[f.name,f.version]),people:()=>store.getTrip(ana,id).people.map(p=>p.name)};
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
  // Still nobody knows about the first one, so the second is not sent.
  expect(await item.save(w.save,family('Birch'))).toBe(false);
  expect(w.families()).toEqual([['Hazel',1]]);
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
});
