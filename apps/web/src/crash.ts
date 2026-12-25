import {CRASH_LIMITS,crashReport,monitoringPaths,type CrashKind} from '../../../packages/domain/src/monitoring.js';
import {nameOf,placesOf,where} from './trace.js';

const seen=new Set<string>();
/**
 * Tells the server about an error that nobody handled: its class and its places in the app's own files, never its message
 * (docs/security/privacy.md). The same one once and a few different ones for each page load, never retried or awaited, and
 * any failure is ignored. No cookie and no referrer, so the report says neither who it was nor on which page.
 */
export function reportCrash(kind:CrashKind,error:unknown):void{
 try{
  const crash=crashReport(kind,nameOf(error),placesOf(error),where());
  if(!crash)return;
  // What makes two crashes the same one on the server.
  const same=[kind,crash.class,crash.at[0]].join(' ');
  if(seen.has(same)||seen.size>=CRASH_LIMITS.perLoad)return;
  seen.add(same);
  // keepalive: the report survives someone pressing Reload straight away. The limit: one that gets no answer would keep a connection from the app.
  void fetch(`/api/v1${monitoringPaths.sendCrash}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(crash),credentials:'omit',referrerPolicy:'no-referrer',keepalive:true,signal:AbortSignal.timeout(10_000)}).catch(()=>{});
 }catch{/* the app matters more than the report */}
}
