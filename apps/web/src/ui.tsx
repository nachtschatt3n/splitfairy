import {useCallback,useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {AlertTriangle,ArrowLeft,ArrowRight,BedDouble,Camera,Luggage,ListChecks,CalendarDays,Check,ChevronDown,CloudOff,CloudUpload,Coins,ImagePlus,LayoutDashboard,Mail,Menu,Plane,Plus,ReceiptText,Settings2,ShoppingBasket,ShoppingCart,Users,Wallet,Wifi, X} from 'lucide-react';
import {formatCurrency} from './currency.js';
import {api,ApiError,photoUrl} from './api.js';
import {Statements} from './statements.js';
import {Invitations} from './access.js';
import {openAccount,lockDevice,trustedKey,lastTripKey,trusted,forgetTrip,cachedTrip,clearOffline,localDb,pendingFor,photoCount,queue,queuePhoto,SessionExpired,shrinkPhoto,syncTrip,takeRejectedPhotos,unsyncedCount} from './offline.js';
import {ReceiptReview} from './receipt-review.js';
import {AmountRead,Button,Empty,Logo,LogoMark,Notice,ThemePicker,cents,fmt,money,today,uid,getDisplay,setDisplay,type DisplaySettings,BackToClose,whenHistorySettled} from './common.js';
import {t} from './i18n/app.js';
import {t as common} from './i18n/common.js';
import {errorText} from './i18n/errors.js';
import {followAccount,useLanguage} from './language.js';
import {MagicLogin,NameSheet,SignIn,TripList} from './welcome.js';
import {Plan,joiningLabel,type PlanSheet} from './plan.js';
import {ShoppingList} from './shopping.js';
import {TickProvider} from './tick.js';
import {UpdateBanner,useAppUpdate} from './update.js';
import {placeTarget,type PhotoActions} from './photos.js';
import {Expenses} from './expenses.js';
import {settleStatus} from '../../../packages/domain/src/settle-status.js';
import {parseRoute,routePath,type Tab} from './routes.js';
import {People} from './people.js';
import {Packing} from './packing.js';
import {ExpenseSheet,RepaymentList,RepaymentSheet,canChange} from './money.js';
import {Loading} from './recovery.js';
import {builtBy,overlay} from './overlay.js';
import type {Command,Event,Expense,Payment,Person,Receipt,Trip,TripView,User} from '../../../packages/domain/src/model.js';
const blankTrip:Trip={id:'',name:'',start:'',end:'',version:0,archived:false,families:[],people:[],events:[],shopping:[],gear:[],transport:[],stays:[],legs:[],expenses:[],payments:[],receipts:[],activity:[]};
const ACTIVITY_NOUNS:Record<string,string>={family:'a family',person:'a person',event:'a plan',shopping:'a shopping item',gear:'a packing item',transport:'a car or flight',photo:'a photo',stay:'a stay',leg:'a travel leg',expense:'an expense',payment:'a repayment',trip:'the trip',receipt:'a receipt'};
const ACTIVITY_VERBS:Record<string,string>={add:'added',save:'updated',delete:'removed',retry:'retried',manual:'opened for manual review',dismiss:'discarded'};
/** Stored activity is "<action> <entity>"; show it as a sentence. */
function describeActivity(description:string){const [action,entity]=description.split(' ');return `${ACTIVITY_VERBS[action]??action} ${ACTIVITY_NOUNS[entity]??entity}`;}
export function App(){
 const [user,setUser]=useState<User|null|undefined>(undefined),[trips,setTrips]=useState<(Pick<Trip,'id'|'name'|'start'|'end'|'archived'|'theme'|'currency'>&{cover?:string|null})[]>([]),[selected,setSelected]=useState<string|null>(()=>{const r=parseRoute(location.pathname);return r?r.tripId:null;}),[view,setView]=useState<TripView|null>(null),[tab,setTab]=useState<Tab>(()=>parseRoute(location.pathname)?.tab??'today'),[modal,setModal]=useState<string|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[offline,setOffline]=useState(!navigator.onLine),[pending,setPending]=useState(0),[conflicts,setConflicts]=useState(0),[refreshKey,setRefreshKey]=useState(0),[signedOut,setSignedOut]=useState(false),[naming,setNaming]=useState<'welcome'|'edit'|null>(null),[newTheme,setNewTheme]=useState('classic');
 const trip=view?.trip??blankTrip;
 // Everything is drawn again when the language changes, so no text may be kept outside of a render.
 const language=useLanguage();
 useEffect(()=>{document.title=common.documentTitle;},[language]);
 // An admin-made sign-in link ("/login#<token>"): read the token before the URL is tidied up.
 const [magicToken,setMagicToken]=useState<string|null>(()=>location.pathname==='/login'&&/^#[A-Za-z0-9_-]{43}$/.test(location.hash)?location.hash.slice(1):null);
 // Money still owed after the trip ended: shown as urgent everywhere until everyone is square.
 const status=useMemo(()=>settleStatus(trip,today()),[trip]);
 const overdueDays=status.overdueDays;
 // The URL follows the open trip, section and plan day; back and forward restore them.
 const [planDay,setPlanDay]=useState<string|null>(()=>parseRoute(location.pathname)?.day??null);
 const firstRoute=useRef(true),fromHistory=useRef(false),selectedRef=useRef(selected);selectedRef.current=selected;
 const routeRef=useRef({tab,planDay});routeRef.current={tab,planDay};
 useEffect(()=>{
  const path=routePath({tripId:selected,tab,day:tab==='plan'?planDay:null});
  if(location.pathname!==path){const replace=firstRoute.current||fromHistory.current;whenHistorySettled(()=>{if(location.pathname===path)return;if(replace)history.replaceState(history.state,'',path);else history.pushState({route:true},'',path);});}
  firstRoute.current=false;fromHistory.current=false;
 },[selected,tab,planDay]);
 // Set only when the app starts at "/": an explicit /trips, a deep link and a sign-in link keep their own destination.
 const coldStart=useRef(firstRoute.current&&location.pathname==='/');
 // Still true while that start is deciding where to land, which outlasts coldStart by the trip-list request.
 const landing=useRef(coldStart.current);
 // The trip the app reopened by itself, until its first good read.
 const reopening=useRef<string|null>(null);
 const revision=useRef(0);
 // A different tab can sign in or out while this one is still displaying a private trip.
 useEffect(()=>{
  const onStorage=(event:StorageEvent)=>{
   if(event.key==='splitfairy-session-change')location.reload();
  };
  window.addEventListener('storage',onStorage);
  return()=>window.removeEventListener('storage',onStorage);
 },[]);
 const switchTo=(id:string|null)=>{
  revision.current++;reopening.current=null;selectedRef.current=id;setSelected(id);setView(null);setModal(null);
  setNotices([]);setAddExpense(null);setPlanIntent(null);setPending(0);setConflicts(0);
  if(id&&trusted())localStorage.setItem(lastTripKey(),id);
  else if(localDb)localStorage.removeItem(lastTripKey());
 };
 const refresh=useCallback(async(id:string)=>{
  if(id!==selectedRef.current||!localDb?.owner)return;
  const db=localDb,request=++revision.current;
  const current=()=>selectedRef.current===id&&db===localDb&&request===revision.current;
  try{
   const next=await syncTrip(id);
   if(!current())return;
   reopening.current=null;setView(next);setOffline(false);
   if(next.role==='viewer'||next.trip.archived)setModal(m=>m==='scan'||m==='add-choice'?null:m);
   if(takeRejectedPhotos())setMessage('A receipt needs attention. Open People to review or retry it.');
  }catch(error){
   if(!current())return;
   if(error instanceof SessionExpired||error instanceof ApiError&&error.status===401){
    await lockDevice(db.owner).catch(()=>{});if(!current())return;openAccount('');setUser(null);setSignedOut(true);setView(null);setTrips([]);setModal(null);setNotices([]);
    setMessage(t.signInAgain);return;
   }
   if(error instanceof ApiError&&error.tripDenied){
    switchTo(null);setTrips(prev=>prev.filter(t=>t.id!==id));setMessage('You no longer have access to this trip.');
    await forgetTrip(id);return;
   }
   // Not proof of revocation, so local work stays. But a trip nobody asked for must not trap the user.
   if(reopening.current===id&&error instanceof ApiError&&(error.status===403||error.status===404)){
    switchTo(null);setMessage('Your last trip is unavailable.');return;
   }
   const cached=await cachedTrip(id);
   if(cached){
    const commands=(await pendingFor(id)).filter(e=>e.state==='pending').map(e=>e.command);
    if(current())setView({...cached,trip:overlay(cached.trip,commands)});
   }else if(current()){switchTo(null);setMessage('Trip unavailable. Reconnect to load it.');}
   if(current())setOffline(true);
  }
  if(!current())return;
  const items=await pendingFor(id),photos=await photoCount(id);
  if(current()){setPending(items.length+photos);setConflicts(items.filter(i=>i.state!=='pending').length);}
 },[]);
 const enter=async(u:User)=>{
  const previous=localStorage.getItem(trustedKey);
  if(previous&&previous!==u.id)await lockDevice(previous);
  openAccount(u.id);
  const last=coldStart.current&&trusted()?localStorage.getItem(lastTripKey()):null;
  landing.current=coldStart.current;coldStart.current=false;
  // In the same step as the screen changes, so nobody sees it in the last person's language.
  followAccount(u.language);
  setView(null);setTrips([]);setSignedOut(false);
  // With a trip to reopen, the start screen stays until it is clear where to land.
  if(!last)setUser(u);
  const db=localDb;
  // Invitation emails link to "/", so a waiting invitation comes before the last trip.
  const [rows,invites]=await Promise.all([api.trips(),last?api.invitations().catch(()=>[]):[]]).catch(error=>{landing.current=false;throw error;});
  landing.current=false;
  if(db!==localDb)return;
  if(last&&!selectedRef.current){
   if(!rows.some(t=>t.id===last))localStorage.removeItem(lastTripKey());
   else if(!invites.length){reopening.current=last;selectedRef.current=last;setSelected(last);}
  }
  setUser(u);setTrips(rows);
  if(trusted()){
   for(const id of await db.snapshots.toCollection().primaryKeys()){
    if(localDb!==db||!trusted())return;
    if(rows.some(t=>t.id===id))continue;
    // A partial list is not proof of revocation. Hide the snapshot while checking access.
    await db.snapshots.delete(id);
    try{await api.trip(id);}
    catch(error){
     if(localDb!==db)return;
     if(error instanceof ApiError&&error.tripDenied)await forgetTrip(id);
    }
   }
  }
  if(db!==localDb)return;
  const id=selectedRef.current;
  if(id&&rows.some(t=>t.id===id)){
   if(trusted())localStorage.setItem(lastTripKey(),id);
   await refresh(id);
  }
  else if(id)switchTo(null);
 };
 useEffect(()=>{
  let live=true;
  api.me().then(async u=>{
   if(!live)return;
   if(u)await enter(u);else{await lockDevice(localStorage.getItem(trustedKey)??'');openAccount('');setUser(null);setSignedOut(true);}
  }).catch(async()=>{
   if(!live)return;
   const owner=localStorage.getItem(trustedKey);
   if(owner){
    openAccount(owner);
    const id=selectedRef.current??localStorage.getItem(lastTripKey());
    if(id&&await cachedTrip(id)){
     setSignedOut(false);setOffline(true);selectedRef.current=id;setSelected(id);
     await refresh(id);
    }
   }
   setUser(null);
  // However the start ended, an update after it must bring back the section that is open by then.
  }).finally(()=>{if(live)landing.current=false;});
  return()=>{live=false;};
 },[]);

 // Confirmations fade on their own; problems stay until tapped.
 const fading=useRef('');
 const say=(text:string,fades=false)=>{fading.current=fades?text:'';setMessage(text);};
 useEffect(()=>{if(!message||message!==fading.current)return;const t=setTimeout(()=>setMessage(''),3500);return()=>clearTimeout(t);},[message]);
 useEffect(()=>{const onOnline=()=>{setOffline(false);if(selected)refresh(selected);};const onOffline=()=>setOffline(true);window.addEventListener('online',onOnline);window.addEventListener('offline',onOffline);return()=>{window.removeEventListener('online',onOnline);window.removeEventListener('offline',onOffline);};},[selected,refresh]);
 useEffect(()=>{if(!selected||signedOut)return;const timer=setInterval(()=>{if(navigator.onLine)refresh(selected);},15_000);return()=>clearInterval(timer);},[selected,refresh,signedOut]);
 // Live: the server says when the trip changed (someone ticked, added or edited something); fetch it right away.
 useEffect(()=>{
  if(!user||!selected||typeof EventSource==='undefined')return;
  const source=new EventSource(`/api/v1/trips/${encodeURIComponent(selected)}/events`);
  let wait:ReturnType<typeof setTimeout>|undefined;
  source.onmessage=()=>{clearTimeout(wait);wait=setTimeout(()=>{if(navigator.onLine)void refresh(selected);},250);};
  return()=>{clearTimeout(wait);source.close();};
 },[selected,refresh,user?.id]);
 const loadTrips=async()=>{const db=localDb;try{const rows=await api.trips();if(db===localDb)setTrips(rows);}catch{}};
 /** Back to the trip list; the trip menu only makes sense inside a trip. */
 const showTrips=async()=>{switchTo(null);await loadTrips();};
 // The open trip's theme colours the whole app, sheets included; lists and sign-in stay Classic.
 useEffect(()=>{const theme=selected&&view?.trip?.id===selected?view.trip.theme??'classic':'classic';document.documentElement.dataset.tripTheme=theme;const color=getComputedStyle(document.documentElement).getPropertyValue('--primary').trim();document.querySelector('meta[name=theme-color]')?.setAttribute('content',color||'#153f40');},[selected,view?.trip?.id,view?.trip?.theme]);
 const selectTrip=async(id:string)=>{if(!id){await showTrips();return;}switchTo(id);setTab('today');await refresh(id);};
 // Back and forward: take trip, section and day from the URL (sheets keep their own history entries).
 useEffect(()=>{
  const onPop=()=>{
   const route=parseRoute(location.pathname);if(!route)return;
   // A step back that only closed a sheet leaves the route as it is.
   if(route.tripId===selectedRef.current&&route.tab===routeRef.current.tab&&(route.day??null)===(routeRef.current.tab==='plan'?routeRef.current.planDay??null:null))return;
   fromHistory.current=true;setModal(null);setTab(route.tab);setPlanDay(route.day);
   if(route.tripId!==selectedRef.current){
    switchTo(route.tripId);
    if(route.tripId){void refresh(route.tripId);}
    else{api.trips().then(setTrips).catch(()=>{});}
   }
  };
  window.addEventListener('popstate',onPop);return()=>window.removeEventListener('popstate',onPop);
 },[refresh]);
 // A change is done once it is on this device: show it at once and let the server sync run in the background.
 const showLocal=async(id:string)=>{
  const db=localDb,cached=await cachedTrip(id),items=await pendingFor(id),photos=await photoCount(id);
  if(db!==localDb||selectedRef.current!==id)return;
  if(cached)setView({...cached,trip:overlay(cached.trip,items.filter(e=>e.state==='pending').map(e=>e.command))});
  setPending(items.length+photos);setConflicts(items.filter(i=>i.state!=='pending').length);
 };
 // Quiet saves (a tick that lands a moment later) leave open dialogs, the busy state and the note alone.
 const run=async(command:Command,shown:unknown[],quiet=false,requireSuccess=false)=>{
  const mustConfirm=requireSuccess||command.entity==='payment'&&command.action==='save';
  const unavailable=(message:string)=>{setMessage(message);if(mustConfirm)throw new Error(message);return false;};
  if(!selected||selected!==trip.id||selected!==selectedRef.current)return unavailable('Reopen the trip to save.');
  if(view?.role==='viewer'||(trip.archived&&command.entity!=='trip'))return unavailable('This trip is read-only.');
  if(command.entity==='payment'&&command.action==='save'&&!status.valid)return unavailable('Resolve invalid balances before recording a payment.');
  const id=selected,db=localDb;
  if(!quiet){setBusy(true);setMessage('');}
  let sent=true;
  try{
   if(trusted()){sent=await queue(id,command,shown.flatMap(item=>builtBy(item)??[]));await showLocal(id);}
   else{
    const next=await api.command(id,command);
    if(db!==localDb||selectedRef.current!==id)return false;
    setView(prev=>prev&&prev.trip.version>next.trip.version?prev:next);
   }
   if(db!==localDb||selectedRef.current!==id)return false;
   if(!sent)setMessage('Kept on this device, not sent: an earlier change to this was refused. Open People & settings to compare.');
   else if(!quiet||offline)say(offline?'Saved on this device. It will sync when you reconnect.':'Saved.',true);
   if(!quiet)setModal(null);setRefreshKey(x=>x+1);
  }catch(error){
   setMessage(errorText(error,'Could not save'));
   if(mustConfirm)throw error;
   void refresh(id);return false;
  }
  finally{if(!quiet)setBusy(false);}
  void refresh(id);return true;
 };
 const save=(entity:Command['entity'],value:any,existing?:{version:number},opts?:{quiet?:boolean;mutationId?:string;requireSuccess?:boolean})=>run({mutationId:opts?.mutationId??uid(),entity,action:'save',expectedVersion:existing?.version??0,value},[existing,value?.bookingExpense],opts?.quiet,opts?.requireSuccess);
 const remove=(entity:Command['entity'],existing:{id:string;version:number})=>run({mutationId:uid(),entity,action:'delete',expectedVersion:existing.version,value:{id:existing.id}},[existing]);
 // Place photos go straight to the server (they are not queued offline like receipts).
 const photoActions:PhotoActions={userId:user?.id??'',organizer:view?.role==='organizer',
  add:async(place,files)=>{if(!selected)return;if(!navigator.onLine)throw new Error('Adding photos needs a connection. Try again when you are back online.');
   for(const file of files)await api.photo(selected,placeTarget(place),await shrinkPhoto(file),crypto.randomUUID());
   await refresh(selected);setMessage(files.length===1?'Photo added.':`${files.length} photos added.`);},
  refresh:async()=>{if(selected)await refresh(selected);},
  remove:async photo=>{if(!selected)return;try{await api.deletePhoto(selected,photo.id);await refresh(selected);setMessage('Photo removed.');}catch(error){setMessage(errorText(error,'The photo could not be removed.'));}}};
 // "Add new" can open the Plan's sheets directly.
 const [planIntent,setPlanIntent]=useState<{sheet:PlanSheet;n:number}|null>(null);
 // Date and time format; changing it re-renders everything with the new format.
 const [,setDisplayState]=useState<DisplaySettings>(getDisplay);
 // With sign-up open, anyone signed in may start a trip.
 const [signupOpen,setSignupOpen]=useState(false);
 useEffect(()=>{api.config().then(c=>setSignupOpen(c.signupOpen)).catch(()=>{});},[user?.id]);
 const [addExpense,setAddExpense]=useState<{eventId?:string}|null>(null);
 // Lists opens the list used last (packing or shopping).
 const [lastList,setLastList]=useState<'packing'|'shopping'>(()=>{try{return localStorage.getItem('splitfairy-last-list')==='shopping'?'shopping':'packing';}catch{return 'packing';}});
 useEffect(()=>{if(tab!=='packing'&&tab!=='shopping')return;setLastList(tab);try{localStorage.setItem('splitfairy-last-list',tab);}catch{/* private mode */}},[tab]);
 const isList=tab==='packing'||tab==='shopping';
 const openTab=(key:Tab)=>setTab(key==='packing'?lastList:key);
 const onList=(key:Tab)=>tab===key||(key==='packing'&&isList);
 // A new version: applied when the app comes back to the front, unless a dialog or a save is in progress.
 const updateReady=useAppUpdate(!!modal||busy||!!magicToken,()=>{
  // An update can interrupt a start at "/" before the last trip is reopened; restart from the same place.
  if(landing.current)history.replaceState(history.state,'','/');
 });
 // A short note when another family grabs something off the shopping list ("Wolf grabbed Butter").
 const [notices,setNotices]=useState<{id:string;text:string}[]>([]);
 const seenShop=useRef<{trip:string;items:Map<string,boolean>}|null>(null);
 useEffect(()=>{
  if(!view)return;const current=view.trip,mine=current.people.find(p=>p.email&&p.email===user?.email)?.familyId??null;
  const before=seenShop.current;seenShop.current={trip:current.id,items:new Map(current.shopping.map(i=>[i.id,i.done]))};
  if(!before||before.trip!==current.id)return;
  const grabbed=current.shopping.filter(i=>i.done&&before.items.get(i.id)===false&&i.boughtBy&&i.boughtBy!==mine);
  if(!grabbed.length)return;
  const fresh=grabbed.map(i=>({id:`${i.id}-${i.version}`,text:`${current.families.find(f=>f.id===i.boughtBy)?.name??'Someone'} grabbed ${i.text}`}));
  setNotices(n=>[...n.filter(x=>!fresh.some(f=>f.id===x.id)),...fresh].slice(-3));
  for(const f of fresh)setTimeout(()=>setNotices(n=>n.filter(x=>x.id!==f.id)),5000);
 },[view,user?.email]);
 const openPlan=(sheet:PlanSheet)=>{setTab('plan');setModal(null);setPlanIntent(i=>({sheet,n:(i?.n??0)+1}));};
 const combineReceipts=async(ids:string[])=>{if(!selected)return false;setBusy(true);try{await api.mergeReceipts(selected,ids);await refresh(selected);setMessage(`Combined ${ids.length} photos into one receipt. The fairy is reading it again.`);return true;}catch(error){setMessage(errorText(error,'Could not combine the receipts'));return false;}finally{setBusy(false);}};
 const receiptAction=async(id:string,action:'retry'|'manual'|'dismiss')=>{if(!selected)return;setBusy(true);try{await api.receiptAction(selected,id,action);await refresh(selected);say(action==='retry'?'Trying that receipt again.':action==='manual'?'Enter the items and total from the receipt.':'Receipt removed from the inbox.',action!=='manual');}catch(error){setMessage(errorText(error,'Could not update the receipt'));}finally{setBusy(false);}};
 const logout=async()=>{const unsynced=await unsyncedCount(true);if(unsynced&&!window.confirm(t.signOutUnsynced(unsynced)))return;try{await api.logout();}catch{setMessage(t.signOutOffline);return;}switchTo(null);await clearOffline();openAccount('');followAccount(null);setTrips([]);setUser(null);setSignedOut(true);setView(null);setSelected(null);};

 const onTrip=async(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();const fd=new FormData(e.currentTarget);setBusy(true);try{const t=await api.createTrip(String(fd.get('name')),String(fd.get('start')),String(fd.get('end')),String(fd.get('theme')||'classic'),fd.get('currency')==='USD'?'USD':'EUR');setTrips(await api.trips());await selectTrip(t.id);setModal(null);}catch(error){setMessage(errorText(error,'Could not create trip'));}finally{setBusy(false);}};
 const onInvite=async(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();if(!selected)return;const fd=new FormData(e.currentTarget);setBusy(true);try{await api.invite(selected,String(fd.get('email')),fd.get('role')==='viewer'?'viewer':'member');await refresh(selected);say('Invitation sent. They must accept it before they can open this trip.',true);setModal(null);}catch(error){setMessage(errorText(error,'Could not invite'));}finally{setBusy(false);}};
 const projected={values:status.balances,transfers:status.transfers,optimal:status.optimal,
  error:status.valid?'':'invalid ledger or missing historical allocations'};
 if(user===undefined)return <Loading label={t.gathering}/>;
 if(magicToken)return <MagicLogin token={magicToken} signedInAs={user?.email} onCancel={()=>setMagicToken(null)} onSignedIn={async u=>{const {isNew,...plain}=u;setMagicToken(null);setMessage('');localStorage.setItem('splitfairy-session-change',uid());await enter(plain);if(isNew)setNaming('welcome');}}/>;
 // Signing in again keeps this device's unsynced changes; they replay once the session is back.
 if((!user&&!view)||signedOut)return <SignIn initialNotice={message||undefined} onSignedIn={async u=>{const {isNew,...plain}=u;setMessage('');localStorage.setItem('splitfairy-session-change',uid());await enter(plain);if(isNew)setNaming('welcome');}}/>;
 if(selected&&view?.trip.id!==selected)return <Loading label={t.loadingTrip}/>;
 const incomplete=offline||pending>0||trip.receipts.some(r=>['queued','processing','review','failed'].includes(r.status))||trip.expenses.some(e=>e.status==='draft');
 const viewer=view?.role==='viewer';
 return <div className="shell"><aside className="sidebar"><Logo/><button type="button" className="trip-switch" onClick={()=>void showTrips()} aria-label={selected?`Switch trip, current: ${trip.name}`:"All trips"}><span className="eyebrow">{selected?"Your vacation":"Trips"}</span><strong>{selected?trip.name:"All trips"}</strong><small>{selected?"Switch trip":"Choose a trip"}</small></button>{selected&&<nav className="nav">{([['today',LayoutDashboard,'Today'],['plan',CalendarDays,'The plan'],['packing',ListChecks,'Lists'],['expenses',ReceiptText,'Expenses'],['balances',Wallet,'Balances'],['people',Users,'People & settings']] as const).map(([key,Icon,label])=><button key={key} className={onList(key)?'nav-link active':'nav-link'} aria-label={label} title={label} aria-current={onList(key)?'page':undefined} onClick={()=>openTab(key)}><Icon size={20}/><span>{label}</span>{key==='balances'&&overdueDays>0&&<i className="nav-alert" aria-hidden="true"/>}</button>)}</nav>}<div className="sidebar-bottom"><div className="side-note"><LogoMark size={18}/><span>Little details, fairly shared.</span></div><span className="small-user">{user?.name??'Offline guest'}</span><button className="text-button" onClick={logout}>Sign out</button></div></aside><div className="main-wrap"><header className={`topbar${selected?'':' no-trip'}`}><div className="mobile-logo"><Logo/></div>{selected&&<button className="trip-chip" onClick={()=>void showTrips()} aria-label={`Switch trip, current: ${trip.name}`}><span>{trip.name}</span><ChevronDown size={16}/></button>}<div className="breadcrumb">{selected?trip.name:'Your vacations'} <span>/</span> {tab==='today'?'Overview':tab==='plan'?'Plan':tab==='packing'?'Packing':tab==='shopping'?'Shopping':tab==='expenses'?'Expenses':tab==='balances'?'Balances':'People'}</div><div className="top-actions">{selected&&<><span className={`sync-indicator ${offline?'offline':''}`}>{offline?<CloudOff size={16}/>:pending?<CloudUpload size={16}/>:<Wifi size={16}/>}<span>{offline?'Offline':conflicts?`${conflicts} conflicts`:pending?`${pending} pending`:'All synced'}</span></span>{!viewer&&!trip.archived&&<Button onClick={()=>setModal('add-choice')}> <Plus size={18}/> Add new</Button>}</>}{!selected&&user&&<button type="button" className="account-chip" aria-haspopup="dialog" aria-label={`${user.name}, ${user.email}: change your name`} onClick={()=>setNaming('edit')}><span><strong>{user.name}</strong><small>{user.email}</small></span><Settings2 size={18} aria-hidden="true"/></button>}</div></header><main className="content">{updateReady&&<UpdateBanner/>}<TickProvider>
 {!selected?<><Invitations key={user?.id} reload={loadTrips}/><TripList canCreate={!!user?.admin||signupOpen} user={user} trips={trips} message={message} onDismiss={()=>setMessage('')} onOpen={id=>void selectTrip(id)} onCreate={()=>setModal('new-trip')} onLogout={()=>void logout()}/></>:
 <><div className="page-heading"><div><div className="eyebrow">{trip.start&&trip.end?`${fmt(trip.start)} – ${fmt(trip.end)}`:'A trip together'}</div><h1>{tab==='today'?<>Hello, <em>{user?.name?.split(' ')[0]??'traveler'}.</em></>:tab==='plan'?'The plan':tab==='packing'?'Who brings what':tab==='shopping'?'What we need':tab==='expenses'?'Every little thing':tab==='balances'?'Settle up together':'Your people'}</h1><p>{tab==='today'?`Here's what's happening in ${trip.name}.`:tab==='plan'?'Meals, moments, and everything in between.':tab==='packing'?'Shared things to pack, so nothing is forgotten and nothing comes twice.':tab==='shopping'?'One list for the supermarket, the market and every meal.':tab==='expenses'?'Track what everyone paid and how it was shared.':tab==='balances'?'A clear picture of where everyone stands.':'The families and friends making this trip.'}</p></div><div className="heading-art"><LogoMark size={34}/></div></div>{message&&<div className="toast" onClick={()=>setMessage('')}>{message}<X size={16}/></div>}{trip.archived&&<Notice>This trip is archived and read-only.{view?.role==='organizer'?' Unarchive it in People → Trip settings to make changes.':''}</Notice>}{conflicts>0&&<Notice>Some offline changes could not be applied. Open People & settings to review them.</Notice>}
 {tab==='balances'&&<p className="helper">Check that everyone has synced. Entries on other offline devices may be missing.</p>}{viewer&&<Notice>You have read-only access to this trip.</Notice>}{projected.error&&<Notice>Balances can’t be calculated right now ({projected.error}). Nothing is lost; ask the organizer to check the latest changes.</Notice>}{tab==='today'&&<Today incomplete={incomplete} trip={trip} projected={projected} overdueDays={overdueDays} onAdd={setModal} onTab={setTab}/>}<div style={{display:tab==='plan'?'block':'none'}}><Plan key={trip.id} myFamily={trip.people.find(p=>p.email&&p.email===user?.email)?.familyId??null} routeDay={planDay} onDayChange={setPlanDay} trip={trip} save={save} remove={remove} busy={busy} photos={photoActions} who={{id:user?.id??'',organizer:view?.role==='organizer'}} intent={planIntent} onOpenShopping={()=>setTab('shopping')} onAddBill={eventId=>{setTab('expenses');setAddExpense({eventId});}}/></div>{isList&&<ListSwitch trip={trip} tab={tab} onTab={setTab}/>}{tab==='shopping'&&view&&<ShoppingList key={trip.id} trip={trip} myFamily={trip.people.find(p=>p.email&&p.email===user?.email)?.familyId??null} save={save} remove={remove} busy={busy}/>}{tab==='packing'&&view&&<Packing key={trip.id} trip={trip} user={user} save={save} remove={remove} busy={busy}/>}{tab==='expenses'&&<Expenses addRequested={addExpense} onAddHandled={()=>setAddExpense(null)} trip={trip} user={user} role={view?.role??'member'} save={save} onScan={()=>setModal('scan')} onReceiptAction={receiptAction} onCombine={combineReceipts} busy={busy}/>} {tab==='balances'&&!projected.error&&<Balances incomplete={incomplete} overdueDays={overdueDays} trip={trip} projected={projected} save={save} remove={remove} user={user} role={view?.role??'member'} busy={busy}/>} {tab==='balances'&&!projected.error&&!incomplete&&<Statements key={trip.id} trip={trip}/>}{tab==='people'&&!view&&<p className="helper" role="status">Loading the trip…</p>}{tab==='people'&&view&&<People onSignupChange={setSignupOpen} onDisplay={next=>{setDisplay(next);setDisplayState(next);}} trip={trip} view={view} user={user} onRename={()=>setNaming('edit')} onLogout={logout} save={save} remove={remove} describeActivity={describeActivity} onTripDeleted={()=>{setMessage('Trip deleted.');void showTrips();}} onMessage={say} onInvite={()=>setModal('invite')} pending={pending} selected={selected!} onRefresh={()=>refresh(selected!)} busy={busy}/>}</>}
 </TickProvider></main><LiveNotices notices={notices} onDismiss={id=>setNotices(n=>n.filter(x=>x.id!==id))}/>{selected&&<nav className="mobile-nav" aria-label="Trip sections">{([['today',LayoutDashboard,'Today'],['plan',CalendarDays,'Plan'],['packing',ListChecks,'Lists'],['expenses',ReceiptText,'Spend'],['balances',Wallet,'Settle'],['people',Users,'People']] as const).map(([key,Icon,label])=><button key={key} className={onList(key)?'active':''} aria-current={onList(key)?'page':undefined} onClick={()=>openTab(key)}><Icon size={20}/><span>{label}</span>{key==='balances'&&overdueDays>0&&<i className="nav-alert" aria-hidden="true"/>}</button>)}</nav>}</div>
 {modal&&<div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget)setModal(null);}}><BackToClose onClose={()=>setModal(null)}/><div className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div className="modal-head"><div><span className="eyebrow">Splitfairy</span><h2 id="modal-title">{modal==='new-trip'?'New vacation':modal==='invite'?'Invite someone':modal==='scan'?'Scan a receipt':'Add to your trip'}</h2></div><button className="icon-button" onClick={()=>setModal(null)} aria-label="Close"><X/></button></div>{modal==='new-trip'?<form className="form-stack" onSubmit={onTrip}><label>Where are we going?<input name="name" placeholder="Summer in Italy" required autoFocus/></label><div className="form-row"><label>First day<input type="date" name="start" defaultValue={today()} required/></label><label>Last day<input type="date" name="end" defaultValue={today()} required/></label></div><label>Trip currency<select name="currency" defaultValue="EUR"><option value="EUR">Euro (EUR)</option><option value="USD">US dollar (USD)</option></select></label><p className="helper">Choose the currency for all expenses and repayments. It is fixed when you create the trip.</p><ThemePicker value={newTheme} onChange={setNewTheme}/><Button type="submit" disabled={busy}>Create vacation <ArrowRight size={17}/></Button></form>:modal==='invite'?<form className="form-stack" onSubmit={onInvite}><p>They must sign in and accept this trip invitation within seven days.</p><label>Access<select name="role"><option value="member">Member · can add expenses</option><option value="viewer">Viewer · read only</option></select></label><label>Email address<input type="email" name="email" required placeholder="friend@example.com"/></label><Button type="submit" disabled={busy}>Send invitation <Mail size={17}/></Button></form>:modal==='scan'?<Scan trip={trip} selected={selected!} onDone={()=>{setModal(null);refresh(selected!);setTab('expenses');}} onMessage={say}/>:<div className="choice-grid"><button onClick={()=>{setTab('expenses');setModal(null);setAddExpense({});}}><Coins/><strong>Add an expense</strong><span>Record what you paid</span></button><button onClick={()=>{setModal('scan');}}><ImagePlus/><strong>Scan a receipt</strong><span>Let the fairy do the first pass</span></button><button onClick={()=>openPlan('event')}><CalendarDays/><strong>Plan a meal or activity</strong><span>Put it on the day's timeline</span></button><button onClick={()=>openPlan('leg')}><Plane/><strong>Add travel</strong><span>A flight or a drive</span></button><button onClick={()=>openPlan('stay')}><BedDouble/><strong>Add stay</strong><span>Where you sleep, and what it costs</span></button><button onClick={()=>{setTab('shopping');setModal(null);}}><ShoppingBasket/><strong>Add to shopping</strong><span>Groceries and supplies</span></button></div>}</div></div>}
 {naming&&user&&<NameSheet user={user} first={naming==='welcome'} onClose={()=>setNaming(null)} onSaved={u=>{followAccount(u.language);setUser(u);setNaming(null);say(naming==='welcome'?t.welcome(u.name.split(' ')[0]):t.savedName,true);}}/>}
 </div>;
}
function Today({incomplete,trip,projected,onAdd,onTab,overdueDays=0}: {incomplete:boolean;overdueDays?:number;trip:Trip;projected:{error?:string;values:Record<string,number>;transfers:{from:string;to:string;amount:number}[];optimal:boolean};onAdd:(s:string)=>void;onTab:(s:Tab)=>void}){
 const coming=trip.events.filter(e=>e.date>=today()).sort((a,b)=>a.date.localeCompare(b.date)).slice(0,3);
 const pending=trip.receipts.filter(r=>r.status==='review'||r.status==='failed');
 const due=trip.shopping.filter(s=>!s.done).length;
 const cover=trip.photos?.[0];
 return <>{overdueDays>0&&<button type="button" className="urgent-banner as-button" onClick={()=>onTab('balances')}><AlertTriangle size={22} aria-hidden="true"/><div><strong>Settle up: overdue {overdueDays} day{overdueDays===1?'':'s'}</strong><p>{projected.transfers.map(t=>`${trip.families.find(f=>f.id===t.from)?.name??'A family'} owes ${trip.families.find(f=>f.id===t.to)?.name??'another family'} ${formatCurrency(t.amount,trip.currency)}`).join(' · ')}</p></div><ArrowRight size={18} aria-hidden="true"/></button>}<div className={cover?'hero-banner with-photo':'hero-banner'}><div><span className="eyebrow">The trip at a glance</span><h2>More moments.<br/>Less money math.</h2><p>Everything your group needs, all in one sunny place.</p><Button onClick={()=>onAdd('add-choice')}> <Plus size={18}/> Add something</Button></div>{cover?<div className="hero-photo"><img src={photoUrl(trip.id,cover.id)} alt={`${trip.stays?.find(x=>x.id===cover.stayId)?.name??trip.events.find(x=>x.id===cover.eventId)?.title??trip.name}`}/></div>:<div className="hero-graphic"><div className="hero-sun"/><div className="hero-plate"><LogoMark size={47}/></div><div className="hero-orbit orbit-one"/><div className="hero-orbit orbit-two"/></div>}</div><div className="stat-grid"><div className="stat"><span><CalendarDays size={18}/> Coming up</span><strong>{coming.length}</strong><small>planned moments</small></div><button type="button" className="stat as-button" onClick={()=>onTab('shopping')} aria-label={`Shopping list: ${due} things to buy`}><span><ShoppingBasket size={18}/> On the list</span><strong>{due}</strong><small>things to buy</small></button><button type="button" className="stat as-button" onClick={()=>onTab('expenses')} aria-label={`Receipts to review: ${pending.length}`}><span><ReceiptText size={18}/> Needs a look</span><strong>{pending.length}</strong><small>receipts to review</small></button></div><div className="two-column"><section className="card"><div className="card-head"><h2>Up next</h2><button className="text-button" onClick={()=>onTab('plan')}>See the plan <ArrowRight size={15}/></button></div>{coming.length?coming.map(e=><div className="list-row" key={e.id}><span className="list-icon"><CalendarDays size={19}/></span><div><strong>{e.title}</strong><small>{fmt(e.date)} · {e.kind}</small></div><span className="row-tail">{joiningLabel(e,trip)}</span></div>):<Empty icon={<CalendarDays/>} heading="A blank canvas" body="Add the first meal or activity and get the trip rolling." action={<Button kind="secondary" onClick={()=>onTab('plan')}>Plan something</Button>}/>}</section><section className="card"><div className="card-head"><h2>Money made simple</h2><button className="text-button" onClick={()=>onTab('balances')}>View balances <ArrowRight size={15}/></button></div>{projected.error?<p>Balances unavailable</p>:incomplete?<p>Balances are provisional. Check receipts and sync before settling.</p>:projected.transfers.length?projected.transfers.slice(0,3).map((t,i)=><div className="list-row" key={i}><span className="list-icon peach"><Wallet size={19}/></span><div><strong>{trip.families.find(f=>f.id===t.from)?.name??'Family'} pays {trip.families.find(f=>f.id===t.to)?.name??'Family'}</strong><small>Suggested settlement</small></div><b className="row-amount">{formatCurrency(t.amount,trip.currency)}</b></div>):<Empty icon={<Wallet/>} heading="All square for now" body="Once the group adds expenses, suggested repayments appear here."/>}</section></div></>;
}
function Balances({incomplete,trip,projected,save,remove,user,role,busy,overdueDays=0}:{incomplete:boolean;overdueDays?:number;trip:Trip;remove:import('./common.js').Remove;user:User|null|undefined;role:string;projected:{error?:string;values:Record<string,number>;transfers:{from:string;to:string;amount:number}[];optimal:boolean};save:import('./common.js').Save;busy:boolean}){
 const family=(id:string)=>trip.families.find(f=>f.id===id)?.name??'Unknown family';
 const [from,setFrom]=useState(''),[to,setTo]=useState(''),[amount,setAmount]=useState('');
 const [sheet,setSheet]=useState<{payment?:Payment;preset?:{from:string;to:string;amount:number}}|null>(null);
 const retry=useRef<{id:string;mutationId:string;day:string;key:string}|null>(null);
 const [paymentError,setPaymentError]=useState('');
 const recording=useRef(false);
 const record=async(e:FormEvent)=>{
  e.preventDefault();
  if(recording.current||incomplete||role==='viewer')return;
  const value=cents(amount);
  if(!from||!to||from===to||!Number.isSafeInteger(value)||value<=0){
   setPaymentError('Choose two different families and enter a positive amount with up to two decimals.');return;
  }
  const key=JSON.stringify([from,to,value]);
  if(!retry.current||retry.current.key!==key)retry.current={key,id:retry.current?.id??uid(),mutationId:uid(),day:today()};
  const {id,mutationId,day}=retry.current;
  recording.current=true;setPaymentError('');
  try{
   await save('payment',{id,from,to,amount:value,date:day,version:0},undefined,{mutationId});
   retry.current=null;setAmount('');
  }catch{setPaymentError('Could not confirm this payment. Check recorded repayments before retrying.');}
  finally{recording.current=false;}
 };
 const summary=projected.transfers.length?projected.transfers.map(t=>`${family(t.from)} pays ${family(t.to)} ${formatCurrency(t.amount,trip.currency)} ${trip.currency??'EUR'}`).join('\n'):'Everyone is settled.';
 const days=`${overdueDays} day${overdueDays===1?'':'s'}`;
 return <>{overdueDays>0&&<div className="urgent-banner" role="alert"><AlertTriangle size={22} aria-hidden="true"/><div><strong>Overdue for {days}</strong><p>{trip.name} ended on {fmt(trip.end)} and {projected.transfers.length} repayment{projected.transfers.length===1?' is':'s are'} still open. {trip.remindersOff?'Weekly reminders are paused.':'Families who owe get a reminder email every week until it is settled.'} Record each payment below once it is made.</p></div></div>}<div className="balance-banner"><div><span className="eyebrow">A fair way home</span><h2>{incomplete?'Incomplete information':projected.transfers.length?'Ready to settle':'Everyone is settled.'}</h2><p>{incomplete?'Resolve pending changes and receipts, then reconnect before settling.':projected.optimal?'These payments use the smallest number of transfers for this group.':'These payments simplify the balances; a smaller set may exist for this large group.'}</p></div><Wallet size={58}/></div><div className="two-column"><section className="card"><div className="card-head"><h2>Who pays whom</h2><button className="text-button" onClick={async()=>{await navigator.clipboard.writeText(summary);}}>Copy summary</button></div>{projected.transfers.length?projected.transfers.map((t,i)=><div className="transfer-row" key={i}><span className="number-badge">{i+1}</span><div><strong>{family(t.from)}</strong><small>pays {family(t.to)}</small>{overdueDays>0&&<span className="overdue-badge">Overdue {days}</span>}</div><b>{formatCurrency(t.amount,trip.currency)}</b><button type="button" disabled={incomplete||role==='viewer'} className="text-button row-action" onClick={()=>setSheet({preset:t})} aria-label={`Mark ${family(t.from)} to ${family(t.to)} as paid`}>Mark paid</button></div>):<Empty icon={<Check/>} heading={incomplete?'Provisional balances':'Nothing to settle'} body={incomplete?'Some entries may still be missing.':"Everyone's family balance is currently even."}/>}</section><section className="card"><div className="card-head"><h2>Family balances</h2></div>{trip.families.map(f=><div className="balance-row" key={f.id}><span className="avatar">{f.name.slice(0,1).toUpperCase()}</span><div><strong>{f.name}</strong><small>{projected.values[f.id]>0?'is owed':projected.values[f.id]<0?'owes':incomplete?'has a provisional balance':'is settled'}</small></div><b className={(projected.values[f.id]??0)>=0?'positive':'negative'}>{formatCurrency(Math.abs(projected.values[f.id]??0),trip.currency)}</b></div>)}{!trip.families.length&&<Empty icon={<Users/>} heading="Add your families" body="Family balances will appear here."/>}</section></div><section className="card narrow-card"><div className="card-head"><div><span className="eyebrow">Already paid someone?</span><h2>Record a repayment</h2></div></div><form className="inline-form" onSubmit={record}>{paymentError&&<p role="alert">{paymentError}</p>}<div className="form-row"><label>From<select value={from} onChange={e=>setFrom(e.target.value)} required><option value="">Choose family</option>{trip.families.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label><label>To<select value={to} onChange={e=>setTo(e.target.value)} required><option value="">Choose family</option>{trip.families.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label><label>Amount in {trip.currency??'EUR'}<input value={amount} onChange={e=>setAmount(e.target.value)} inputMode="decimal" placeholder={money(2500)} required/></label></div><AmountRead value={amount} currency={trip.currency}/><Button type="submit" disabled={busy||incomplete||role==='viewer'}>Record payment <Check size={17}/></Button></form></section><section className="card narrow-card"><div className="card-head"><div><span className="eyebrow">Already settled</span><h2>Recorded repayments</h2></div></div><RepaymentList trip={trip} user={user} role={role} onOpen={p=>setSheet({payment:p})}/></section>{sheet&&<RepaymentSheet trip={trip} payment={sheet.payment} preset={sheet.preset} save={save} remove={remove} busy={busy} onClose={()=>setSheet(null)}/>}</>;
}
function Scan({trip,selected,onDone,onMessage}:{trip:Trip;selected:string;onDone:()=>void;/** `fades` is for a plain confirmation; a problem stays until tapped. */onMessage:(s:string,fades?:boolean)=>void}){
 // Photos from the camera (one at a time, as often as needed) and from the library or Files (several at once); each becomes its own receipt.
 const [files,setFiles]=useState<{id:string;file:File;url:string}[]>([]),[busy,setBusy]=useState(''),[failed,setFailed]=useState(0);
 // Copy the picked files right away: the input is cleared after each pick so the same button can be used again.
 const add=(list:FileList|null)=>{const picked=[...(list??[])].filter(x=>x.type.startsWith('image/')||/\.(heic|heif|jpe?g|png|webp)$/i.test(x.name)).map(file=>({id:crypto.randomUUID(),file,url:URL.createObjectURL(file)}));if(!picked.length)return;setFailed(0);setFiles(f=>[...f,...picked]);};
 const drop=(id:string)=>setFiles(f=>{return f.filter(x=>x.id!==id);});
 const previews=useRef(new Set<string>());
 useEffect(()=>{
  const current=new Set(files.map(item=>item.url));
  for(const url of previews.current)if(!current.has(url))URL.revokeObjectURL(url);
  previews.current=current;
 },[files]);
 useEffect(()=>()=>{for(const url of previews.current)URL.revokeObjectURL(url);},[]);
 // Several photos are either one long receipt (top to bottom) or separate receipts.
 const [together,setTogether]=useState(true);
 const one=together&&files.length>1;
 const upload=async()=>{if(!files.length)return;let queued=0,sent=0;const left:typeof files=[];
  const n=(k:number)=>`${k} receipt${k===1?'':'s'}`;
  if(one){
   setBusy(`Uploading ${files.length} photos…`);
   try{const photos:File[]=[];for(const item of files)photos.push(await shrinkPhoto(item.file));const [first,...more]=photos;
    if(trusted()){await queuePhoto(selected,first,more);setBusy('');onMessage('Receipt saved on this device. It will upload when connected.');onDone();return;}
    await api.receipt(selected,first,files[0].id,more);setBusy('');onMessage(`Receipt uploaded (${files.length} photos). The fairy is reading it; review it in Expenses shortly.`,true);onDone();}
   catch(error){setBusy('');setFailed(files.length);onMessage(errorText(error,'Could not upload the receipt'));}
   return;
  }
  for(const [i,item] of files.entries()){setBusy(`Uploading ${i+1} of ${files.length}…`);
   try{const photo=await shrinkPhoto(item.file);if(trusted()){await queuePhoto(selected,photo);queued++;}else{await api.receipt(selected,photo,item.id);sent++;}}catch{left.push(item);}}
  setBusy('');
  if(left.length){setFiles(left);setFailed(left.length);onMessage(`${n(sent+queued)} uploaded; ${n(left.length)} could not be uploaded. Try ${left.length===1?'it':'them'} again.`);return;}
  onMessage(queued?`${n(queued)} saved on this device. ${queued===1?'It':'They'} will upload when you reconnect.`:`${n(sent)} uploaded. The fairy is reading ${sent===1?'it':'them'}; review ${sent===1?'it':'them'} in Expenses shortly.`);onDone();};
 return <div className="scan-form">
  <div className="upload-zone">
   <ImagePlus size={34}/><strong>{!files.length?'Add your receipts':one?`1 receipt · ${files.length} photos`:`${files.length} receipt${files.length===1?'':'s'} ready`}</strong>
   <p>A long receipt? Take it in parts, top to bottom. Or add several receipts at once.</p>
   <div className="upload-buttons">
    <label className="btn btn-secondary"><Camera size={17}/> Take photo<input type="file" aria-label="Take a photo of a receipt" accept="image/*" capture="environment" onChange={e=>{add(e.target.files);e.target.value='';}}/></label>
    <label className="btn btn-secondary"><ImagePlus size={17}/> Choose photos or files<input type="file" aria-label="Choose receipt photos or files" accept="image/*" multiple onChange={e=>{add(e.target.files);e.target.value='';}}/></label>
   </div>
  </div>
  {files.length>1&&<div className="segmented scan-kind" role="group" aria-label="These photos are">{([[true,'One long receipt'],[false,'Separate receipts']] as const).map(([v,l])=><button key={l} type="button" className={together===v?'on':''} aria-pressed={together===v} onClick={()=>setTogether(v)}>{l}</button>)}</div>}
  {files.length>1&&<p className="helper">{one?'All photos are read together as one receipt, in this order from top to bottom; overlap is fine.':'Each photo becomes its own receipt.'}</p>}
  {files.length>0&&<ul className="scan-thumbs" aria-label="Receipts to upload">{files.map((f,i)=><li key={f.id}><img src={f.url} alt={`Receipt ${i+1}`}/>{one&&<span className="scan-order" aria-hidden="true">{i+1}</span>}<button type="button" className="icon-button" aria-label={`Remove receipt ${i+1}`} onClick={()=>drop(f.id)} disabled={!!busy}><X size={16}/></button></li>)}</ul>}
  {failed>0&&<p className="form-error" role="alert">{failed} could not be uploaded. Check the connection and try again.</p>}
  <Button onClick={upload} disabled={!files.length||!!busy}>{busy||(one?`Read 1 receipt (${files.length} photos)`:files.length>1?`Read ${files.length} receipts`:'Extract items')} <Camera size={17}/></Button>
  <p className="helper">AI suggestions stay as a draft until you check and confirm them.</p>
 </div>;
}

/** Packing and shopping share one tab; this switches between them and shows what is still open on each. */
function ListSwitch({trip,tab,onTab}:{trip:Trip;tab:Tab;onTab:(t:Tab)=>void}){
 const toPack=(trip.gear??[]).filter(i=>!i.packed).length,toBuy=trip.shopping.filter(i=>!i.done).length;
 return <div className="segmented list-switch" role="group" aria-label="Lists">{([['packing',Luggage,'Packing',toPack],['shopping',ShoppingBasket,'Shopping',toBuy]] as const).map(([key,Icon,label,count])=><button key={key} type="button" className={tab===key?'on':''} aria-pressed={tab===key} onClick={()=>onTab(key)}><Icon size={16} aria-hidden="true"/>{label}{count>0&&<small aria-hidden="true">{count}</small>}</button>)}</div>;
}

/** Small notes at the bottom of the screen that fade by themselves; tap to dismiss. */
function LiveNotices({notices,onDismiss}:{notices:{id:string;text:string}[];onDismiss:(id:string)=>void}){
 return <div className="live-notices" role="status" aria-live="polite">{notices.map(n=><button type="button" key={n.id} className="live-notice" onClick={()=>onDismiss(n.id)}><ShoppingCart size={16} aria-hidden="true"/><span>{n.text}</span></button>)}</div>;
}
