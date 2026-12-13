import {t,locale} from './i18n.js';
import {preferenceKey,trusted} from './offline.js';
import {useRef,useState,type FormEvent,type ReactNode} from 'react';
import {ArrowRight,CalendarDays,ChevronDown,Pencil,Plus,ShoppingBasket,ShoppingCart,Users} from 'lucide-react';
import type {Shopping,Trip} from '../../../packages/domain/src/model.js';
import {Button,Empty,Sheet,fmt,uid,type Remove,type Save} from './common.js';
import {useSettled,useTick,withDone} from './tick.js';

/** A meal as a dropdown choice, short enough for a phone: "Sardine dinner at… · Sat 03.10.26". */
const mealLabel=(e:{title:string;date:string})=>`${e.title.length>20?`${e.title.slice(0,19).trimEnd()}…`:e.title} · ${fmt(e.date)}`;
/** Meals and activities that can have a shopping list (restaurants have none), in date order. */
export const shoppable=(trip:Trip)=>trip.events.filter(e=>e.kind!=='restaurant').sort((a,b)=>a.date.localeCompare(b.date));

export function ShoppingSheet({trip,item,save,remove,busy,onClose}:{trip:Trip;item:Shopping;save:Save;remove:Remove;busy:boolean;onClose:()=>void}){
 const [text,setText]=useState(item.text),[eventId,setEventId]=useState(item.eventId??''),[buyerId,setBuyerId]=useState(item.buyerId??''),[done,setDone]=useState(item.done);
 // Restaurants have no shopping list.
 const events=shoppable(trip);
 return <Sheet title={t('Shopping item')} eyebrow={t('The shared list')} onClose={onClose}>
  <form className="form-stack" onSubmit={async e=>{e.preventDefault();if(!text.trim())return;if(!await save('shopping',{...item,text:text.trim(),eventId:eventId||null,buyerId:buyerId||null,done},item))return;onClose();}}>
   <label>{t('Item')}<input value={text} onChange={e=>setText(e.target.value)} autoFocus required/></label>
   <label>{t('For')}<select value={eventId} onChange={e=>setEventId(e.target.value)}><option value="">{t('General shopping')}</option>{events.map(e=><option key={e.id} value={e.id}>{mealLabel(e)}</option>)}</select></label>
   <BuyerSelect trip={trip} value={buyerId} onChange={setBuyerId}/>
   <label className="check-label"><input type="checkbox" checked={done} onChange={e=>setDone(e.target.checked)}/> {t('Already bought')}</label>
   <Button type="submit" disabled={busy}>{t('Save changes')} <ArrowRight size={17}/></Button>
   <Button kind="delete" disabled={busy} onClick={async()=>{if(!await remove('shopping',item))return;onClose();}}>{t('Delete item')}</Button>
  </form>
 </Sheet>;
}

