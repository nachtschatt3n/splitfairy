import {useLayoutEffect,useState,useSyncExternalStore} from 'react';
import {Languages} from 'lucide-react';
import {activate,language,resolveLanguage,subscribe,t,type Preference} from './i18n.js';
import type {User} from '../../../packages/domain/src/model.js';
import {trustedKey} from './offline.js';

const cacheKey=(id:string)=>'splitfairy-pref:'+encodeURIComponent(id)+':language';
function cached(id:string):Preference{
 try{
  const value=localStorage.getItem(cacheKey(id));
  if(value==='en'||value==='de')return value;
 }catch{/* Storage may be disabled. */}
 return null;
}
export function rememberLanguage(id:string,value:Preference){
 try{
  const key=cacheKey(id);
  if(value&&localStorage.getItem(trustedKey)===id)localStorage.setItem(key,value);
  else localStorage.removeItem(key);
 }catch{/* Use the in-memory preference. */}
}

export function useLanguage(user:User|null|undefined,offlineOwner?:string){
 useSyncExternalStore(subscribe,language);
 const [session,setTemporary]=useState<{owner?:string;choice:Preference}>({choice:null});
 const setSession=(choice:Preference)=>setTemporary({choice});
 const temporary=session.owner&&session.owner!==user?.id?null:session.choice;
 const preference=offlineOwner?cached(offlineOwner):user?.language??temporary;
 useLayoutEffect(()=>{
  // Bind a pre-login choice to this one session and discard it on account change.
  if(session.choice){
   if(user?.language||(session.owner&&session.owner!==user?.id))setTemporary({choice:null});
   else if(user&&!session.owner)setTemporary({owner:user.id,choice:session.choice});
  }
  if(user)rememberLanguage(user.id,user.language??null);
  activate(resolveLanguage(preference));
  if(preference!==null)return;
  const refresh=()=>activate(resolveLanguage(null));
  window.addEventListener('languagechange',refresh);
  return ()=>window.removeEventListener('languagechange',refresh);
 },[user?.id,user?.language,preference,session]);
 return {preference,setSession};
}

export function LanguagePicker({preference,onSelect}:{preference:Preference;onSelect:(value:Preference)=>Promise<void>}){
 const [saving,setSaving]=useState(false),[failed,setFailed]=useState(false);
 return <div className="language-picker">
  <Languages size={18} aria-hidden="true"/>
  <select value={preference??'auto'} aria-label={t('Language')} disabled={saving} onChange={async event=>{
   const value=event.currentTarget.value;
   setSaving(true);setFailed(false);
   try{await onSelect(value==='de'||value==='en'?value:null);}
   catch{setFailed(true);}
   finally{setSaving(false);}
  }}>
   <option value="auto">{t('Automatic')}</option>
   <option value="de" lang="de">Deutsch</option>
   <option value="en" lang="en">English</option>
  </select>
  {failed&&<span role="alert">{t('Could not save language. Please reconnect.')}</span>}
 </div>;
}
