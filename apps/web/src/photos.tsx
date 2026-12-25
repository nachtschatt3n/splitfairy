import {errorText,LocalError} from './i18n/errors.js';
import {useEffect,useRef,useState,type ChangeEvent} from 'react';
import {ChevronLeft,ChevronRight,Image as Picture,ImagePlus,Trash2} from 'lucide-react';
import type {Photo,Trip} from '../../../packages/domain/src/model.js';
import {tripPicture} from '../../../packages/domain/src/trip-picture.js';
import {ApiError,photoUrl} from './api.js';
import {Button,Sheet} from './common.js';
import {t} from './i18n/photos.js';

/** What the photo UI may do; the app shell uploads, removes and refreshes the trip. */
/** What photos belong to: a stay, or a plan such as a meal. */
export type Place={id:string;name:string;kind:'stay'|'event'};
export const placeTarget=(place:Place)=>place.kind==='stay'?{stayId:place.id}:{eventId:place.id};
export type PhotoActions={userId:string;organizer:boolean;add:(place:Place,files:File[])=>Promise<void>;remove:(photo:Photo)=>Promise<void>;/** Says something in the app, for when the viewer no longer shows what it is about. */notify:(text:string)=>void;/** Makes it the picture of the trip. Missing for viewers and on an archived trip. */choose?:(photo:Photo)=>Promise<void>;/** Reload the trip after uploads that bypass the offline queue (e.g. stay files). */refresh:()=>Promise<void>};
export const MAX_PHOTOS=12;
export const photosOf=(trip:Trip,placeId:string)=>(trip.photos??[]).filter(p=>(p.stayId??p.eventId)===placeId);
const canRemove=(actions:PhotoActions,photo:Photo)=>actions.organizer||photo.authorId===actions.userId;

/** The stay's first photo as a banner on its card, with how many more there are. */
export function StayCover({trip,place,compact=false,onOpen}:{trip:Trip;place:Place;compact?:boolean;onOpen:(index:number)=>void}){
 const photos=photosOf(trip,place.id);if(!photos.length)return null;
 return <button type="button" className={compact?'stay-cover compact':'stay-cover'} onClick={()=>onOpen(0)} aria-label={t.photosOf(place.name,photos.length)}>
  <img src={photoUrl(trip.id,photos[0].id,true)} alt="" loading="lazy" decoding="async"/>
  {photos.length>1&&<span className="photo-count">+{photos.length-1}</span>}
 </button>;
}

/** Full-size photos of one stay, one at a time. */
export function PhotoViewer({trip,place,start,actions,onClose}:{trip:Trip;place:Place;start:number;actions:PhotoActions;onClose:()=>void}){
 const photos=photosOf(trip,place.id);
 const [index,setIndex]=useState(start),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const i=Math.min(index,photos.length-1),photo=photos[i];
 // The last photo was removed: nothing left to show.
 useEffect(()=>{if(!photo)onClose();},[photo,onClose]);
 const isPicture=!!photo&&tripPicture(trip)?.id===photo.id,chosen=useRef(''),note=useRef<HTMLParagraphElement>(null);
 // The text takes the place of the button that was pressed, so it takes the focus too, which also reads it out.
 useEffect(()=>{if(isPicture&&chosen.current===photo.id)note.current?.focus();chosen.current='';},[isPicture,photo?.id]);
 // What is open now, for an answer that arrives later.
 const open=useRef('');
 useEffect(()=>{open.current=photo?.id??'';return()=>{open.current='';};},[photo?.id]);
 if(!photo)return null;
 const step=(d:number)=>{setError('');setIndex((i+d+photos.length)%photos.length);};
 const choose=async()=>{
  if(busy)return;
  setError('');setBusy(true);chosen.current=photo.id;
  try{await actions.choose!(photo);}
  catch(err){
   chosen.current='';
   const text=`${t.pictureNotChanged} ${errorText(err instanceof ApiError?err:new LocalError('UNREACHABLE'))}`;
   if(open.current===photo.id)setError(text);else actions.notify(text);
  }
  finally{setBusy(false);}
 };
 return <Sheet title={place.name} eyebrow={t.position(i+1,photos.length)} screen="photo" onClose={onClose}>
  <div className="photo-viewer" onKeyDown={e=>{if(e.key==='ArrowLeft')step(-1);if(e.key==='ArrowRight')step(1);}}>
   <img src={photoUrl(trip.id,photo.id)} alt={t.alt(place.name,i+1)}/>
   {photos.length>1&&<div className="photo-nav"><button type="button" className="icon-button" aria-label={t.previous} onClick={()=>step(-1)}><ChevronLeft size={20}/></button><button type="button" className="icon-button" aria-label={t.next} onClick={()=>step(1)}><ChevronRight size={20}/></button></div>}
  </div>
  <p className="helper">{t.addedBy(photo.author)}</p>
  {isPicture?<p className="helper" ref={note} tabIndex={-1}><Picture size={16} aria-hidden="true"/> {t.isPicture}</p>
   :actions.choose&&<Button kind="secondary" busy={busy} onClick={()=>void choose()}><Picture size={16} aria-hidden="true"/> {busy?t.choosing:t.useAsPicture}</Button>}
  {error&&<p className="form-error" role="alert">{error}</p>}
  {canRemove(actions,photo)&&<Button kind="ghost" disabled={busy} onClick={async()=>{if(!window.confirm(t.confirmRemove))return;setBusy(true);try{await actions.remove(photo);}finally{setBusy(false);}}}><Trash2 size={16}/> {t.remove}</Button>}
 </Sheet>;
}

