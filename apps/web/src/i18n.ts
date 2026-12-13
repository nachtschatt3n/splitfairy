import errors from './de-errors.js';
import core from './de-core.js';
import travel from './de-travel.js';
import finance from './de-finance.js';

export type Language='en'|'de';
export type Preference=Language|null;
export function resolveLanguage(choice:Preference,browser:readonly string[]=globalThis.navigator?.languages??[]):Language{
 if(choice==='en'||choice==='de')return choice;
 for(const tag of browser){
  try{
   const base=new Intl.Locale(tag).language;
   if(base==='de'||base==='en')return base;
  }catch{/* Ignore malformed browser preferences. */}
 }
 return 'en';
}

// Both catalogs travel with the app shell, including on a cold offline start.
const german:Readonly<Record<string,string>>={...errors,...travel,...finance,...core};
// Development-only stress tests. Never persist or send a pseudo-locale.
const preview=import.meta.env?.DEV&&typeof location!=='undefined'
 ?new URLSearchParams(location.search).get('pseudo'):null;
let current=resolveLanguage(null);
const listeners=new Set<()=>void>();
export const subscribe=(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener);};};
export const language=()=>current;
export const locale=()=>current==='de'?'de-DE':'en-GB';
export function activate(next:Language){
 if(typeof document!=='undefined'){
  document.documentElement.lang=next;
  document.documentElement.dir=preview==='mirror'?'rtl':'ltr';
  document.title=next==='de'?'Splitfairy — Gemeinsam reisen, fair teilen':'Splitfairy — So we split fairly';
  document.querySelector('meta[name=description]')?.setAttribute('content',next==='de'?'Gemeinsam planen. Fair teilen.':'Plan together. Split fairly.');
 }
 if(next===current)return;
 current=next;
 for(const listener of listeners)listener();
}
export function t(source:string,params?:Record<string,string|number>,context?:string){
 const key=context?context+':'+source:source;
 const message=current==='de'&&Object.hasOwn(german,key)?german[key]:source;
 const display=preview==='expand'||preview==='mirror'
  ?'⟦'+message+' '+ '～'.repeat(Math.ceil(message.length*0.35))+'⟧':message;
 return params?display.replace(/\{(\w+)\}/g,(token,key)=>Object.hasOwn(params,key)?String(params[key]):token):display;
}
