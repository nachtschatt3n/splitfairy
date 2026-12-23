import {useEffect,useRef,useState} from 'react';
import type {Command} from '../../../packages/domain/src/model.js';
import {uid,type Remove,type Save} from './common.js';
import {classifyFailure} from './offline.js';

type Sent={payload:string;value:object;mutationId:string;version:number};
/**
 * One item that a form adds, however often it is sent. An answer can get lost after the server has stored
 * the item. Sending the same again repeats the same change, which the server knows by its mutation ID. If
 * the form was changed since, that earlier change is settled first and the new one is an edit of the item.
 * It is made on the version this form stored, so somebody else's edit is refused as a conflict, not overwritten.
 */
export function newItem(entity:Command['entity']){
 const id=uid();
 let stored:{payload:string;version:number}|null=null,unanswered:Sent|null=null,last:Promise<unknown>=Promise.resolve();
 /** Settles `unanswered`: stored, or refused and so not stored. It stays when nobody knows. */
 const send=async(save:Save,{payload,value,mutationId,version}:Sent)=>{
  let refused=false;
  const saved=await save(entity,{...value,id,version},version?{version}:undefined,{mutationId,onFailure:error=>{refused=['conflict','rejected'].includes(classifyFailure(error));}});
  if(saved)stored={payload,version:version+1};
  if(saved||refused)unanswered=null;
  return saved;
 };
 /** One after the other, also when a button is pressed twice. */
 const inTurn=<T,>(work:()=>Promise<T>)=>{const next=last.then(work);last=next.catch(()=>{});return next;};
 return {
  id,
  /** Whether the item is stored (or queued) with exactly this value now. */
  save:(save:Save,value:object)=>inTurn(async()=>{
   const payload=JSON.stringify(value);
   if(unanswered&&unanswered.payload!==payload){await send(save,unanswered);if(unanswered)return false;}
   if(stored?.payload===payload)return true;
   unanswered??={payload,value,mutationId:uid(),version:stored?.version??0};
   return send(save,unanswered);
  }),
  /** Takes the item away again if this form has stored it and then did without it. */
  undo:(save:Save,remove:Remove)=>inTurn(async()=>{
   if(unanswered)await send(save,unanswered);
   if(!unanswered&&stored&&await remove(entity,{id,version:stored.version}))stored=null;
  }),
 };
}
export type NewItem=ReturnType<typeof newItem>;

/** The item an open form adds. */
export const useNewItem=(entity:Command['entity'])=>useState(()=>newItem(entity))[0];

/**
 * A field that adds one item after the other. It is emptied at once, so the next item can be typed while this one
 * is saved. A text that comes back because of an error still belongs to its item until the list shows that item.
 * Any other text is another item: the first one may be on the list already, and must not turn into it.
 */
export function useQuickAdd(entity:Command['entity'],items:readonly {id:string}[]){
 const [text,setText]=useState(''),failed=useRef(new Map<string,NewItem>());
 useEffect(()=>{
  for(const [typed,item] of failed.current)if(items.some(i=>i.id===item.id)){failed.current.delete(typed);setText(now=>now===typed?'':now);}
 },[items,text]);
 const add=async(save:Save,value:object)=>{
  const typed=text,item=failed.current.get(typed)??newItem(entity);
  failed.current.delete(typed);setText('');
  if(await item.save(save,value))return;
  failed.current.set(typed,item);setText(now=>now||typed);
 };
 return {text,setText,add};
}
