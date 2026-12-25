import {useEffect,useLayoutEffect,useId,useRef,useState,type ReactNode} from 'react';
import {Info,MessageSquareText,Trash2,X} from 'lucide-react';
import type {Command,Expense,PairAnswer} from '../../../packages/domain/src/model.js';
import type {Screen} from '../../../packages/domain/src/reports.js';
import {number} from './format.js';
import {drawing,enterScreen,openFeedback} from './trace.js';
import {t} from './i18n/common.js';
export {AmountRead,cents} from './amount.js';
export {dateTime,fmt,fmtTime,getDisplay,list,money,number,setDisplay,weekday,type DisplaySettings} from './format.js';
/** The traveller's local calendar day (UTC would be yesterday just after midnight in Europe). */
export const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
export const uid=()=>crypto.randomUUID();
/** `quiet` skips the "Saved." note, for small taps like ticking an item. `onFailure` gets the reason when the change was sent but not saved. `notDuplicateOf` are the similar expenses this one was said to be a payment beside. */
export type SaveOptions={quiet?:boolean;mutationId?:string;requireSuccess?:boolean;onFailure?:(error:unknown)=>void;notDuplicateOf?:Command['notDuplicateOf']};
export type Save=(entity:Command['entity'],value:any,old?:{version:number},opts?:SaveOptions)=>Promise<boolean>;
/** Answers whether two expenses, as they were shown, are one payment. Throws when the answer was neither sent nor kept. */
export type Resolve=(answer:PairAnswer,kept:Expense,other:Expense,opts:{mutationId:string;notes?:string})=>Promise<boolean>;
export type Remove=(entity:Command['entity'],old:{id:string;version:number})=>Promise<boolean>;
/** The split sparkle: two identical halves of a four-point star. Drawn in currentColor so it follows the theme. */
export function LogoMark({size=24}:{size?:number}){return <svg viewBox="0 0 256 256" width={size} height={size} aria-hidden="true" className="logo-mark"><path fill="currentColor" d="M117 5Q129 49 157 77L77 157Q49 129 5 117Q93 93 117 5ZM179 99Q207 127 251 139Q163 163 139 251Q127 207 99 179Z"/></svg>;}
export function Logo(){return <span className="brand"><span className="brand-mark"><LogoMark/></span><span>split<span className="brand-light">fairy</span></span></span>}
export function Button({children,onClick,kind='primary',type='button',disabled=false,busy=false,label}: {children:ReactNode;onClick?:()=>void;kind?:'primary'|'secondary'|'ghost'|'danger'|'delete';type?:'button'|'submit';disabled?:boolean;/** Works on what was asked. Unlike a disabled button it keeps the focus. */busy?:boolean;label?:string}){return <button className={`btn btn-${kind}`} onClick={onClick} type={type} disabled={disabled} aria-busy={busy||undefined} aria-label={label}>{kind==='delete'&&<Trash2 size={16} aria-hidden="true"/>}{children}</button>}
export function Notice({children}: {children:ReactNode}){return <div className="notice"><Info size={16}/>{children}</div>}
export function Empty({icon,heading,body,action}: {icon:ReactNode;heading:string;body:string;action?:ReactNode}){return <div className="empty"><div className="empty-icon">{icon}</div><h3>{heading}</h3><p>{body}</p>{action}</div>}
/** The page is empty and waits for its reload. Nothing may draw on it or step back in history, which would stop the reload and leave it empty. */
export let leaving=false;
/** Clears the page first, because on a bad connection the reload can take a while. */
export function leave(){leaving=true;document.body.replaceChildren();location.reload();}
/** While a closed sheet steps back in history, new URLs wait for it, so the step back cannot undo them. */
let backInFlight=false;const afterBack:(()=>void)[]=[];
/** New URLs that wait for that step. While there are any, the place where it lands is out of date. */
let waitingRoutes=0;
function stepBack(){
 backInFlight=true;
 window.addEventListener('popstate',()=>{backInFlight=false;const runs=afterBack.splice(0);waitingRoutes=0;for(const run of runs)run();},{once:true});
 history.back();
}
/** Runs a history change now, or right after a sheet's step back has landed. */
function whenHistorySettled(run:()=>void){if(backInFlight)afterBack.push(run);else run();}
export const routeWaits=()=>waitingRoutes>0;
/** The same for a new URL. The landing clears the count before anything runs, so a history change the browser refuses cannot leave it standing. */
export function whenRouteSettled(run:()=>void){if(backInFlight)waitingRoutes++;whenHistorySettled(run);}
/** Sheets that just closed and will step back unless a sheet re-mounts or takes over their entry. */
const pendingBack=new Map<string,{cancelled:boolean}>();
/**
 * While a sheet or dialog is open it has its own history entry, so the browser's back button closes it
 * instead of leaving the page. Closing it in the app removes the entry again. Safe with React's
 * double-run effects in development: a remount cancels the pending "back".
 */
