import type {Currency,PaidCurrency} from '../../../packages/domain/src/model.js';
export {currencyName,formatCurrency} from './format.js';

/** Beside an amount field. Dollars other than USD keep their letters. */
export const currencySymbol:Record<PaidCurrency,string>={EUR:'€',USD:'$',GBP:'£',CHF:'CHF',CAD:'CA$',AUD:'A$',SEK:'SEK',NOK:'NOK',DKK:'DKK',PLN:'PLN',CZK:'CZK'};
const IN_EUROS:Record<PaidCurrency,number>={EUR:1,USD:.92,GBP:1.17,CHF:1.07,CAD:.62,AUD:.61,SEK:.09,NOK:.08,DKK:.13,PLN:.23,CZK:.04};
/** Only for "for example 0.04" in an empty rate field: roughly what one of them is worth in the trip currency. Never filled in or calculated with. */
export const exampleRate=(currency:PaidCurrency,own:Currency)=>Math.round(IN_EUROS[currency]/IN_EUROS[own]*100)/100;
