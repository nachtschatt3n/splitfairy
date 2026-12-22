/** The languages people can read Splitfairy in. English is the fallback everywhere. */
export const LANGUAGES=['en','de'] as const;
export type Language=typeof LANGUAGES[number];
export const isLanguage=(value:unknown):value is Language=>(LANGUAGES as readonly unknown[]).includes(value);
/** The first of a device's preferred languages that we have, e.g. ['fr-FR','de-AT'] is German. */
export const pickLanguage=(tags:readonly string[]):Language=>tags.map(tag=>tag.toLowerCase().split('-')[0]).find(isLanguage)??'en';
const word=(language:Language)=>{
 const rules=new Intl.PluralRules(language);
 return (n:number,one:string,other:string)=>rules.select(n)==='one'?one:other;
};
/** The word that goes with a number: plural.de(2,'Tag','Tage') is 'Tage'. */
export const plural={en:word('en'),de:word('de')};
/** The same message in two languages: a missing, extra or differently built German one is a compile error. */
export type Translated<T>={en:T;de:NoInfer<T>};
