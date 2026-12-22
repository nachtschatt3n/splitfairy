import {createRoot} from 'react-dom/client';
import type {Trip} from '../../../packages/domain/src/model.js';
import {openAccount} from '../../../apps/web/src/offline.js';
import {WiseCard,WiseMark} from '../../../apps/web/src/wise.js';

/** Whose screen asked the app to check the session. */
export const signedOut:string[]=[];
/** Both Wise parts under one parent that stays mounted while the account changes, which the app itself never does today. */
export function host(trip:Trip){
 const root=createRoot(document.body.appendChild(document.createElement('main')));
 return (account:string)=>{
  openAccount(account);
  root.render(<><WiseMark tripId={trip.id} expenseId="dinner"/><WiseCard trip={trip} email={`${account}@example.invalid`} onSignedOut={()=>{signedOut.push(account);}}/></>);
 };
}