/** Who buys it: a family, or everyone (anyone can pick it up). */
function BuyerSelect({trip,value,onChange,compact=false}:{trip:Trip;value:string;onChange:(v:string)=>void;compact?:boolean}){
 const select=<select aria-label={t('Who buys it')} value={value} onChange={e=>onChange(e.target.value)}><option value="">{t('Everyone')}</option>{trip.families.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select>;
 return compact?<label className="qa-pill"><Users size={14} aria-hidden="true"/>{select}</label>:<label>{t('Who buys it')}{select}</label>;
}

/** One item: tick it (saved at once, it stays put a moment), see which meal it is for, who buys it and whose cart it is in. */
export function ShoppingItem({trip,item,myFamily,save,onEdit,context,hideBuyer=false,cart=false}:{trip:Trip;item:Shopping;myFamily?:string|null;save:Save;onEdit:(item:Shopping)=>void;context?:string;hideBuyer?:boolean;cart?:boolean}){
 const family=(id:string|null)=>trip.families.find(f=>f.id===id)?.name;
 const buyer=hideBuyer?undefined:family(item.buyerId);
 const tick=useTick(item.id,item.done,(_,done)=>save('shopping',{...item,done,boughtBy:done?myFamily??null:null},item,{quiet:true}));
 const by=tick.checked?family(item.done?item.boughtBy:myFamily??null):undefined;
 return <div className={`shop-row${tick.className}`}>
  <label className="shop-check"><input type="checkbox" checked={tick.checked} onChange={tick.toggle}/><span className={tick.checked?'done':''}>{item.text}
   {context&&<small className="meal-tag">{context}</small>}
   {!tick.checked&&buyer&&<small className="buyer-tag">{buyer} {t('buys')}</small>}
   {by&&<small className="cart-tag">{cart?t('In {family}’s cart',{family:by}):t('{family} got it',{family:by})}</small>}</span></label>
  {!item.buyerId&&!tick.checked&&myFamily&&<button type="button" className="text-button claim" onClick={()=>void save('shopping',{...item,buyerId:myFamily},item)}>{t('We\'ll buy it')}</button>}
  <button type="button" className="icon-button subtle" aria-label={t('Edit {name}',{name:item.text})} onClick={()=>onEdit(item)}><Pencil size={16}/></button>
 </div>;
}

type Defaults={eventId:string;buyer:string};
type Show='all'|'open'|'ours';

/** The shopping list, full width: quick-add with sticky choices, grouped by meal, and a shopping-trip mode for the store. */
export function ShoppingList({trip,myFamily,save,remove,busy}:{trip:Trip;myFamily:string|null;save:Save;remove:Remove;busy:boolean}){
 const events=shoppable(trip),mine=trip.families.find(f=>f.id===myFamily);
 // "For" and "Who buys it" stick (per trip, on this device): typing the next item and Enter is all it takes.
 const [defaults,setDefaults]=useState<Defaults>(()=>{try{const saved=trusted()&&JSON.parse(localStorage.getItem(preferenceKey('shop',trip.id))??'null');if(saved)return saved;}catch{/* ignore */}return {eventId:'',buyer:''};});
 const choose=(patch:Partial<Defaults>)=>setDefaults(d=>{const next={...d,...patch};try{if(trusted())localStorage.setItem(preferenceKey('shop',trip.id),JSON.stringify(next));}catch{/* private mode */}return next;});
 const eventId=events.some(e=>e.id===defaults.eventId)?defaults.eventId:'',buyer=trip.families.some(f=>f.id===defaults.buyer)?defaults.buyer:'';
 const [text,setText]=useState(''),[show,setShow]=useState<Show>('all'),[storeMode,setStoreMode]=useState(false),[editing,setEditing]=useState<Shopping|null>(null);
 const input=useRef<HTMLInputElement>(null);
 const add=async(e:FormEvent)=>{e.preventDefault();const value=text.trim();if(!value)return;setText('');input.current?.focus();
  if(!await save('shopping',{id:uid(),text:value,eventId:eventId||null,buyerId:buyer||null,done:false,version:0}))setText(current=>current||text);};
 const settled=useSettled();
 const items=trip.shopping,open=items.filter(i=>!i.done),ours=open.filter(i=>myFamily&&i.buyerId===myFamily).length;
 // The meal an item is for is shown on the item itself, so the list stays one list without headings to scroll between.
 const forMeal=(id:string|null)=>{const e=events.find(x=>x.id===id);return e?t('for {meal} · {day}',{meal:e.title,day:new Date(`${e.date}T12:00:00`).toLocaleDateString(locale(),{weekday:'short'})}):undefined;};
 const date=(i:Shopping)=>events.find(e=>e.id===i.eventId)?.date??'';
 const visible=(i:Shopping)=>show==='all'||(show==='open'?!i.buyerId:!!myFamily&&i.buyerId===myFamily);
 const isDone=(i:Shopping)=>settled(i.id,i.done);
 // Open items on top: general things first, then by the day they are needed; ticked ones below.
 const byNeed=(a:Shopping,b:Shopping)=>date(a).localeCompare(date(b));
 const listed=items.filter(visible).sort(byNeed);
 // At the store: everything still to buy (ours first, then anyone's, then other families'), then each family's cart.
 const rank=(i:Shopping)=>myFamily&&i.buyerId===myFamily?0:!i.buyerId?1:2;
 const toBuy=items.filter(i=>!isDone(i)).sort((a,b)=>rank(a)-rank(b)||byNeed(a,b));
 const carts=trip.families.map(f=>({id:f.id,name:f.name,items:items.filter(i=>isDone(i)&&i.boughtBy===f.id)})).filter(c=>c.items.length);
 const loose=items.filter(i=>isDone(i)&&!trip.families.some(f=>f.id===i.boughtBy));
 const row=(item:Shopping)=><ShoppingItem key={item.id} trip={trip} myFamily={myFamily} item={item} save={save} onEdit={setEditing} context={forMeal(item.eventId)} cart={storeMode}/>;
 return <>
  <section className={storeMode?'card shopping store-mode':'card shopping'} aria-label={t('Shopping list')}>
   <div className="pack-head"><div><h2 className="sr-only">{t('Shopping')}</h2>{items.length>0&&<small>{open.length} {t('to buy')}{ours?t(' · {count} for {family}',{count:ours,family:mine?.name??t('you')}):''}{items.length-open.length?t(' · {count} bought',{count:items.length-open.length}):''}</small>}</div>
    {items.length>0&&<button type="button" className={storeMode?'qa-pill on':'qa-pill'} aria-pressed={storeMode} onClick={()=>setStoreMode(m=>!m)}><ShoppingCart size={15} aria-hidden="true"/> {storeMode?t('Done shopping'):t('We’re at the store')}</button>}</div>
   {!storeMode&&<form className="quick-add" onSubmit={add}>
    <div className="qa-main"><input ref={input} aria-label={t('Add to the list')} value={text} onChange={e=>setText(e.target.value)} placeholder={t('Eggs, bread, sunscreen…')} enterKeyHint="done"/>
     <button type="submit" className="qa-submit" aria-label={t('Add item')} disabled={!text.trim()}><Plus size={20}/></button></div>
    <div className="qa-options">
     <label className="qa-pill"><CalendarDays size={14} aria-hidden="true"/><select aria-label={t('For')} value={eventId} onChange={e=>choose({eventId:e.target.value})}><option value="">{t('General')}</option>{events.map(e=><option key={e.id} value={e.id}>{mealLabel(e)}</option>)}</select></label>
     {trip.families.length>0&&<BuyerSelect trip={trip} value={buyer} onChange={v=>choose({buyer:v})} compact/>}
    </div>
   </form>}
   {storeMode?<>
    <p className="helper">{t('Tick what goes in your cart. Everyone on the trip sees it right away, with your family’s name on it.')}</p>
    <div className="shop-group"><h3>{t('To buy')} <small>{toBuy.length}</small></h3>{toBuy.map(row)}
     {!toBuy.length&&<Empty icon={<ShoppingCart/>} heading={t('Everything is in a cart')} body={t('Nothing left on the list.')}/>}</div>
    {carts.map(c=><div className="shop-group cart-group" key={c.id}><h3><ShoppingCart size={14} aria-hidden="true"/> {c.id===myFamily?t('Our cart'):t('{family}’s cart',{family:c.name})} <small>{c.items.length}</small></h3>{c.items.map(row)}</div>)}
    {loose.length>0&&<div className="shop-group"><h3>{t('Bought')} <small>{loose.length}</small></h3>{loose.map(row)}</div>}
   </>:<>
    {items.length>0&&trip.families.length>0&&<div className="pack-controls"><div className="segmented" role="group" aria-label={t('Show')}>{([['all',t('All')],['open',t('Anyone can buy')],...(mine?[['ours',t('{family} buys',{family:mine.name})]]:[])] as [Show,string][]).map(([k,l])=><button key={k} type="button" className={show===k?'on':''} aria-pressed={show===k} onClick={()=>setShow(k)}>{l}</button>)}</div></div>}
    {listed.length>0&&<div className="shop-group shop-flat">{withDone(listed,isDone,t('Bought'),row)}</div>}
    {items.length>0&&!listed.length&&<p className="helper">{t('Nothing here with this filter.')}</p>}
    {!items.length&&<Empty icon={<ShoppingBasket/>} heading={t('Your list is clear')} body={t('Type an item above and press Enter; keep typing to add the next. Ingredients can also go straight on a meal in the plan.')}/>}
   </>}
  </section>
  {editing&&<ShoppingSheet key={editing.id} trip={trip} item={items.find(s=>s.id===editing.id)??editing} save={save} remove={remove} busy={busy} onClose={()=>setEditing(null)}/>}
 </>;
}

/** A small card that points to the list: how much is open and what is for us. */
export function ShoppingSummary({trip,myFamily,onOpen}:{trip:Trip;myFamily:string|null;onOpen:()=>void}){
 const open=trip.shopping.filter(i=>!i.done),mine=trip.families.find(f=>f.id===myFamily),ours=open.filter(i=>myFamily&&i.buyerId===myFamily);
 const next=(ours.length?ours:open).slice(0,4);
 return <section className="card shop-summary" aria-label={t('Shopping summary')}>
  <div className="card-head"><div><span className="eyebrow">{t('The shared list')}</span><h2>{t('Shopping')}</h2></div><ShoppingBasket size={23} aria-hidden="true"/></div>
  <p className="shop-summary-count"><strong>{open.length}</strong> {t('to buy')}{ours.length?<> · <strong>{ours.length}</strong> {t('for')} {mine?.name}</>:null}</p>
  {next.length>0&&<ul className="shop-peek">{next.map(i=><li key={i.id}>{i.text}</li>)}{open.length>next.length&&<li className="more">+{open.length-next.length} {t('more')}</li>}</ul>}
  <Button kind="secondary" onClick={onOpen}>{t('Open the shopping list')} <ArrowRight size={16}/></Button>
 </section>;
}

/** Ingredients on a meal card: short meals show everything; longer ones fold into one line that opens on tap. */
export function MealShopping({trip,title,items,myFamily,save,onEdit,addField}:{trip:Trip;title:string;items:Shopping[];myFamily?:string|null;save:Save;onEdit:(item:Shopping)=>void;addField:ReactNode}){
 const settled=useSettled();
 // Starts folded only when it is already long; a list that grows while adding stays open.
 const [open,setOpen]=useState(()=>items.length<=3);
 const toBuy=items.filter(i=>!i.done);
 // One buyer for all of them: say it once instead of on every row.
 const buyers=[...new Set(items.map(i=>i.buyerId??''))],shared=buyers.length===1&&buyers[0]?trip.families.find(f=>f.id===buyers[0])?.name:undefined;
 const rows=withDone(items,i=>settled(i.id,i.done),t('Bought'),item=><ShoppingItem key={item.id} trip={trip} myFamily={myFamily} item={item} save={save} onEdit={onEdit} hideBuyer={!!shared}/>);
 if(items.length<=3)return <div className="event-shopping">{shared&&items.length>1&&<p className="meal-shop-buyer">{shared} {t('buys these')}</p>}{rows}{addField}</div>;
 const summary=[t('{count} ingredients',{count:items.length}),toBuy.length?t('{count} to buy',{count:toBuy.length}):t('all bought'),shared?t('{family} buys all',{family:shared}):''].filter(Boolean).join(' · ');
 const preview=(toBuy.length?toBuy:items).slice(0,3).map(i=>i.text).join(', ');
 const more=(toBuy.length?toBuy:items).length-3;
 return <div className="event-shopping">
  <button type="button" className="meal-shop-toggle" aria-expanded={open} aria-label={t('{action} shopping for {title}: {summary}',{action:open?t('Hide'):t('Show'),title,summary})} onClick={()=>setOpen(o=>!o)}>
   <ShoppingBasket size={17} aria-hidden="true"/>
   <span><strong>{summary}</strong>{!open&&<small>{preview}{more>0?` +${more}`:''}</small>}</span>
   <ChevronDown size={18} aria-hidden="true" className={open?'flip':''}/>
  </button>
  {open&&<>{rows}{addField}</>}
 </div>;
}
