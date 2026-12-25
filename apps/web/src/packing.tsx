import {preferenceKey,trusted} from './offline.js';
import {useRef,useState,type FormEvent} from 'react';
import {ArrowRight,Bus,Car,Eye,Lock,Luggage,Package,Pencil,Plane,Plus,TrainFront,Trash2,Users} from 'lucide-react';
import type {Gear,Transport,Trip,User} from '../../../packages/domain/src/model.js';
import {Button,Empty,Sheet,type Remove,type Save} from './common.js';
import {useNewItem,useQuickAdd} from './new-item.js';
import {useSettled,useTick,withDone} from './tick.js';
import {t} from './i18n/packing.js';
import {t as common} from './i18n/common.js';

const NONE='__none';
export const TRANSPORT_KINDS:Transport['kind'][]=['car','plane','train','bus','other'];
const KIND_ICON={car:Car,plane:Plane,train:TrainFront,bus:Bus,other:Package};
export function TransportIcon({kind,size=16}:{kind:Transport['kind'];size?:number}){const Icon=KIND_ICON[kind]??Package;return <Icon size={size} aria-hidden="true"/>;}
export const routeOf=(g:Gear)=>g.route?.length?g.route:g.transportId?[g.transportId]:[];
const familyName=(trip:Trip,id:string|null)=>id?trip.families.find(f=>f.id===id)?.name??'':'';

