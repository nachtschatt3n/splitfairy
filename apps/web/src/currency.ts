import {language,locale} from './i18n.js';
import type {Currency} from '../../../packages/domain/src/model.js';

const formatters=new Map<string,Intl.NumberFormat>();
export const currencySymbol={EUR:'€',USD:'$'};

export function formatCurrency(cents:number,currency:Currency='EUR'){
 const region=language()==='en'?(currency==='USD'?'en-US':'en-IE'):locale();
 const key=region+':'+currency;
 let format=formatters.get(key);
 if(!format){
  format=new Intl.NumberFormat(region,{style:'currency',currency});
  formatters.set(key,format);
 }
 return format.format(cents/100);
}
