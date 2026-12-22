import type {Currency} from './model.js';
import type {Language} from './language.js';

const formatter=(locale:string,currency:Currency)=>new Intl.NumberFormat(locale,{style:'currency',currency});
const formatters:Record<Language,Record<Currency,Intl.NumberFormat>>={
 en:{EUR:formatter('en-IE','EUR'),USD:formatter('en-US','USD')},
 de:{EUR:formatter('de-DE','EUR'),USD:formatter('de-DE','USD')},
};

/** The one way an amount is written, on screen and in email. Amounts in cents. */
export function formatCurrency(cents:number,currency:Currency|undefined,language:Language='en'){
 return formatters[language][currency??'EUR'].format(cents/100);
}
