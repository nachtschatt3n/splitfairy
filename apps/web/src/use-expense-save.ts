import {errorText} from './i18n/errors.js';
import {t} from './i18n/expenses.js';
import {useRef,useState} from 'react';
import type {ExpenseInput} from '../../../packages/domain/src/model.js';
import {uid,type Save} from './common.js';

/** One new expense per open editor, including after an ambiguous network failure.
 * Keep the same line IDs and rotate the mutation ID only when the submitted data changes. */
export function useExpenseSave(save:Save,onClose:()=>void){
 const [id]=useState(uid);
 const lineIds=useRef<string[]>([]);
 const attempt=useRef<{payload:string;mutationId:string} | null>(null);
 const pending=useRef(false);
 const [saving,setSaving]=useState(false),[failure,setFailure]=useState('');
 const submit=async(expense:ExpenseInput)=>{
  if(pending.current)return;
  pending.current=true;setSaving(true);setFailure('');
  try{
   const value={...expense,id,lines:expense.lines.map((line,i)=>({...line,id:lineIds.current[i]??=line.id}))};
   const payload=JSON.stringify(value);
   if(attempt.current?.payload!==payload)attempt.current={payload,mutationId:uid()};
   await save('expense',value,undefined,{mutationId:attempt.current.mutationId,requireSuccess:true});
   onClose();
  }catch(error){
   pending.current=false;setSaving(false);
   setFailure(errorText(error,t.couldNotSave));
  }
 };
 return {submit,saving,failure};
}
