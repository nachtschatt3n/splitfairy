import type {PaidCurrency} from '../../../packages/domain/src/model.js';
export {formatCurrency} from './format.js';

/** Beside an amount field. Dollars other than USD keep their letters. */
export const currencySymbol:Record<PaidCurrency,string>={EUR:'€',USD:'$',GBP:'£',CHF:'CHF',CAD:'CA$',AUD:'A$',SEK:'SEK',NOK:'NOK',DKK:'DKK',PLN:'PLN',CZK:'CZK'};
