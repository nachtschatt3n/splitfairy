import {errorTrace,readTechnical,REPORT_LIMITS,requestTrace,type ErrorTrace,type FeedbackKind,type RequestTrace,type Screen,type Technical} from '../../../packages/domain/src/reports.js';
import type {CrashKind,DeviceKind} from '../../../packages/domain/src/monitoring.js';

/** What a report says about the way to it: the last requests, screens and error classes. Only in memory, and only sent with
 *  feedback (docs/architecture/decisions/018-feedback-and-monitoring.md). */
let build:string|null=null,requests:RequestTrace[]=[],screens:Screen[]=[],errors:ErrorTrace[]=[];
export const nameOf=(error:unknown):unknown=>{try{return (error as {name?:unknown}|null|undefined)?.name;}catch{return undefined;}};
const keep=<T,>(list:T[],max:number,entry:T)=>{list.push(entry);if(list.length>max)list.shift();};

/** `status` is null when no answer came. `path` is without `/api/v1`. */
export function noteRequest(method:string|undefined,path:string,status:number|null,ms:number,id?:string|null){keep(requests,REPORT_LIMITS.requests,requestTrace(method,path,status,ms,id));}
/** The places in the app's own files that a stack names, as `file:line:column`. Its other lines, the message too, are never read. */
export function positions(stack:unknown,origin:string):string[]{
 if(typeof stack!=='string')return [];
 return stack.split('\n').flatMap(line=>{const at=line.lastIndexOf(`${origin}/assets/`);return at<0||!/^\s*at |@$/.test(line.slice(0,at))?[]:line.slice(at+origin.length+8).match(/^[\w-]+\.js:\d+:\d+(?=\)?\s*$)/)??[];});
}
export function placesOf(error:unknown):string[]{
 let stack:unknown;try{stack=(error as {stack?:unknown}|null|undefined)?.stack;}catch{/* a stack that throws has no positions */}
 return positions(stack,globalThis.location?.origin??'');
}
export function noteError(error:unknown){keep(errors,REPORT_LIMITS.errors,errorTrace(nameOf(error),placesOf(error)));}
/** Called once at the start, with the name of the running bundle: this file stays free of React, as the offline queue loads it.
 *  It keeps the errors that no crash screen shows, and passes them on to be reported. A refusal that nobody waited for is
 *  `expected`: its request says so already. */
export function watchErrors(expected:(error:unknown)=>boolean,running:string|null,report:(kind:CrashKind,error:unknown)=>void=()=>{}){
 build=running;
 const caught=(kind:CrashKind,error:unknown)=>{if(expected(error))return;noteError(error);report(kind,error);};
 window.addEventListener('error',event=>{if(event.error)caught('error',event.error);});
 window.addEventListener('unhandledrejection',event=>caught('promise',event.reason));
}

/** The page, and the open forms with a name above it. `drawn` is what is being drawn now: a crash in it never gets as far as being shown. */
let page:Screen='other',drawn:Screen|null=null,crashedAt:Screen|null=null,settling=false;
let open:{screen:Screen;closed?:boolean}[]=[];
const shown=()=>open.at(-1)?.screen??page;
const visit=(screen:Screen)=>{if(screens.at(-1)!==screen)keep(screens,REPORT_LIMITS.screens,screen);};
/** One form that replaces another in the same step does not pass through the page below. */
function settle(){if(settling)return;settling=true;queueMicrotask(()=>{settling=false;if(crashedAt)return;open=open.filter(entry=>!entry.closed);drawn=null;visit(shown());});}
export function drawing(screen:Screen){if(!crashedAt)drawn=screen;}
export function showPage(screen:Screen){page=screen;settle();}
/** A form is open until the returned function has run. It leaves a moment later: a crash closes the forms first and is noted after. */
export function enterScreen(screen:Screen){const entry:{screen:Screen;closed?:boolean}={screen};open.push(entry);settle();return()=>{entry.closed=true;settle();};}
/** The crash screen is shown. The report is about what was there before it. */
export function noteCrash(error:unknown){noteError(error);if(crashedAt)return;crashedAt=drawn??shown();visit(crashedAt);visit('crash');}

