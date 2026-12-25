import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Copy,Send,Undo2} from 'lucide-react';
import {FEEDBACK_KINDS,REPORT_LIMITS,type FeedbackAnswer,type FeedbackKind} from '../../../packages/domain/src/reports.js';
import {ERRORS} from '../../../packages/domain/src/errors.js';
import {api,ApiError,base64} from './api.js';
import {Button,Sheet} from './common.js';
import {errorText} from './i18n/errors.js';
import {t} from './i18n/feedback.js';
import {copied,TechnicalList} from './reports-admin.js';
import {closeFeedback,feedbackDraft,keepDraft,type Asked} from './trace.js';

const signedOut=(reason:unknown)=>reason instanceof ApiError&&reason.status===401;
/** Feedback to the person who runs this installation. The picture was made before this opened, and is dropped with it. */
export function FeedbackForm({asked}:{asked:Asked}){
 const {submission,owner,technical,picture}=asked;
 // What was typed before the form was closed is still here. The picture is a new one.
 const [kind,setKind]=useState<FeedbackKind>(()=>feedbackDraft()?.kind??'problem'),[text,setText]=useState(()=>feedbackDraft()?.text??''),[withPicture,setWithPicture]=useState(true);
 const [failure,setFailure]=useState<{reason:unknown}|null>(null),[busy,setBusy]=useState(false),[copiedText,setCopiedText]=useState(false),[sent,setSent]=useState<FeedbackAnswer|null>(null);
 const field=useRef<HTMLTextAreaElement>(null),left=REPORT_LIMITS.text-text.length;
 useEffect(()=>{field.current?.focus();},[]);
 useEffect(()=>{if(!sent)keepDraft(text.trim()?{submission,kind,text}:null);},[sent,submission,kind,text]);
 const send=async(e:FormEvent)=>{
  e.preventDefault();if(busy)return;
  if(!text.trim()){setFailure({reason:{code:'FEEDBACK_EMPTY',error:ERRORS.FEEDBACK_EMPTY}});field.current?.focus();return;}
  setBusy(true);setFailure(null);
  try{
   const answer=await api.sendFeedback({submission,kind,text:text.trim(),technical,...(picture&&withPicture?{picture:await base64(picture)}:{})},owner);
   if(feedbackDraft()?.submission===submission)keepDraft(null);
   setSent(answer);
  }catch(reason){setFailure({reason});}
  finally{setBusy(false);}
 };
 if(sent)return <Sent submission={submission} owner={owner} answer={sent}/>;
 const reason=failure?.reason;
 return <Sheet title={t.title} screen={null} feedback={false} onClose={closeFeedback}><form className="form-stack feedback-form" onSubmit={send}>
  <p className="helper">{technical.screens.at(-1)==='crash'?t.crashLead:t.lead}</p>
  <div className="segmented" role="group" aria-label={t.kindLabel}>{FEEDBACK_KINDS.map(k=><button key={k} type="button" className={kind===k?'on':''} aria-pressed={kind===k} onClick={()=>setKind(k)}>{t.kinds[k]}</button>)}</div>
  <label>{t.ask[kind]}<textarea ref={field} value={text} maxLength={REPORT_LIMITS.text} rows={5} aria-describedby={left<=200?'feedback-left':undefined} onChange={e=>{setText(e.target.value);setCopiedText(false);}}/></label>
  {left<=200&&<p className="helper" id="feedback-left">{t.left(left)}</p>}
  {picture===null&&<p className="helper">{t.noPicture}</p>}
  {picture&&<Picture picture={picture} on={withPicture} onChange={setWithPicture}/>}
  <p className="helper">{t.alongHint}</p>
  <details className="advanced"><summary>{t.along}</summary><TechnicalList technical={technical}><dt>{t.fields.account}</dt><dd>{t.account}</dd></TechnicalList></details>
  {reason!==undefined&&<p className="form-error" role="alert">{signedOut(reason)?t.signedOut:reason instanceof Error&&!(reason instanceof ApiError)||reason instanceof ApiError&&reason.status>=500?t.offline:errorText(reason,t.offline)}</p>}
  <div className="feedback-actions"><Button type="submit" busy={busy}><Send size={16} aria-hidden="true"/> {busy?t.sending:t.send}</Button>
   {signedOut(reason)&&<Button kind="secondary" onClick={()=>void copied(text).then(setCopiedText)}><Copy size={16} aria-hidden="true"/> {copiedText?t.copied:t.copyText}</Button>}</div>
 </form></Sheet>;
}

/** The picture as it is sent, with the switch that leaves it out. */
function Picture({picture,on,onChange}:{picture:Blob;on:boolean;onChange:(on:boolean)=>void}){
 const [url,setUrl]=useState(''),[large,setLarge]=useState(false);
 useEffect(()=>{const made=URL.createObjectURL(picture);setUrl(made);return()=>URL.revokeObjectURL(made);},[picture]);
 return <div className="feedback-picture"><label className="check-label"><input type="checkbox" checked={on} onChange={e=>onChange(e.target.checked)}/> {t.picture}</label>
  {on&&url&&<><button type="button" className={large?'large':''} aria-label={large?t.smaller:t.larger} aria-expanded={large} onClick={()=>setLarge(!large)}><img src={url} alt={t.pictureAlt}/></button><p className="helper">{t.pictureHint}</p></>}</div>;
}

function Sent({submission,owner,answer}:{submission:string;owner:string;answer:FeedbackAnswer}){
 const [copy,setCopy]=useState(false),[state,setState]=useState<'sent'|'busy'|'failed'|'gone'>('sent'),told=useRef<HTMLParagraphElement>(null);
 useEffect(()=>{if(state==='sent'||state==='gone')told.current?.focus();},[state]);
 const takeBack=async()=>{
  if(state==='busy'||!window.confirm(t.confirmTakeBack))return;
  setState('busy');
  // Taken back already is what was asked for.
  try{await api.takeBackFeedback(submission,owner);setState('gone');}catch(reason){setState(reason instanceof ApiError&&reason.code==='REPORT_NOT_FOUND'?'gone':'failed');}
 };
 const gone=state==='gone';
 return <Sheet title={gone?t.title:t.thanks} screen={null} feedback={false} onClose={closeFeedback}><div className="form-stack feedback-sent">
  <p ref={told} tabIndex={-1} role="status">{gone?t.gone:t.arrived}</p>
  {gone?<p className="helper">{t.goneHint}</p>:<>
   <div className="feedback-number" role="group" aria-label={t.number}><strong>{answer.number}</strong><button type="button" className="text-button" onClick={()=>void copied(answer.number).then(setCopy)}><Copy size={16} aria-hidden="true"/> {copy?t.copied:t.copyNumber}</button></div>
   {(answer.picture==='full'||answer.picture==='refused')&&<p className="helper">{t.pictures[answer.picture]}</p>}
   {state==='failed'&&<p className="form-error" role="alert">{t.couldNotTakeBack}</p>}</>}
  <div className="feedback-actions"><Button onClick={closeFeedback}>{t.done}</Button>{!gone&&<Button kind="ghost" busy={state==='busy'} onClick={()=>void takeBack()}><Undo2 size={16} aria-hidden="true"/> {t.takeBack}</Button>}</div>
 </div></Sheet>;
}
