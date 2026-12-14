import {languages,languageNames,isLanguage} from '../../../packages/domain/src/languages.js';
import {useLayoutEffect,useState,useSyncExternalStore} from 'react';
import {Languages} from 'lucide-react';
import {activate,language,resolveLanguage,subscribe,t,type Preference} from './i18n.js';
import type {User} from '../../../packages/domain/src/model.js';
import {api} from './api.js';
import {trustedKey} from './offline.js';

const cacheKey=(id:string)=>'splitfairy-pref:'+encodeURIComponent(id)+':language';
export function cachedLanguage(id:string):Preference{
 try{
  if(localStorage.getItem(trustedKey)!==id)return null;
  const value=localStorage.getItem(cacheKey(id));
  if(isLanguage(value))return value;
 }catch{/* Storage may be disabled. */}
 return null;
}
export function rememberLanguage(id:string,value:Preference){
 try{
  if(localStorage.getItem(trustedKey)!==id)return;
  const key=cacheKey(id);
  if(value)localStorage.setItem(key,value);
  else localStorage.removeItem(key);
 }catch{/* Use the in-memory preference. */}
}

export async function saveLanguage(id:string,value:Preference){
 const updated=await api.setLanguage(id,value);
 if(updated.id!==id||(updated.language??null)!==value)throw new Error('Language preference mismatch');
 return updated;
}

type SessionChoice={owner?:string;choice:Preference};
export function selectPreference(saved:User['language'],session:SessionChoice,owner:string|undefined,offline:Preference){
 const temporary=session.owner&&session.owner!==owner?null:session.choice;
 return saved??temporary??offline;
}
function subscribeStorage(refresh:()=>void){
 window.addEventListener('storage',refresh);
 return ()=>window.removeEventListener('storage',refresh);
}

export function useLanguage(user:User|null|undefined,offlineOwner?:string){
 useSyncExternalStore(subscribe,language);
 const [session,setTemporary]=useState<SessionChoice>({choice:null});
 const setSession=(choice:Preference)=>setTemporary({choice});
 const offline=useSyncExternalStore(subscribeStorage,()=>offlineOwner?cachedLanguage(offlineOwner):null);
 const preference=selectPreference(user?.language,session,user?.id,offline);
 const clearSessionFor=(id:string)=>setTemporary(prev=>prev.owner===id?{choice:null}:prev);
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
 return {preference,setSession,clearSessionFor,loginChoice:session.owner?null:session.choice};
}

export function LanguageOptions(){
 return languages.map(tag=><option key={tag} value={tag} lang={tag}>{languageNames[tag]}</option>);
}

export function LanguagePicker({preference,onSelect}:{preference:Preference;onSelect:(value:Preference)=>Promise<void>}){
 const [saving,setSaving]=useState(false),[failed,setFailed]=useState(false);
 return <div className="language-picker">
  <Languages size={18} aria-hidden="true"/>
  <select value={preference??'auto'} aria-label={t('Language')} disabled={saving} onChange={async event=>{
   const value=event.currentTarget.value;
   setSaving(true);setFailed(false);
   try{await onSelect(isLanguage(value)?value:null);}
   catch{setFailed(true);}
   finally{setSaving(false);}
  }}>
   <option value="auto">{t('Automatic')}</option>
   <LanguageOptions/>
  </select>
  {failed&&<span role="alert">{t('Could not save language. Please reconnect.')}</span>}
 </div>;
}
