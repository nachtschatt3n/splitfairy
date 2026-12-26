import {useState} from 'react';
import {convertCents,entryCurrencies,rate as rateSchema,tripRate,type PaidCurrency,type Trip} from '../../../packages/domain/src/model.js';
import {exampleRate,formatCurrency} from './currency.js';
import {number} from './format.js';
import {foreignClosed} from './i18n/errors.js';
import {t} from './i18n/expenses.js';
import {RateOffer} from './rate-offer.js';

/** A rate as text for its field, empty when there is none. */
export const rateField=(rate:number|null|undefined)=>rate===null||rate===undefined?'':number(rate);
/** What stands in an empty rate field as an example: the trip's own rate, else a rough one. */
export const rateExample=(trip:Trip,currency:PaidCurrency)=>number(tripRate(trip,currency)??exampleRate(currency,trip.currency??'EUR'));

/**
 * The currency a new amount is typed in, and its rate. A trip settles in one currency. Picking another one
 * means the amount is in THAT currency and is converted once, when it is saved. Each currency has a rate
 * field of its own: until someone types in it, it shows the trip's rate, never the one of another currency.
 */
export function usePaidIn(trip:Trip){
 const own=trip.currency??'EUR';
 const [currency,choose]=useState<PaidCurrency>(own),[rates,setRates]=useState<Partial<Record<PaidCurrency,string>>>({});
 const foreign=currency!==own,rateText=rates[currency]??rateField(tripRate(trip,currency)),rate=Number(rateText.replace(',','.'));
 // Only offered while the trip has a rate. If the rate goes while the form is open, the choice stays and
 // saving is refused: falling back to the trip currency would relabel the amount already typed.
 const closed=foreign&&tripRate(trip,currency)===undefined,rateOk=!foreign||rateSchema.safeParse(rate).success;
 return {trip,own,currency,choose,foreign,closed,rate,rateOk,rateText,
  setRate:(text:string)=>setRates({...rates,[currency]:text}),
  /** Typed cents in the trip currency, NaN when they cannot be converted. */
  convert:(typed:number)=>!foreign?typed:rateOk&&Number.isSafeInteger(typed)?convertCents(typed,rate):NaN,
  /** Why this cannot be saved as it is. */
  problem:()=>closed?foreignClosed(currency):rateOk?'':t.enterRate(own,currency),
  /** For `entryFields`: what is stored about the amount beside the trip-currency total. */
  entry:(total:number)=>foreign?{currency,total,rate}:undefined};
}
/** Goes under the amount: which currency it is in, the rate, and what it comes to. Nothing for a trip that uses one currency. */
export function PaidIn({value,typed}:{value:ReturnType<typeof usePaidIn>;typed:number}){
 const {trip,own,currency,foreign,closed,rate,rateOk,rateText}=value,choices=entryCurrencies(trip,currency),total=value.convert(typed);
 return <>
  {choices.length>1&&<label>{t.paidIn}<select value={currency} onChange={e=>value.choose(e.target.value as PaidCurrency)}>{choices.map(c=><option key={c} value={c}>{c===own?t.tripCurrency(c):c}</option>)}</select></label>}
  {closed&&<p className="form-error" role="alert">{foreignClosed(currency)}</p>}
  {foreign&&!closed&&<><label>{t.oneIsWorth(currency,own)}<input inputMode="decimal" value={rateText} onChange={e=>value.setRate(e.target.value)} placeholder={rateExample(trip,currency)} required/></label>
   <p className="helper">{rateOk?(Number.isSafeInteger(total)&&typed?t.countsAs(formatCurrency(total,own),number(rate),own):t.convertedOnce(own)):t.enterRateExample(own,currency,rateExample(trip,currency))}</p>
   <RateOffer key={currency} foreign={currency} own={own} onUse={found=>value.setRate(rateField(found))}/></>}
 </>;
}
