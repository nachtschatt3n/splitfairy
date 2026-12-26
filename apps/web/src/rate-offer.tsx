import {useEffect,useState} from 'react';
import type {Currency,PaidCurrency} from '../../../packages/domain/src/model.js';
import {api} from './api.js';
import {dateTime,number} from './format.js';
import {errorText} from './i18n/errors.js';
import {t} from './i18n/rates.js';

/** How long an offer stands before it can be taken, so the second tap of a double tap does not take a rate nobody read. */
const READ_MS=600;
/**
 * Offers the rate that Wise has now beside a typed one. It asks only when pressed, says from when the rate is,
 * and changes the field only when somebody takes it. Give it the pair as `key`: an offer belongs to one pair.
 */
export function RateOffer({foreign,own,onUse}:{foreign:PaidCurrency;own:Currency;onUse:(rate:number)=>void}){
 const [state,setState]=useState<{rate:number;at:string}|'asking'|{failure:string}|null>(null),[readable,setReadable]=useState(false);
 const found=state&&state!=='asking'&&'rate' in state?state:null,waiting=state==='asking'||!!found&&!readable;
 useEffect(()=>{if(!found)return;const timer=setTimeout(()=>setReadable(true),READ_MS);return()=>{clearTimeout(timer);setReadable(false);};},[found]);
 const press=async()=>{
  if(waiting)return;
  if(found){onUse(found.rate);setState(null);return;}
  setState('asking');try{setState(await api.rate(foreign,own));}catch(error){setState({failure:errorText(error,t.failed)});}
 };
 // One button for both steps, never `disabled`: replacing or disabling it would drop the keyboard focus out of the dialog.
 return <div className="rate-offer">
  <p className="helper" role="status">{found?t.offer(dateTime(found.at),foreign,number(found.rate),own):state==='asking'?t.asking:state&&'failure' in state?state.failure:''}</p>
  <button type="button" className="text-button" aria-disabled={waiting} onClick={()=>void press()}>{found?t.use:t.fetch}</button>
 </div>;
}