export function useBackToClose(onClose:()=>void){
 const id=useId(),close=useRef(onClose);close.current=onClose;
 // Capture the opener before React focuses any autoFocus field during commit.
 const [opener]=useState(()=>document.activeElement);
 useLayoutEffect(()=>{
  const dialog=Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).at(-1);
  if(!dialog)return;
  const active=()=>Array.from(document.querySelectorAll('[role="dialog"]')).at(-1)===dialog;
  const controls=()=>Array.from(dialog.querySelectorAll<HTMLElement>('a[href],button,input,textarea,select,summary,[tabindex]'))
   .filter(el=>el.tabIndex>=0&&!el.matches(':disabled')&&el.getClientRects().length);
  const contain=()=>{if(active()&&!dialog.contains(document.activeElement))controls()[0]?.focus();};
  const keydown=(event:KeyboardEvent)=>{
   if(!active()||event.defaultPrevented)return;
   if(event.key==='Escape'){event.preventDefault();close.current();return;}
   if(event.key!=='Tab')return;
   const items=controls(),first=items[0],last=items.at(-1);
   if(!dialog.contains(document.activeElement)||document.activeElement===(event.shiftKey?first:last)){
    event.preventDefault();(event.shiftKey?last:first)?.focus();
   }
  };
  contain();
  document.addEventListener('keydown',keydown);
  document.addEventListener('focusin',contain);
  return ()=>{
   document.removeEventListener('keydown',keydown);
   document.removeEventListener('focusin',contain);
   if(opener instanceof HTMLElement&&opener.isConnected)opener.focus({preventScroll:true});
  };
 },[opener]);
 useEffect(()=>{
  const pending=pendingBack.get(id);
  const closing=[...pendingBack.keys()].find(other=>other!==id&&history.state?.sheet===other);
  if(pending!==undefined){pending.cancelled=true;pendingBack.delete(id);}
  // A sheet that replaces one just closed (e.g. "Add new" → "Add stay") takes over its history entry.
  else if(closing!==undefined){pendingBack.get(closing)!.cancelled=true;pendingBack.delete(closing);history.replaceState({...(history.state??{}),sheet:id},'');}
  // Opened while a closed sheet is still stepping back: that step must not close this one, so its entry comes after it.
  let open=true;
  whenHistorySettled(()=>{if(open&&!leaving&&history.state?.sheet!==id)history.pushState({...(history.state??{}),sheet:id},'');});
  const onPop=()=>{if(history.state?.sheet!==id)close.current();};
  window.addEventListener('popstate',onPop);
  // React re-mounts within the same commit, so a microtask is late enough to tell a close from a re-mount.
  return()=>{open=false;window.removeEventListener('popstate',onPop);const job={cancelled:false};pendingBack.set(id,job);queueMicrotask(()=>{if(job.cancelled)return;pendingBack.delete(id);if(!leaving&&history.state?.sheet===id)stepBack();});};
 },[id]);
}
/** Names an open form for a report, so that it says where somebody was. With null the report names what is below. */
export function useScreen(screen:Screen|null){
 if(screen)drawing(screen);
 useEffect(()=>screen?enterScreen(screen):undefined,[screen]);
}
/** For dialogs that are not a Sheet: back closes them too. */
export function BackToClose({onClose,screen}:{onClose:()=>void;screen:Screen}){useBackToClose(onClose);useScreen(screen);return null;}
/** Opens the feedback form above what is there. In a dialog it stands before the close button but follows it in the code, so the focus still starts on closing. */
export function FeedbackButton({subtle=false}:{subtle?:boolean}){return <button type="button" className={subtle?'icon-button subtle feedback-button':'icon-button feedback-button'} onClick={event=>void openFeedback(event.currentTarget)} aria-label={t.feedback.open} title={t.feedback.open}><MessageSquareText size={20} aria-hidden="true"/></button>;}
/** Dialog that becomes a bottom sheet on phones (see .modal in style.css).
 *  `onDelete` puts a delete button in the header, so it is reachable without scrolling a long form.
 *  `screen` is its name in a report (see useScreen). `feedback` is false only for the feedback form itself. */
