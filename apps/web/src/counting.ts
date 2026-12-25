import {STATISTICS_LIMITS,countOne,dayReport,isPage,monitoringPaths,readCounted,startStep,type AppFunction,type Counted} from '../../../packages/domain/src/monitoring.js';
import type {Screen} from '../../../packages/domain/src/reports.js';
import {today} from './format.js';
import {getLanguage} from './language.js';
import {deviceKind,deviceOf} from './trace.js';

/**
 * How the app is used, counted on this device after a yes (docs/architecture/decisions/018-feedback-and-monitoring.md). What is
 * kept here is also what says yes: without it nothing is counted, so deleting it ends the counting in every tab. Nothing here may
 * fail or make anyone wait: without storage nothing is counted.
 */
const KEY='splitfairy-statistics';
/** Finished days that wait for a connection. Fewer than an account may send in a day; the oldest go first. */
const WAITING=STATISTICS_LIMITS.perDay-3;
type Kept={owner:string;day:string;now:Counted;done:Counted[]};
const used=(counted:Counted)=>Object.values(counted).some(part=>Object.keys(part).length>0);
/** Whatever is broken in it counts as nothing. */
function read():Kept|null{
 try{
  const {owner,day,now,done}=JSON.parse(localStorage.getItem(KEY)!) as Record<keyof Kept,unknown>;
  return typeof owner==='string'&&owner&&typeof day==='string'&&/^\d{4}-\d\d-\d\d$/.test(day)?{owner,day,now:readCounted(now),done:(Array.isArray(done)?done:[]).map(readCounted).filter(used)}:null;
 }catch{return null;}
}
const write=(kept:Kept)=>localStorage.setItem(KEY,JSON.stringify(kept));
const forget=()=>{try{localStorage.removeItem(KEY);}catch{/* nothing is kept then */}};
/** With a new day the last one is finished. A clock that goes back finishes none, or a journey west would make one day two. */
function turned(kept:Kept):Kept{
 const day=today();
 return kept.day<day?{...kept,day,now:readCounted(null),done:[...kept.done,kept.now].filter(used).slice(-WAITING)}:{...kept,day};
}

let account='';
/** Whose device this is now, or nobody's. What somebody else counted is deleted. */
export function countFor(owner:string){account=owner;if(read()?.owner!==owner)forget();}
/** The answer of the account, as the server has just said it. */
export function allowCounting(owner:string,yes:boolean){
 if(!yes)forget();
 else if(read()?.owner!==owner)try{write({owner,day:today(),now:readCounted(null),done:[]});}catch{/* not counted here */}
}
export const counting=()=>!!account&&read()?.owner===account;
function count<K extends keyof Counted>(part:K,name:keyof Counted[K]){
 try{const kept=read();if(!kept||kept.owner!==account)return;const next=turned(kept);write({...next,now:countOne(next.now,part,name)});}catch{/* not counted */}
}
/** Until the first page is there. A start that nobody watched, or that waited for somebody to sign in, has no time. */
let starting=typeof document!=='undefined'&&document.visibilityState==='visible';
if(starting)document.addEventListener('visibilitychange',()=>{starting=false;},{once:true});
/** A page or a form was opened. */
export function countPage(screen:Screen){
 const first=starting;starting=false;
 if(!isPage(screen))return;
 const step=first?startStep(performance.now()):null;
 if(step)count('starts',step);
 count('pages',screen);
}
/** The changes that are counted already: one that is sent again is the same one. */
const changes=new Set<string>();
/** Something was finished, not only tried. */
export function countFunction(name:AppFunction|null,change?:string){
 if(!name||change&&changes.has(change))return;
 if(change)changes.add(change);
 count('functions',name);
}

/**
 * Sends the finished days. Each is deleted here before it leaves, so an answer that is lost cannot count it twice. It is put back only when the server says that it took nothing. Only one tab
 * sends at a time. Signed in, because the server checks the yes. Not with `request` in api.ts: feedback would say that it was sent.
 */
export async function sendDays(owner:string,refused:()=>void){
 const send=async()=>{for(;;){
  const kept=read();if(!navigator.onLine||kept?.owner!==owner)return;
  const next=turned(kept),{userAgent,maxTouchPoints}=navigator;
  // A window outside the limits: another time.
  const day=next.done[0]&&dayReport(next.done[0],{width:innerWidth,height:innerHeight,ratio:devicePixelRatio,device:deviceKind(userAgent,maxTouchPoints),...deviceOf(userAgent,maxTouchPoints),language:getLanguage()});
  if(!day)return;
  write({...next,done:next.done.slice(1)});
  const {ok,status}=await fetch(`/api/v1${monitoringPaths.sendDay}`,{method:'POST',headers:{'Content-Type':'application/json','X-Splitfairy-Account':owner},body:JSON.stringify(day),credentials:'same-origin',referrerPolicy:'no-referrer',keepalive:true,signal:AbortSignal.timeout(10_000)});
  // The yes was taken back on another device.
  if(status===403){if(read()?.owner===owner)forget();refused();}
  // Not taken, so it can wait, unless the device belongs to somebody else by now.
  if(status===429||status===503){const later=read();if(later?.owner===owner)write({...later,done:[next.done[0],...later.done].slice(-WAITING)});}
  if(!ok)return;
 }};
 try{await(navigator.locks?navigator.locks.request(KEY,{ifAvailable:true},lock=>lock?send():undefined):send());}catch{/* this day is not counted */}
}
