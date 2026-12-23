import {useEffect,useRef,useState} from 'react';
import type {Command} from '../../../packages/domain/src/model.js';
import {uid,type Remove,type Save,type SaveOptions} from './common.js';
import {classifyFailure} from './offline.js';

type Sent={value:object;mutationId:string;version:number;/** Another value was sent as this same change before. */unsure:boolean};
/** What to store, or how to build it from what this form has stored last (null: nothing yet). */
type Wanted=object|((stored:object|null)=>object);
type Listed=readonly {id:string;version:number}[];
/** The server or this device's queue has this change already, with another value. */
const ARRIVED=['MUTATION_REUSED','RETRY_MISMATCH'];
/**
 * One item that a form adds, however often it is sent. An answer can get lost after the server has stored
 * the item. Sending the same again repeats the same change, which the server knows by its mutation ID.
 *
 * If the form was changed since, the old value is never sent again: it may be visible to more people, or name
 * other people or amounts. The new value goes out as that same change. If the first one never arrived, this
 * stores the new value. If it did, this changes nothing. Either way the item has the next version now, so the new
 * value is saved once more as an edit of that version, and somebody else's edit is refused as a conflict.
 *
 * `settle` is for an item that stores something beside itself: it returns what to send instead of the new value
 * so that the same is stored beside it, whichever of the two arrived.
 */
export function newItem(entity:Command['entity'],settle:(wanted:object,earlier:object)=>object=wanted=>wanted){
 const id=uid(),same=(a:object,b:object)=>JSON.stringify(a)===JSON.stringify(b);
 let stored:{value:object;version:number;unsure:boolean}|null=null,unanswered:Sent|null=null,refused=false,last:Promise<unknown>=Promise.resolve();
 /** Settles `unanswered`: stored, or refused and so not stored. It stays when nobody knows. */
 const send=async(save:Save,{value,mutationId,version,unsure}:Sent,opts?:SaveOptions)=>{
  let arrived=false,saved=false;refused=false;
  try{
   saved=await save(entity,{...value,id,version},version?{version}:undefined,{...opts,...(unsure?{quiet:true}:{}),mutationId,onFailure:error=>{
    arrived=unsure&&ARRIVED.includes((error as {code?:string}|null)?.code??'');
    refused=!arrived&&['conflict','rejected'].includes(classifyFailure(error));
   }});
  }catch(error){if(!arrived)throw error;}
  finally{
   if(saved||arrived)stored={value,version:version+1,unsure};
   if(saved||arrived||refused)unanswered=null;
  }
  return saved||arrived;
 };
 /** One after the other, also when a button is pressed twice. */
 const inTurn=<T,>(work:()=>Promise<T>)=>{const next=last.then(work);last=next.catch(()=>{});return next;};
 return {
  id,
  /** Whether the item is stored (or queued) with exactly this value now. */
  save:(save:Save,wanted:Wanted,opts?:SaveOptions)=>inTurn(async()=>{
   const build=()=>typeof wanted==='function'?(wanted as (stored:object|null)=>object)(stored?.value??null):wanted;
   if(unanswered){
    const value=build();
    if(!same(value,unanswered.value))unanswered={...unanswered,value:settle(value,unanswered.value),unsure:true};
    const {unsure}=unanswered;
    if(!await send(save,unanswered,opts))return false;
    if(!unsure)return true;
   }
   const value=build();
   if(stored&&!stored.unsure&&same(value,stored.value))return true;
   unanswered={value,mutationId:uid(),version:stored?.version??0,unsure:false};
   return send(save,unanswered,opts);
  }),
  /** Takes the item away again if this form has stored it and then did without it. */
  undo:(save:Save,remove:Remove)=>inTurn(async()=>{
   if(unanswered)await send(save,unanswered);
   if(!unanswered&&stored&&await remove(entity,{id,version:stored.version}))stored=null;
  }),
  /** Whether the list shows the item as it was last sent, and not an earlier value of it. */
  listed:(items:Listed)=>{
   // After a refusal nothing newer of this form will come.
   const version=unanswered?unanswered.version+(unanswered.unsure?2:1):stored?stored.version+(stored.unsure&&!refused?1:0):1;
   return items.some(i=>i.id===id&&i.version>=version);
  },
 };
}
export type NewItem=ReturnType<typeof newItem>;

/** The item an open form adds. */
export const useNewItem=(entity:Command['entity'])=>useState(()=>newItem(entity))[0];

/**
 * A field that adds one item after the other. It is emptied at once, so the next item can be typed while this one
 * is saved. A text that comes back because of an error still belongs to its item until the list shows that item as it was sent last.
 * Any other text is another item: the first one may be on the list already, and must not turn into it.
 */
export function useQuickAdd(entity:Command['entity'],items:Listed){
 const [text,setText]=useState(''),failed=useRef(new Map<string,NewItem>());
 useEffect(()=>{
  for(const [typed,item] of failed.current)if(item.listed(items)){failed.current.delete(typed);setText(now=>now===typed?'':now);}
 },[items,text]);
 const add=async(save:Save,value:object)=>{
  const typed=text,item=failed.current.get(typed)??newItem(entity);
  failed.current.delete(typed);setText('');
  if(await item.save(save,value))return;
  failed.current.set(typed,item);setText(now=>now||typed);
 };
 return {text,setText,add};
}

/** The item a form that stays open adds. Once the list shows it, `onListed` empties the form, and the next one is another item. */
export function useNextItem(entity:Command['entity'],items:Listed,onListed:()=>void){
 const item=useRef<NewItem>(null);
 item.current??=newItem(entity);
 useEffect(()=>{if(item.current?.listed(items)){item.current=null;onListed();}},[items]);
 return {current:()=>item.current??=newItem(entity),done:()=>{item.current=null;}};
}