type Device=Pick<Technical,'browser'|'system'>;
/** Families only. An app on the home screen of an iPhone does not name Safari, and an iPad says it is a Mac. */
export function deviceOf(agent:string,touchPoints=0):Device{
 const is=(pattern:RegExp)=>pattern.test(agent);
 return {browser:is(/OPR\/|Opera/)?'other':is(/Edg(e|A|iOS)?\//)?'edge':is(/SamsungBrowser\//)?'samsung':is(/Firefox\/|FxiOS\//)?'firefox':is(/Chrom(e|ium)\/|CriOS\/|HeadlessChrome\//)?'chrome':is(/AppleWebKit\//)?'safari':'other',
  system:is(/Android/)?'android':is(/iPhone|iPad|iPod/)||is(/Macintosh/)&&touchPoints>1?'ios':is(/Windows/)?'windows':is(/Macintosh/)?'macos':is(/Linux|CrOS/)?'linux':'other'};
}
/** For the statistics. A tablet with Android leaves out "Mobile", and an iPad says it is a Mac. */
export function deviceKind(agent:string,touchPoints=0):DeviceKind{
 if(/iPad/.test(agent)||/Macintosh/.test(agent)&&touchPoints>1||/Android/.test(agent)&&!/Mobile/.test(agent))return 'tablet';
 return /iPhone|iPod|Mobile/.test(agent)?'phone':'computer';
}
/** Where an error was: the screen in front of the person or the one that crashed, and what runs there. Feedback and a crash report say the same. */
export const where=()=>({screen:crashedAt??shown(),build,...deviceOf(navigator.userAgent,navigator.maxTouchPoints)});
/** As an app, or in a tab. */
export const installed=()=>matchMedia('(display-mode: standalone)').matches||(navigator as {standalone?:boolean}).standalone===true;
export const technical=():Technical=>readTechnical({screens,requests,errors,...where(),
 width:innerWidth,height:innerHeight,ratio:devicePixelRatio,installed:installed()});

/** What was typed and not sent yet. Its ID stays with it, so sending again never makes a second report. */
export type Draft={submission:string;kind:FeedbackKind;text:string};
/** The form that is open. `picture` is null when none could be made, and undefined where none is offered. */
export type Asked={submission:string;owner:string;technical:Technical;picture:Blob|null|undefined};
let owner='',asked:Asked|null=null,draft:Draft|null=null,preparing=false;
const listeners=new Set<()=>void>();
const ask=(next:Asked|null)=>{asked=next;for(const listener of listeners)listener();};
export const onFeedback=(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);};};
export const askedFeedback=()=>asked;
export const closeFeedback=()=>ask(null);
export const feedbackDraft=()=>draft;
export const keepDraft=(next:Draft|null)=>{draft=next;};
/** Nothing of one person may be in the report of the next. When a session ends, what was typed stays to be copied. */
export function traceOwner(id:string){
 if(!id||id===owner)return;
 const changed=!!owner;owner=id;
 if(!changed)return;
 requests=[];screens=[];errors=[];draft=null;ask(null);
}
export const hasOwner=()=>!!owner;
const makePicture=async()=>(await import('./picture.js')).takePicture();
const later=(ms:number)=>new Promise<null>(done=>setTimeout(()=>done(null),ms));
/** Opens the form above whatever is there, after its picture was taken. `from` says that it is being made when that takes a moment. */
export async function openFeedback(from:HTMLElement|null=null){
 if(preparing||asked)return;
 preparing=true;
 // Safari gives a button no focus when it is tapped, and the form returns the focus to where it was.
 from?.focus({preventScroll:true});
 // As it was when the button was pressed.
 const about=technical(),by=owner,offered=!crashedAt&&page!=='account'&&page!=='reports',wait=setTimeout(()=>from?.setAttribute('aria-busy','true'),300);
 let picture:Blob|null|undefined;
 if(offered)picture=await Promise.race([makePicture().catch(()=>null),later(REPORT_LIMITS.pictureWaitMs)]);
 clearTimeout(wait);from?.removeAttribute('aria-busy');preparing=false;
 if(by!==owner)return;
 ask({submission:draft?.submission??crypto.randomUUID(),owner:by,technical:about,picture});
}