function TransportSheet({trip,transport,save,remove,busy,onClose}:{trip:Trip;transport?:Transport;save:Save;remove:Remove;busy:boolean;onClose:()=>void}){
 const [kind,setKind]=useState<Transport['kind']>(transport?.kind??'car'),[familyId,setFamilyId]=useState(transport?.familyId??''),[note,setNote]=useState(transport?.note??'');
 // Suggest "Linden car" / "Weber plane" until the name is typed by hand.
 const suggest=(k:Transport['kind'],f:string)=>{const family=familyName(trip,f||null).replace(/^./,c=>c.toUpperCase());return family?t.kindOf[k](family):t.kinds[k];};
 const [name,setName]=useState(transport?.name??suggest('car',''));const [typed,setTyped]=useState(!!transport);
 const update=(k:Transport['kind'],f:string)=>{setKind(k);setFamilyId(f);if(!typed)setName(suggest(k,f));};
 const added=useNewItem('transport');
 const loads=transport?(trip.gear??[]).filter(i=>i.transportId===transport.id).length:0;
 return <Sheet title={transport?t.edit(transport.name):t.addTransport} eyebrow={t.howThingsTravel} screen="transport" onClose={onClose}>
  <form className="form-stack" onSubmit={async e=>{e.preventDefault();if(!name.trim())return;const value={name:name.trim(),kind,familyId:familyId||null,note:note.trim()};if(!await (transport?save('transport',{...value,id:transport.id,version:transport.version},transport):added.save(save,value)))return;onClose();}}>
   <div className="form-row"><label>{t.type}<select value={kind} onChange={e=>update(e.target.value as Transport['kind'],familyId)}>{TRANSPORT_KINDS.map(k=><option key={k} value={k}>{t.kinds[k]}</option>)}</select></label>
    <label>{t.whose}<select value={familyId} onChange={e=>update(kind,e.target.value)}><option value="">{t.shared}</option>{trip.families.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label></div>
   <label>{common.name}<input value={name} onChange={e=>{setName(e.target.value);setTyped(true);}} placeholder={t.nameExample} required/></label>
   <label>{t.note}<input value={note} onChange={e=>setNote(e.target.value)} placeholder={kind==='plane'?t.planeNoteExample:t.carNoteExample}/></label>
   <Button type="submit" disabled={busy}>{transport?common.saveChanges:t.add} <ArrowRight size={17}/></Button>
   {transport&&<Button kind="delete" disabled={busy} onClick={async()=>{if(loads&&!window.confirm(t.confirmRemove(loads,transport.name)))return;if(!await remove('transport',transport))return;onClose();}}>{t.remove}</Button>}
  </form>
 </Sheet>;
}

function GearSheet({trip,item:latest,myFamily,save,remove,busy,onClose}:{trip:Trip;item:Gear;myFamily:string|null;save:Save;remove:Remove;busy:boolean;onClose:()=>void}){
 // Saving is checked against the item as it was opened, not against a newer one this form never showed.
 const [item]=useState(latest);
 const [text,setText]=useState(item.text),[quantity,setQuantity]=useState(String(item.quantity)),[familyId,setFamilyId]=useState(item.familyId??''),[route,setRoute]=useState<string[]>(routeOf(item)),[note,setNote]=useState(item.note),[packed,setPacked]=useState(item.packed);
 const [privateItem,setPrivateItem]=useState(item.visibility==='family');
 return <Sheet title={t.itemTitle} eyebrow={t.whoBringsWhat} screen="packingItem" onClose={onClose}>
  <form className="form-stack" onSubmit={async e=>{e.preventDefault();if(!text.trim())return;if(!await save('gear',{...item,text:text.trim(),quantity:Math.min(99,Math.max(1,Math.round(Number(quantity))||1)),familyId:familyId||null,route,transportId:route[0]??null,note:note.trim(),packed,visibility:privateItem&&familyId&&familyId===myFamily?'family':'everyone'},item))return;onClose();}}>
   <label>{t.item}<input value={text} onChange={e=>setText(e.target.value)} autoFocus required/></label>
   <div className="form-row"><label>{t.howMany}<input type="number" min={1} max={99} inputMode="numeric" value={quantity} onChange={e=>setQuantity(e.target.value)}/></label>
    <label>{t.whoBrings}<select value={familyId} onChange={e=>setFamilyId(e.target.value)}><option value="">{t.undecided}</option>{trip.families.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label></div>
   <RouteEditor trip={trip} route={route} onChange={setRoute}/>
   <label>{t.note}<input value={note} onChange={e=>setNote(e.target.value)} placeholder={t.noteExample}/></label>
   {myFamily&&familyId===myFamily&&<label className="check-label"><input type="checkbox" checked={privateItem} onChange={e=>setPrivateItem(e.target.checked)}/> {t.onlyVisibleTo(familyName(trip,myFamily))}</label>}
   <label className="check-label"><input type="checkbox" checked={packed} onChange={e=>setPacked(e.target.checked)}/> {t.packed}</label>
   <Button type="submit" disabled={busy}>{common.saveChanges} <ArrowRight size={17}/></Button>
   <Button kind="delete" disabled={busy} onClick={async()=>{if(!await remove('gear',item))return;onClose();}}>{t.deleteItem}</Button>
  </form>
 </Sheet>;
}

/** An ordered list of cars and flights an item travels in, for example the Linden plane, then the Rowan car. */
function RouteEditor({trip,route,onChange}:{trip:Trip;route:string[];onChange:(r:string[])=>void}){
 const transport=trip.transport??[];
 if(!transport.length)return null;
 const free=transport.filter(v=>!route.includes(v.id));
 return <fieldset className="route-editor"><legend>{t.travelsIn}</legend>
  {route.map((id,i)=><div className="route-leg" key={`${id}-${i}`}>
   <span className="route-step" aria-hidden="true">{i+1}</span>
   <select aria-label={t.vehicle(i+1)} value={id} onChange={e=>onChange(route.map((x,n)=>n===i?e.target.value:x))}>{transport.filter(v=>v.id===id||!route.includes(v.id)).map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select>
   <button type="button" className="icon-button subtle" aria-label={t.removeVehicle(i+1)} onClick={()=>onChange(route.filter((_,n)=>n!==i))}>×</button>
  </div>)}
  {free.length>0&&<button type="button" className="text-button" onClick={()=>onChange([...route,free[0].id])}>{route.length?t.addVehicle:t.addTransport}</button>}
  {route.length>1&&<p className="helper">{t.routeHint}</p>}
 </fieldset>;
}


/** "2x towels", "towels x2" or "2 × towels": a quantity typed with the item. */
export function parseQuick(input:string){
 const typed=input.trim();
 const lead=/^(\d{1,2})\s*[x×]\s*(.+)$/i.exec(typed)??/^(\d{1,2})\s+(.+)$/.exec(typed),trail=/^(.+?)\s*[x×]\s*(\d{1,2})$/i.exec(typed);
 if(lead&&Number(lead[1])>=1)return {text:lead[2].trim(),quantity:Math.min(99,Number(lead[1]))};
 if(trail&&Number(trail[2])>=1)return {text:trail[1].trim(),quantity:Math.min(99,Number(trail[2]))};
 return {text:typed,quantity:1};
}
type Defaults={who:string;only:boolean;via:string};

/** One packing row: tick it, tap the name to rename in place, delete or open everything from there. */
function PackRow({trip,item,myFamily,groupBy,save,remove,onMore}:{trip:Trip;item:Gear;myFamily:string|null;groupBy:'family'|'transport';save:Save;remove:Remove;onMore:()=>void}){
 const [editing,setEditing]=useState(false),[draft,setDraft]=useState(''),[opened,setOpened]=useState(item);
 const vehicles=routeOf(item).map(id=>(trip.transport??[]).find(v=>v.id===id)?.name).filter(Boolean).join(' → ');
 const meta=[groupBy==='transport'?familyName(trip,item.familyId)||t.nobodyYet:'',vehicles,item.note].filter(Boolean).join(' · ');
 const tick=useTick(item,item.packed,(from,packed)=>({...from,packed}),(next,from)=>save('gear',next,from,{quiet:true}));
 const commit=async()=>{const next=parseQuick(draft);setEditing(false);if(next.text&&(next.text!==opened.text||next.quantity!==opened.quantity))if(!await save('gear',{...opened,text:next.text,quantity:next.quantity},opened))setEditing(true);};
 if(editing)return <div className="pack-row editing">
  <input aria-label={t.rename(item.text)} value={draft} autoFocus onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void commit();}if(e.key==='Escape')setEditing(false);}} onBlur={e=>{if(!e.currentTarget.parentElement?.contains(e.relatedTarget as Node))void commit();}}/>
  {/* Pressing these must not blur the field first (Safari), or the rename would save and close before the tap lands. */}
  <button type="button" className="icon-button subtle" aria-label={t.delete(item.text)} onPointerDown={e=>e.preventDefault()} onClick={()=>{setEditing(false);void remove('gear',opened);}}><Trash2 size={16}/></button>
  <button type="button" className="text-button" onPointerDown={e=>e.preventDefault()} onClick={()=>{setEditing(false);onMore();}}>{t.more}</button>
 </div>;
 return <div className={`pack-row${tick.className}`}>
  <label className="pack-check"><input type="checkbox" aria-label={t.packedItem(item.text)} checked={tick.checked} onChange={tick.toggle}/></label>
  <button type="button" className={tick.checked?'pack-name done':'pack-name'} onClick={()=>{setOpened(item);setDraft(`${item.quantity>1?`${item.quantity}x `:''}${item.text}`);setEditing(true);}} aria-label={t.rename(item.text)}>
   <span>{item.quantity>1?`${item.quantity} × `:''}{item.text}{item.visibility==='family'&&<Lock size={13} className="pack-lock" aria-label={t.familyOnly}/>}</span>
   {meta&&<small>{meta}</small>}
  </button>
  {!item.familyId&&myFamily&&<button type="button" className="text-button claim" onClick={()=>void save('gear',{...item,familyId:myFamily},item)}>{t.weBring}</button>}
  <button type="button" className="icon-button subtle" aria-label={t.edit(item.text)} onClick={onMore}><Pencil size={15}/></button>
 </div>;
}

