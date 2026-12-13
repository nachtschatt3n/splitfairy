import {language} from './i18n.js';
import type {Currency} from '../../../packages/domain/src/model.js';

const german={EUR:new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}),USD:new Intl.NumberFormat('de-DE',{style:'currency',currency:'USD'})};
const formatters={
 EUR:new Intl.NumberFormat('en-IE',{style:'currency',currency:'EUR'}),
 USD:new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}),
};

export const currencySymbol={EUR:'€',USD:'$'};

export function formatCurrency(cents:number,currency:Currency|undefined){
 return (language()==='de'?german:formatters)[currency??'EUR'].format(cents/100);
}
