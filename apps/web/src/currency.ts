import type {Currency} from '../../../packages/domain/src/model.js';

const formatters={
 EUR:new Intl.NumberFormat('en-IE',{style:'currency',currency:'EUR'}),
 USD:new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}),
};

export const currencySymbol={EUR:'€',USD:'$'};

export function formatCurrency(cents:number,currency:Currency|undefined){
 return formatters[currency??'EUR'].format(cents/100);
}