export function Sheet({title,eyebrow='Splitfairy',onClose,children,onDelete,deleteLabel=t.delete,screen,feedback=true}:{title:string;eyebrow?:ReactNode;onClose:()=>void;children:ReactNode;onDelete?:()=>void;deleteLabel?:string;screen:Screen|null;feedback?:boolean}){
 const id=useId();useBackToClose(onClose);useScreen(screen);
 return <div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget)onClose();}}><div className="modal" role="dialog" aria-modal="true" aria-labelledby={id}>
  <div className="modal-head"><div><span className="eyebrow">{eyebrow}</span><h2 id={id}>{title}</h2></div><div className="modal-actions">{onDelete&&<button type="button" className="icon-button delete" onClick={onDelete} aria-label={deleteLabel} title={deleteLabel}><Trash2 size={20}/></button>}<button type="button" className="icon-button" onClick={onClose} aria-label={t.close}><X/></button>{feedback&&<FeedbackButton/>}</div></div>
  {children}
 </div></div>;
}
/** Share weights as people think about them; any other stored value shows as custom. */
const WEIGHTS=[[1,'adult'],[.75,'teen'],[.5,'child'],[.25,'smallChild'],[0,'baby']] as const;
export const weightLabel=(w:number)=>{const known=WEIGHTS.find(([v])=>v===w);return known?t.weights[known[1]]:t.weights.share(number(w));};
/** The choices of a share field as [value, label], e.g. ['0.5','Child · 0.5']; another stored value shows as custom. */
export function weightOptions(current=''):[string,string][]{
 const options=WEIGHTS.map(([v,name]):[string,string]=>[String(v),`${t.weights[name]} · ${v?number(v):t.weights.free}`]);
 return !current||options.some(([v])=>v===current)?options:[...options,[current,`${t.weights.custom} · ${number(Number(current))}`]];
}
/** Radio group of trip themes; each tile previews its own colours through data-trip-theme. */
export function ThemePicker({value,onChange,name='theme'}:{value:string;onChange:(v:string)=>void;name?:string}){
 return <fieldset className="theme-picker"><legend>{t.themeLegend}</legend><div className="theme-options">
  {Object.entries(t.themes).map(([id,[label,hint]])=><label key={id} className={value===id?'theme-option checked':'theme-option'} data-trip-theme={id}>
   <input type="radio" name={name} value={id} checked={value===id} onChange={()=>onChange(id)}/>
   <span className="theme-swatch" aria-hidden="true"><i style={{background:'var(--primary)'}}/><i style={{background:'var(--soft)'}}/><i style={{background:'var(--accent)'}}/></span>
   <span className="theme-text"><strong>{label}</strong><small>{hint}</small></span>
  </label>)}
 </div></fieldset>;
}
