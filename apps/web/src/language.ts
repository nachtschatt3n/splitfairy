import {useEffect,useState} from 'react';
import {isLanguage,pickLanguage,type Language} from '../../../packages/domain/src/language.js';

/**
 * The language this page is in. The account decides; without a choice the device does. The account's
 * choice is kept on the device, so the next start, also offline or signed out by an expired session,
 * is in the right language from the first paint. Signing out forgets it.
 */
const KEY='splitfairy-language';
// Node has a navigator too. Without a page there is no device to follow, so tests and scripts are English.
const page=typeof document!=='undefined';
const chosen=():Language|null=>{try{const saved=localStorage.getItem(KEY);return isLanguage(saved)?saved:null;}catch{return null;}};
export const deviceLanguage=():Language=>page?pickLanguage(navigator.languages?.length?navigator.languages:[navigator.language]):'en';
let language:Language=page?chosen()??deviceLanguage():'en';
const listeners=new Set<()=>void>();
export const getLanguage=()=>language;
/** Shows a language now, without remembering it. Screens follow through `useLanguage` in App. */
export function setLanguage(next:Language){
 if(page)document.documentElement.lang=next;
 if(next===language)return;
 language=next;
 for(const listener of listeners)listener();
}
/** The signed-in account's choice, or nothing: then this device's own language, whoever used it before. */
export function followAccount(choice:Language|null|undefined){
 try{if(choice)localStorage.setItem(KEY,choice);else localStorage.removeItem(KEY);}catch{/* private mode: lasts until reload */}
 setLanguage(choice??deviceLanguage());
}
/** Re-renders the component, and with it everything below, when the language changes. Only App needs it. */
export function useLanguage():Language{
 const [shown,setShown]=useState(language);
 useEffect(()=>{const listener=()=>setShown(language);listeners.add(listener);listener();return()=>{listeners.delete(listener);};},[]);
 return shown;
}
if(page){
 document.documentElement.lang=language;
 const follow=()=>setLanguage(chosen()??deviceLanguage());
 // Another tab changed the account's language, or the device's own list changed.
 window.addEventListener('storage',event=>{if(event.key===KEY||event.key===null)follow();});
 window.addEventListener('languagechange',follow);
}
