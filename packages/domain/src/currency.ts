import {PAID_CURRENCIES,type PaidCurrency} from './model.js';
import type {Language} from './language.js';

const formatters=(locale:string,euro=locale)=>Object.fromEntries(PAID_CURRENCIES.map(currency=>[currency,new Intl.NumberFormat(currency==='EUR'?euro:locale,{style:'currency',currency})])) as Record<PaidCurrency,Intl.NumberFormat>;
/** Dollars other than USD keep their letters: CA$ and A$, or AU$ in German. Those without a sign of their own show the code. */
const FORMATS:Record<Language,Record<PaidCurrency,Intl.NumberFormat>>={en:formatters('en-US','en-IE'),de:formatters('de-DE')};

/** The one way an amount is written, on screen and in email. Amounts in cents. */
export function formatCurrency(cents:number,currency:PaidCurrency|undefined,language:Language='en'){
 return FORMATS[language][currency??'EUR'].format(cents/100);
}
