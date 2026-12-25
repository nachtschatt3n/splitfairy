import {useEffect,useRef,useState} from 'react';
import {RefreshCw} from 'lucide-react';
import {t} from './i18n/common.js';
import {feedbackDraft} from './trace.js';

/** The app bundle this page runs, e.g. "/assets/index-AbC123.js". */
const running=()=>{const src=document.querySelector<HTMLScriptElement>('script[type=module][src*="/assets/index-"]')?.src;return src?new URL(src).pathname:null;};

/** The same as a short name to read out, or null in development. */
export const runningBuild=()=>running()?.match(/index-([\w-]+)\.js$/)?.[1]??null;

/** Asks the server which bundle is current; a query string keeps the offline cache out of it. */
async function latest(){
 try{const html=await (await fetch(`/?version-check=${Date.now()}`,{cache:'no-store',signal:AbortSignal.timeout(15_000)})).text();return html.match(/\/assets\/index-[\w-]+\.js/)?.[0]??null;}catch{return null;}
}

/**
 * Reloading does not always bring the new version: the offline copy can keep serving the old one. Each
 * bundle therefore gets one automatic reload per app start, remembered across the reload; after that only
 * the button reloads. All tried bundles are kept, not just the last, so two servers that disagree about
 * the current version cannot bounce the app between them, and a session stops after MAX_RELOADS even if the
 * server names a new bundle every time. Without storage there is no automatic reload.
 */
const TRIED='splitfairy-update-tried',MAX_RELOADS=3;
const triedBundles=()=>(sessionStorage.getItem(TRIED)??'').split(' ').filter(Boolean);
function alreadyTried(bundle:string){try{const tried=triedBundles();return tried.length>=MAX_RELOADS||tried.includes(bundle);}catch{return true;}}
function rememberTry(bundle:string){try{sessionStorage.setItem(TRIED,[...triedBundles(),bundle].join(' '));return true;}catch{return false;}}

/** Fetches the new offline copy first, so the reload really starts the new version. */
async function fetchUpdate(){
 try{
  const registration=await navigator.serviceWorker?.getRegistration();
  if(registration){
   await registration.update();
   const worker=registration.installing??registration.waiting;
   if(worker)await new Promise<void>(resolve=>{const done=()=>{if(worker.state==='activated'||worker.state==='redundant')resolve();};worker.addEventListener('statechange',done);done();setTimeout(resolve,8000);});
  }
 }catch{/* reload anyway */}
}

export type UpdateCheck='current'|'newer'|'unreachable';
export async function checkForUpdate():Promise<UpdateCheck>{const next=await latest();return !next?'unreachable':next===running()?'current':'newer';}
export const applyUpdate=()=>fetchUpdate().then(()=>location.reload());

/**
 * A home-screen app can stay open for days on an old version, or start from an old offline copy. Check at
 * the start, when it comes back to the front and every half hour; update right away if nothing is open,
 * otherwise offer a button.
 */
export function useAppUpdate(busy:boolean,beforeReload:()=>void){
 const [ready,setReady]=useState(false);
 const busyRef=useRef(busy);busyRef.current=busy;
 const beforeRef=useRef(beforeReload);beforeRef.current=beforeReload;
 // A sign-in link is read once and then cleared from the address, so reloading this start would lose it.
 const [fromLink]=useState(()=>location.pathname==='/login'&&location.hash.length>1);
 useEffect(()=>{
  const current=running();if(!current)return;
  let newer:string|null=null,applying=false;
  // Never reload under someone's fingers: an open sheet, a half-typed field, an unsaved form, feedback that could not be sent or a token that is shown only once waits for the button.
  const inUse=()=>busyRef.current||!!feedbackDraft()?.text.trim()||!!document.querySelector('[role=dialog],[data-unsaved],.token-fresh')||document.activeElement instanceof HTMLInputElement||document.activeElement instanceof HTMLTextAreaElement;
  const check=async(atStart=false)=>{
   if(document.visibilityState!=='visible')return;
   if(!newer){const next=await latest();if(next&&next!==current)newer=next;}
   if(!newer||applying)return;
   if(inUse()||(atStart&&fromLink)||alreadyTried(newer)){setReady(true);return;}
   applying=true;
   // The download can take seconds; someone may have started something meanwhile, and may already have
   // left the field they typed in.
   let typed=false;const onInput=()=>{typed=true;};
   document.addEventListener('input',onInput,true);
   await fetchUpdate();
   document.removeEventListener('input',onInput,true);
   if(typed||inUse()||!rememberTry(newer)){applying=false;setReady(true);return;}
   beforeRef.current();
   location.reload();
  };
  const onVisible=()=>void check();
  document.addEventListener('visibilitychange',onVisible);
  const timer=setInterval(onVisible,30*60_000);
  void check(true);
  return()=>{document.removeEventListener('visibilitychange',onVisible);clearInterval(timer);};
 },[]);
 return ready;
}

export function UpdateBanner(){
 const [busy,setBusy]=useState(false);
 return <div className="update-banner" role="status"><RefreshCw size={16} aria-hidden="true"/><span>{t.updateReady}</span><button type="button" className="text-button" disabled={busy} onClick={()=>{setBusy(true);void applyUpdate();}}>{busy?t.updating:t.updateNow}</button></div>;
}
