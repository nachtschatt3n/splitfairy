import {Component,useEffect,useState,useSyncExternalStore,type ReactNode} from 'react';
import {Sheet} from './common.js';
import {reportCrash} from './crash.js';
import {t} from './i18n/common.js';
import {useLanguage} from './language.js';
import {askedFeedback,closeFeedback,hasOwner,noteCrash,noteError,onFeedback,openFeedback} from './trace.js';
/** Drops the cached app shell (service worker + Cache Storage) and reloads. Offline edits in IndexedDB are kept. */
export async function repairAndReload(){
 try{for(const r of await navigator.serviceWorker?.getRegistrations?.()??[])await r.unregister();}catch{}
 try{for(const key of await caches.keys())await caches.delete(key);}catch{}
 location.reload();
}
export function Loading({label}:{label:string}){
 const [slow,setSlow]=useState(false);
 useEffect(()=>{const timer=setTimeout(()=>setSlow(true),8000);return()=>clearTimeout(timer);},[]);
 return <div className="loading" role="status"><span className="brand">split<span className="brand-light">fairy</span></span><span>{label}</span>
  {slow&&<div className="loading-help"><p>{t.slowStart}</p><button className="btn btn-primary" onClick={()=>void repairAndReload()}>{t.reload}</button><small>{t.unsyncedStay}</small></div>}</div>;
}
export class ErrorBoundary extends Component<{children:ReactNode},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 componentDidCatch(error:unknown){console.error(error);noteCrash(error);reportCrash('screen',error);}
 render(){return this.state.failed?<div className="loading" role="alert"><span className="brand">split<span className="brand-light">fairy</span></span><span>{t.crashed}</span><div className="loading-help"><button className="btn btn-primary" onClick={()=>void repairAndReload()}>{t.reload}</button>{hasOwner()&&<button className="btn btn-secondary" onClick={()=>void openFeedback()}>{t.feedback.crash}</button>}<small>{t.unsyncedStay}</small></div></div>:this.props.children;}
}

/** Shows `instead` once something in it fails. */
class Contained extends Component<{instead:ReactNode;children:ReactNode},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 componentDidCatch(error:unknown){console.error(error);noteError(error);}
 render(){return this.state.failed?this.props.instead:this.props.children;}
}
/** The feedback form, above the app or its crash screen. Its code is loaded when somebody opens it, so a fault in it is not a fault of the start. */
export const FeedbackHost=()=><Contained instead={null}><Host/></Contained>;
function Host(){
 useLanguage();
 const asked=useSyncExternalStore(onFeedback,askedFeedback);
 const [code,setCode]=useState<typeof import('./feedback.js')|null>(null),[failed,setFailed]=useState(false);
 useEffect(()=>{
  if(!asked||code)return;
  let live=true;setFailed(false);
  import('./feedback.js').then(loaded=>{if(live)setCode(loaded);},error=>{noteError(error);if(live)setFailed(true);});
  return()=>{live=false;};
 },[asked,code]);
 if(!asked)return null;
 const sorry=<Sheet title={t.feedback.failed} screen={null} feedback={false} onClose={closeFeedback}><p role="alert">{t.feedback.failedHint}</p></Sheet>;
 return code?<Contained key={asked.submission} instead={sorry}><code.FeedbackForm asked={asked}/></Contained>:failed?sorry:null;
}
