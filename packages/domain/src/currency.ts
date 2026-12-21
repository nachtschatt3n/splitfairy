import type {Currency} from './model.js';

const formatters={
 EUR:new Intl.NumberFormat('en-IE',{style:'currency',currency:'EUR'}),
 USD:new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}),
};

/** The one way an amount is written, on screen and in email. Amounts in cents. */
export function formatCurrency(cents:number,currency:Currency|undefined){
 return formatters[currency??'EUR'].format(cents/100);
}
