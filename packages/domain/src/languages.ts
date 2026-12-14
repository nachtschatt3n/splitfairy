/** Only shipped catalogs are valid on the wire. Formatting regions never set trip currency. */
export const languages=['de','en','es','fr','it','pt-PT'] as const;
export type Language=typeof languages[number];
export function isLanguage(value:unknown):value is Language{
 return languages.some(tag=>tag===value);
}
export const regions:Record<Language,string>={
 de:'de-DE',en:'en-GB',es:'es-ES',fr:'fr-FR',it:'it-IT','pt-PT':'pt-PT',
};
export const languageNames:Record<Language,string>={
 de:'Deutsch',en:'English',es:'Español',fr:'Français',it:'Italiano','pt-PT':'Português (Portugal)',
};