export function Packing({trip,user,save,remove,busy}:{trip:Trip;user:User|null|undefined;save:Save;remove:Remove;busy:boolean}){
 const settled=useSettled();
 const gear=trip.gear??[],transport=trip.transport??[];
 // The signed-in person's family, when their login is linked to a person on the trip.
 const myFamily=trip.people.find(p=>p.email&&p.email===user?.email)?.familyId??null;
 // The quick-add choices stick (per trip, on this device), so adding many items is just typing and Enter.
 const [defaults,setDefaults]=useState<Defaults>(()=>{try{const saved=trusted()&&JSON.parse(localStorage.getItem(preferenceKey('pack',trip.id))??'null');if(saved)return saved;}catch{/* ignore */}return {who:myFamily??'',only:false,via:''};});
 const choose=(patch:Partial<Defaults>)=>setDefaults(d=>{const next={...d,...patch};try{if(trusted())localStorage.setItem(preferenceKey('pack',trip.id),JSON.stringify(next));}catch{/* private mode */}return next;});
 const who=trip.families.some(f=>f.id===defaults.who)?defaults.who:'',via=transport.some(v=>v.id===defaults.via)?defaults.via:'';
 const canBePrivate=!!myFamily&&who===myFamily,only=defaults.only&&canBePrivate;
 const {text,setText,add:addItem}=useQuickAdd('gear',gear),[filter,setFilter]=useState('all'),[groupBy,setGroupBy]=useState<'family'|'transport'>('family');
 const [editing,setEditing]=useState<Gear|null>(null),[transportSheet,setTransportSheet]=useState<{transport?:Transport}|null>(null);
 const input=useRef<HTMLInputElement>(null);
 // Clear first: typing the next item while this one saves must not be wiped. Focus stays for the next one.
 const add=async(e:FormEvent)=>{e.preventDefault();const {text:value,quantity}=parseQuick(text);if(!value)return;input.current?.focus();
  await addItem(save,{text:value,quantity,familyId:who||null,route:via?[via]:[],transportId:via||null,note:'',packed:false,visibility:only?'family':'everyone'});};
 const inGroup=(i:Gear,id:string|null)=>groupBy==='family'?(i.familyId??null)===id:id===null?!routeOf(i).length:routeOf(i).includes(id);
 const buckets=groupBy==='family'?[...trip.families.map(f=>({id:f.id as string|null,name:f.name,kind:undefined as Transport['kind']|undefined})),{id:null,name:t.notDecidedYet,kind:undefined}]
  :[...transport.map(v=>({id:v.id as string|null,name:v.name,kind:v.kind as Transport['kind']|undefined})),{id:null,name:t.noTransportYet,kind:undefined}];
 const groups=buckets.map(g=>({...g,items:gear.filter(i=>inGroup(i,g.id)).sort((a,b)=>a.text.localeCompare(b.text))}))
  .filter(g=>g.items.length&&(filter==='all'||(filter===NONE?g.id===null:g.id===filter)));
 const options=[['all',t.everything],...buckets.filter(b=>b.id&&gear.some(i=>inGroup(i,b.id))).map(b=>[b.id!,b.name]),...(gear.some(i=>inGroup(i,null))?[[NONE,buckets.at(-1)!.name]]:[])];
 const packed=gear.filter(i=>i.packed).length;
 return <>
  <section className="card packing" aria-label={t.listLabel}>
   <div className="pack-head"><div><h2 className="sr-only">{t.title}</h2>{gear.length>0&&<small>{t.progress(packed,gear.length)}{gear.some(i=>!i.familyId)?` · ${t.notDecided(gear.filter(i=>!i.familyId).length)}`:''}</small>}</div>
    {gear.length>0&&<div className="progress" role="img" aria-label={t.progress(packed,gear.length)}><div style={{width:`${Math.round(packed/gear.length*100)}%`}}/></div>}</div>
   <div className="transport-strip" aria-label={t.howThingsTravel}>
    <div className="transport-list">
     {transport.map(v=>{const count=gear.filter(i=>routeOf(i).includes(v.id)).length;return <button key={v.id} type="button" className="transport-chip" onClick={()=>setTransportSheet({transport:v})} aria-label={t.edit(v.name)}><TransportIcon kind={v.kind}/><span>{v.name}</span><small>{count}</small></button>;})}
     <button type="button" className="transport-chip add" onClick={()=>setTransportSheet({})}><Plus size={16}/><span>{t.addTransportShort}</span></button>
    </div>
   </div>
   <form className="quick-add" onSubmit={add}>
    <div className="qa-main"><input ref={input} aria-label={t.addLabel} value={text} onChange={e=>setText(e.target.value)} placeholder={t.addExample} enterKeyHint="done"/>
     <button type="submit" className="qa-submit" aria-label={t.addItem} disabled={!text.trim()}><Plus size={20}/></button></div>
    <div className="qa-options">
     <label className="qa-pill"><Users size={14} aria-hidden="true"/><span className="sr-only">{t.whoBrings}</span><select aria-label={t.whoBrings} value={who} onChange={e=>choose({who:e.target.value})}><option value="">{t.nobodyYet}</option>{trip.families.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
     {canBePrivate&&<button type="button" className={only?'qa-pill on':'qa-pill'} aria-pressed={only} onClick={()=>choose({only:!defaults.only})}>{only?<Lock size={14}/>:<Eye size={14}/>} {only?t.onlyUs:t.everyone}</button>}
     {transport.length>0&&<label className="qa-pill"><Luggage size={14} aria-hidden="true"/><select aria-label={t.travelsIn} value={via} onChange={e=>choose({via:e.target.value})}><option value="">{t.noVehicle}</option>{transport.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></label>}
    </div>
   </form>
   {gear.length>0&&<div className="pack-controls">
    <div className="segmented" role="group" aria-label={t.groupBy}>{([['family',t.byFamily],['transport',t.byTransport]] as const).map(([k,l])=><button key={k} type="button" className={groupBy===k?'on':''} aria-pressed={groupBy===k} onClick={()=>{setGroupBy(k);setFilter('all');}}>{l}</button>)}</div>
    {options.length>2&&<label className="qa-pill"><span className="sr-only">{t.show}</span><select aria-label={t.show} value={filter} onChange={e=>setFilter(e.target.value)}>{options.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>}
   </div>}
   {groups.map(g=><div className="shop-group" key={g.id??'none'}>
    <h3>{g.kind&&<TransportIcon kind={g.kind} size={14}/>} {g.name} <small>{g.items.filter(i=>i.packed).length}/{g.items.length}</small></h3>
    {withDone(g.items,i=>settled(i.id,i.packed),t.packed,i=><PackRow key={i.id} trip={trip} item={i} myFamily={myFamily} groupBy={groupBy} save={save} remove={remove} onMore={()=>setEditing(i)}/>)}
   </div>)}
   {!gear.length&&<Empty icon={<Luggage/>} heading={t.empty} body={t.emptyHint}/>}
  </section>
  {editing&&<GearSheet key={editing.id} trip={trip} item={gear.find(i=>i.id===editing.id)??editing} myFamily={myFamily} save={save} remove={remove} busy={busy} onClose={()=>setEditing(null)}/>}
  {transportSheet&&<TransportSheet key={transportSheet.transport?.id??'new'} trip={trip} transport={transportSheet.transport} save={save} remove={remove} busy={busy} onClose={()=>setTransportSheet(null)}/>}
 </>;
}