/** Photos inside the stay sheet: thumbnails to open or remove, and a button to add more. */
export function StayPhotos({trip,place,actions,onOpen}:{trip:Trip;place:Place;actions:PhotoActions;onOpen:(index:number)=>void}){
 const photos=photosOf(trip,place.id);
 const [uploading,setUploading]=useState(0),[error,setError]=useState('');
 const pick=async(e:ChangeEvent<HTMLInputElement>)=>{
  const files=[...(e.target.files??[])].slice(0,MAX_PHOTOS-photos.length);e.target.value='';if(!files.length)return;
  setError('');setUploading(files.length);
  try{await actions.add(place,files);}catch(err){setError(errorText(err,t.couldNotAdd));}finally{setUploading(0);}
 };
 return <fieldset className="stay-photos"><legend>{t.legend}</legend>
  {photos.length>0&&<div className="photo-grid">{photos.map((p,n)=><div key={p.id} className="photo-tile">
   <button type="button" onClick={()=>onOpen(n)} aria-label={t.open(n+1)}><img src={photoUrl(trip.id,p.id,true)} alt="" loading="lazy"/></button>
   {canRemove(actions,p)&&<button type="button" className="photo-remove" aria-label={t.removeNumber(n+1)} onClick={async()=>{if(window.confirm(t.confirmRemove))await actions.remove(p);}}><Trash2 size={14}/></button>}
  </div>)}</div>}
  {uploading>0?<p className="helper" role="status">{t.adding(uploading)}</p>
   :photos.length<MAX_PHOTOS&&<label className="btn btn-secondary photo-add"><ImagePlus size={17}/> {photos.length?t.addMore:t.add}<input type="file" accept="image/*" multiple onChange={pick}/></label>}
  {!photos.length&&!uploading&&<p className="helper">{t.hint[place.kind]}</p>}
  {error&&<p className="form-error" role="alert">{error}</p>}
 </fieldset>;
}

/** Shown on a stay without photos, so adding the first ones is one tap away. */
export function AddPhotosButton({place,actions}:{place:Place;actions:PhotoActions}){
 const [uploading,setUploading]=useState(0),[error,setError]=useState('');
 const pick=async(e:ChangeEvent<HTMLInputElement>)=>{
  const files=[...(e.target.files??[])].slice(0,MAX_PHOTOS);e.target.value='';if(!files.length)return;
  setError('');setUploading(files.length);
  try{await actions.add(place,files);}catch(err){setError(errorText(err,t.couldNotAdd));}finally{setUploading(0);}
 };
 return <div className="photo-add-inline">
  {uploading?<span className="helper" role="status">{t.adding(uploading)}</span>
   :<label className="text-button"><ImagePlus size={16}/> {t.addTo(place.name)}<input type="file" accept="image/*" multiple onChange={pick}/></label>}
  {error&&<span className="form-error" role="alert">{error}</span>}
 </div>;
}
