import {crashClass} from '../../../packages/domain/src/crash.js';
let reported=false;
export const nameOf=(error:unknown):unknown=>{try{return (error as {name?:unknown}|null|undefined)?.name;}catch{return undefined;}};
/**
 * Tells the server that the crash screen was shown: the error class only (docs/security/privacy.md).
 * Once per page load, never retried or awaited, and any failure is ignored. No cookie and no referrer,
 * so the report says neither who crashed nor on which page.
 */
export function reportCrash(error:unknown):void{
 if(reported)return;
 reported=true;
 try{
  // keepalive: the report survives someone pressing Reload straight away.
  void fetch('/api/v1/crash',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({error:crashClass(nameOf(error))}),credentials:'omit',referrerPolicy:'no-referrer',keepalive:true}).catch(()=>{});
 }catch{/* the crash screen matters more than the report */}
}
