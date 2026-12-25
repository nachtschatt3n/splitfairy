import {errorText} from './i18n/errors.js';
import {useState,type ChangeEvent} from 'react';
import {FileText,Paperclip,Trash2} from 'lucide-react';
import type {Stay,Trip} from '../../../packages/domain/src/model.js';
import {api,fileUrl} from './api.js';
import {countFunction} from './counting.js';
import {localDb} from './offline.js';
import {uploadIds} from './upload-ids.js';
import {t} from './i18n/stayfiles.js';

const size=(bytes:number)=>bytes<1024*1024?t.kilobytes(Math.max(1,Math.round(bytes/1024))):t.megabytes(bytes/1024/1024);
/** Documents on a stay (booking confirmation, directions): anyone can attach; whoever added one, or an organizer, can remove it. */
export function StayFiles({trip,stay,userId,organizer,onChanged}:{trip:Trip;stay:Stay;userId:string;organizer:boolean;onChanged:()=>Promise<void>}){
 const files=(trip.files??[]).filter(f=>f.stayId===stay.id);
 const [uploading,setUploading]=useState(0),[error,setError]=useState('');
 const pick=async(e:ChangeEvent<HTMLInputElement>)=>{
  const chosen=[...(e.target.files??[])];e.target.value='';if(!chosen.length)return;
  if(!navigator.onLine){setError(t.offline);return;}
  const tooBig=chosen.find(f=>f.size>10_000_000);if(tooBig){setError(t.tooBig(tooBig.name));return;}
  setError('');setUploading(chosen.length);
  const db=localDb;
  // The rest is not sent under the name of whoever is signed in by then.
  try{const upload=await uploadIds(`${trip.id} ${stay.id}`,chosen);for(const [i,file] of chosen.entries()){if(db!==localDb)return;await api.file(trip.id,stay.id,file,upload.ids[i]);}upload.arrived();countFunction('fileAdded');await onChanged();}
  catch(err){setError(errorText(err,t.couldNotAttach));}
  finally{setUploading(0);}
 };
 const remove=async(id:string,name:string)=>{if(!window.confirm(t.confirmRemove(name)))return;try{await api.deleteFile(trip.id,id);await onChanged();}catch(err){setError(errorText(err,t.couldNotRemove));}};
 return <fieldset className="stay-files"><legend>{t.legend}</legend>
  {files.length>0&&<ul className="file-list">{files.map(f=><li key={f.id}><a href={fileUrl(trip.id,f.id)} download={f.name}><FileText size={16}/><span><strong>{f.name}</strong><small>{t.details(size(f.size),f.author)}</small></span></a>
   {(organizer||f.authorId===userId)&&<button type="button" className="icon-button subtle" aria-label={t.remove(f.name)} onClick={()=>void remove(f.id,f.name)}><Trash2 size={15}/></button>}</li>)}</ul>}
  {uploading?<p className="helper" role="status">{t.attaching(uploading)}</p>
   :<label className="btn btn-secondary photo-add"><Paperclip size={16}/> {t.attach}<input type="file" multiple accept="application/pdf,image/png,image/jpeg,image/webp,text/plain,.pdf,.txt" onChange={pick}/></label>}
  {!files.length&&!uploading&&<p className="helper">{t.hint}</p>}
  {error&&<p className="form-error" role="alert">{error}</p>}
 </fieldset>;
}
