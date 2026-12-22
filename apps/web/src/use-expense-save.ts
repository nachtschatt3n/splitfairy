import {errorText} from './i18n/errors.js';
import {t} from './i18n/expenses.js';
import {useRef,useState} from 'react';
import type {ExpenseInput} from '../../../packages/domain/src/model.js';
import {uid,type Save,type SaveOptions} from './common.js';

/** One new expense per open editor, including after an ambiguous network failure.
 * Keep the same line IDs and rotate the mutation ID only when the submitted data changes.
 * `id` is the expense it saves; `stored` says that it is in the trip already, because only the reply was lost. */
export function useExpenseSave(save:Save,onClose:()=>void,expenses:readonly {id:string}[]){
 const [id]=useState(uid),stored=expenses.some(e=>e.id===id);
 const lineIds=useRef<string[]>([]);
 const attempt=useRef<{payload:string;mutationId:string;notDuplicateOf:SaveOptions['notDuplicateOf']} | null>(null);
 const pending=useRef(false);
 const [saving,setSaving]=useState(false),[failure,setFailure]=useState('');
 /** `notDuplicateOf` answers the question about similar expenses (twice.tsx); `then` follows with the saved ID. */
 const submit=async(expense:ExpenseInput,{notDuplicateOf:given,then}:Pick<SaveOptions,'notDuplicateOf'>&{then?:(id:string)=>void}={})=>{
  if(pending.current)return;
  pending.current=true;setSaving(true);setFailure('');
  try{
   const value={...expense,id,lines:expense.lines.map((line,i)=>({...line,id:lineIds.current[i]??=line.id}))};
   // Another answer is another change, also about the same expense. Once that is stored, only the first one can succeed.
   const notDuplicateOf=stored&&attempt.current?attempt.current.notDuplicateOf:given;
   const payload=JSON.stringify([value,notDuplicateOf]);
   if(attempt.current?.payload!==payload)attempt.current={payload,mutationId:uid(),notDuplicateOf};
   const saved=await save('expense',value,undefined,{mutationId:attempt.current.mutationId,requireSuccess:true,notDuplicateOf});
   onClose();
   // Not after an answer that came too late, for another trip or somebody else.
   if(saved)then?.(id);
  }catch(error){
   pending.current=false;setSaving(false);
   setFailure(errorText(error,t.couldNotSave));
  }
 };
 return {id,stored,submit,saving,failure};
}
