import {getLanguage} from '../language.js';
import type {Language,Translated} from '../../../../packages/domain/src/language.js';
export {plural} from '../../../../packages/domain/src/language.js';

const sources=new WeakMap<object,Translated<unknown>>();
/**
 * One area's texts in both languages. English gives the shape; a German text that is missing, extra or
 * takes other parameters does not compile. A text is a string, a function of its parameters, or JSX for a
 * sentence with a link or bold word inside. Always read `t.name` while rendering or handling an event,
 * never at the top of a file: the language can change while the app runs.
 */
export function messages<T extends object>(en:T,de:NoInfer<T>):Readonly<T>{
 const t={} as T;
 for(const key of Object.keys(en) as (keyof T)[])Object.defineProperty(t,key,{enumerable:true,get:()=>(getLanguage()==='de'?de:en)[key]});
 sources.set(t,{en,de});
 return t;
}
/** Both languages of a catalogue: for tests, and to recognise a proposed text that was stored in either. */
export const bothOf=<T extends object>(t:T)=>sources.get(t) as Record<Language,T>|undefined;
