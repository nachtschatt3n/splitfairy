import {t as tr,locale} from './i18n.js';
import {useState,type ChangeEvent} from 'react';
import {FileText,Paperclip,Trash2} from 'lucide-react';
import type {Stay,Trip} from '../../../packages/domain/src/model.js';
import {api,fileUrl} from './api.js';

const size=(bytes:number)=>bytes<1024*1024?`${Math.max(1,Math.round(bytes/1024))} KB`:`${(bytes/1024/1024).toLocaleString(locale(),{minimumFractionDigits:1,maximumFractionDigits:1})} MB`;
/** Documents on a stay (booking confirmation, directions): anyone can attach; whoever added one, or an organizer, can remove it. */
export function StayFiles({trip,stay,userId,organizer,onChanged}:{trip:Trip;stay:Stay;userId:string;organizer:boolean;onChanged:()=>Promise<void>}){
 const files=(trip.files??[]).filter(f=>f.stayId===stay.id);
 const [uploading,setUploading]=useState(0),[error,setError]=useState('');
 const pick=async(e:ChangeEvent<HTMLInputElement>)=>{
  const chosen=[...(e.target.files??[])];e.target.value='';if(!chosen.length)return;
  if(!navigator.onLine){setError(tr("Attaching files needs a connection."));return;}
  const tooBig=chosen.find(f=>f.size>10_000_000);if(tooBig){setError(tr('{name} is larger than 10 MB.',{name:tooBig.name}));return;}
  setError('');setUploading(chosen.length);
  try{for(const file of chosen)await api.file(trip.id,stay.id,file);await onChanged();}
  catch(err){setError(err instanceof Error?err.message:tr("The file could not be attached."));}
  finally{setUploading(0);}
 };
 const remove=async(id:string,name:string)=>{if(!window.confirm(tr('Remove {name}?',{name})))return;try{await api.deleteFile(trip.id,id);await onChanged();}catch(err){setError(err instanceof Error?err.message:tr("Could not remove it."));}};
 return <fieldset className="stay-files"><legend>{tr("Files")}</legend>
  {files.length>0&&<ul className="file-list">{files.map(f=><li key={f.id}><a href={fileUrl(trip.id,f.id)} download={f.name}><FileText size={16}/><span><strong>{f.name}</strong><small>{size(f.size)} {tr("· added by")} {f.author}</small></span></a>
   {(organizer||f.authorId===userId)&&<button type="button" className="icon-button subtle" aria-label={tr('Remove {name}',{name:f.name})} onClick={()=>void remove(f.id,f.name)}><Trash2 size={15}/></button>}</li>)}</ul>}
  {uploading?<p className="helper" role="status">{tr(uploading===1?'Attaching {count} file…':'Attaching {count} files…',{count:uploading})}</p>
   :<label className="btn btn-secondary photo-add"><Paperclip size={16}/> {tr("Attach files")}<input type="file" multiple accept="application/pdf,image/png,image/jpeg,image/webp,text/plain,.pdf,.txt" onChange={pick}/></label>}
  {!files.length&&!uploading&&<p className="helper">{tr("Booking confirmation, directions, house rules: PDF, images or text, up to 10 MB each.")}</p>}
  {error&&<p className="form-error" role="alert">{error}</p>}
 </fieldset>;
}
