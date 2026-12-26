import {useState} from 'react';
import type {Currency,PaidCurrency} from '../../../packages/domain/src/model.js';
import {api} from './api.js';
import {dateTime,number} from './format.js';
import {errorText} from './i18n/errors.js';
import {t} from './i18n/rates.js';

/**
 * Offers the rate that Wise has now beside a typed one. It asks only when pressed, says from when the rate is,
 * and changes the field only when somebody takes it. Give it the pair as `key`: an offer belongs to one pair.
 */
export function RateOffer({foreign,own,onUse}:{foreign:PaidCurrency;own:Currency;onUse:(rate:number)=>void}){
 const [state,setState]=useState<{rate:number;at:string}|'asking'|{failure:string}|null>(null);
 const ask=async()=>{setState('asking');try{setState(await api.rate(foreign,own));}catch(error){setState({failure:errorText(error,t.failed)});}};
 const found=state&&state!=='asking'&&'rate' in state?state:null;
 return <div className="rate-offer">
  <p className="helper" role="status">{found?t.offer(dateTime(found.at),foreign,number(found.rate),own):state==='asking'?t.asking:state&&'failure' in state?state.failure:''}</p>
  {found?<button type="button" className="text-button" onClick={()=>{onUse(found.rate);setState(null);}}>{t.use}</button>
   :<button type="button" className="text-button" disabled={state==='asking'} onClick={()=>void ask()}>{t.fetch}</button>}
 </div>;
}
