import errors from './de-errors.js';
import core from './de-core.js';
import travel from './de-travel.js';
import finance from './de-finance.js';

import es from './es.js';
import fr from './fr.js';
import it from './it.js';
import pt from './pt-PT.js';
import {isLanguage,regions,type Language} from '../../../packages/domain/src/languages.js';
export type {Language};
const meta:Record<Language,[string,string]>={
 en:['So we split fairly','Plan together. Split fairly.'],
 de:['Gemeinsam reisen, fair teilen','Gemeinsam planen. Fair teilen.'],
 es:['Reparte los gastos de forma justa','Planificad juntos. Repartid los gastos de forma justa.'],
 fr:['Voyager ensemble, partager équitablement','Planifiez ensemble. Partagez les frais équitablement.'],
 it:['In viaggio insieme, spese divise equamente','Pianificate insieme. Dividete le spese equamente.'],
 'pt-PT':['Viajar em conjunto, dividir com justiça','Planeiem em conjunto. Dividam as despesas de forma justa.'],
};
export type Preference=Language|null;
export function resolveLanguage(choice:Preference,browser:readonly string[]=globalThis.navigator?.languages??[]):Language{
 if(isLanguage(choice))return choice;
 for(const tag of browser){
  try{
   const {language:base,region}=new Intl.Locale(tag);
   if(base==='pt'&&(!region||region==='PT'))return 'pt-PT';
   if(isLanguage(base))return base;
  }catch{/* Ignore malformed browser preferences. */}
 }
 return 'en';
}

// All supported catalogs travel with the app shell, including on a cold offline start.
const catalogs:Record<Language,Readonly<Record<string,string>>>={
 en:{},de:{...errors,...travel,...finance,...core},es,fr,it,'pt-PT':pt,
};
// Development-only stress tests. Never persist or send a pseudo-locale.
const preview=import.meta.env?.DEV&&typeof location!=='undefined'
 ?new URLSearchParams(location.search).get('pseudo'):null;
let current=resolveLanguage(null);
const listeners=new Set<()=>void>();
export const subscribe=(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener);};};
export const language=()=>current;
export const locale=()=>regions[current];
export const decimalText=(value:string)=>current==='en'?value:value.replace('.',',');
export function activate(next:Language){
 if(typeof document!=='undefined'){
  document.documentElement.lang=next;
  document.documentElement.dir=preview==='mirror'?'rtl':'ltr';
  document.title='Splitfairy — '+meta[next][0];
  document.querySelector('meta[name=description]')?.setAttribute('content',meta[next][1]);
 }
 if(next===current)return;
 current=next;
 for(const listener of listeners)listener();
}
export function t(source:string,params?:Record<string,string|number>,context?:string){
 const key=context?context+':'+source:source;
 const catalog=catalogs[current];
 const message=Object.hasOwn(catalog,key)?catalog[key]:source;
 const display=preview==='expand'||preview==='mirror'
  ?'⟦'+message+' '+ '～'.repeat(Math.ceil(message.length*0.35))+'⟧':message;
 return params?display.replace(/\{(\w+)\}/g,(token,key)=>Object.hasOwn(params,key)?String(params[key]):token):display;
}
