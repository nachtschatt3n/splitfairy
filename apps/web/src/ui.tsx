import {isLanguage} from '../../../packages/domain/src/languages.js';
import {countMessage} from './counts.js';
import {LanguagePicker,LanguageOptions,useLanguage,saveLanguage} from './language.js';
import {t as tr,locale} from './i18n.js';
import {useCallback,useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {AlertTriangle,ArrowLeft,ArrowRight,BedDouble,Camera,Luggage,ListChecks,CalendarDays,Check,ChevronDown,CloudOff,CloudUpload,Coins,ImagePlus,LayoutDashboard,Mail,Menu,Plane,Plus,ReceiptText,Settings2,ShoppingBasket,ShoppingCart,Users,Wallet,Wifi, X} from 'lucide-react';
import {formatCurrency} from './currency.js';
import {api,ApiError,photoUrl} from './api.js';
import {Statements} from './statements.js';
import {Invitations} from './access.js';
import {openAccount,lockDevice,trustedKey,lastTripKey,trusted,forgetTrip,cachedTrip,clearOffline,localDb,pendingFor,photoCount,queue,queuePhoto,SessionExpired,shrinkPhoto,syncTrip,takeRejectedPhotos,unsyncedCount} from './offline.js';
import {ReceiptReview} from './receipt-review.js';
import {Button,Empty,Logo,LogoMark,Notice,ThemePicker,cents,fmt,money,today,uid,getDisplay,setDisplay,type DisplaySettings,BackToClose,whenHistorySettled} from './common.js';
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
import {overlay} from './overlay.js';
import type {Command,Event,Expense,Payment,Person,Receipt,Trip,TripView,User} from '../../../packages/domain/src/model.js';
const blankTrip:Trip={id:'',name:'',start:'',end:'',version:0,archived:false,families:[],people:[],events:[],shopping:[],gear:[],transport:[],stays:[],legs:[],expenses:[],payments:[],receipts:[],activity:[]};
const ACTIVITY_NOUNS:Record<string,string>={family:'a family',person:'a person',event:'a plan',shopping:'a shopping item',gear:'a packing item',transport:'a car or flight',photo:'a photo',stay:'a stay',leg:'a travel leg',expense:'an expense',payment:'a repayment',trip:'the trip',receipt:'a receipt'};
const ACTIVITY_VERBS:Record<string,string>={add:'added',save:'updated',delete:'removed',retry:'retried',manual:'opened for manual review',dismiss:'discarded'};
/** Stored activity is "<action> <entity>"; show it as a sentence. */
function describeActivity(description:string){const [action,entity]=description.split(' ');const noun=tr(ACTIVITY_NOUNS[entity]??entity),verb=tr(ACTIVITY_VERBS[action]??action);
 return locale()==='de-DE'?`hat ${noun} ${verb}`:`${verb} ${noun}`;}
export function App(){
 const [user,setUser]=useState<User|null|undefined>(undefined),[trips,setTrips]=useState<(Pick<Trip,'id'|'name'|'start'|'end'|'archived'|'theme'|'currency'>&{cover?:string|null})[]>([]),[selected,setSelected]=useState<string|null>(()=>{const r=parseRoute(location.pathname);return r?r.tripId:null;}),[view,setView]=useState<TripView|null>(null),[tab,setTab]=useState<Tab>(()=>parseRoute(location.pathname)?.tab??'today'),[modal,setModal]=useState<string|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[offline,setOffline]=useState(!navigator.onLine),[pending,setPending]=useState(0),[conflicts,setConflicts]=useState(0),[refreshKey,setRefreshKey]=useState(0),[signedOut,setSignedOut]=useState(false),[naming,setNaming]=useState(false),[newTheme,setNewTheme]=useState('classic');
 const trip=view?.trip??blankTrip;
 const {preference,setSession,clearSessionFor,loginChoice}=useLanguage(user,!user&&view&&!signedOut?localDb.owner:undefined);
 const picker=<LanguagePicker preference={preference} onSelect={async value=>{
  if(!user){setSession(value);return;}
  const updated=await saveLanguage(user.id,value);
  clearSessionFor(user.id);
  setUser(prev=>prev?.id===user.id?updated:prev);
 }}/>;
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
  revision.current++;selectedRef.current=id;setSelected(id);setView(null);setModal(null);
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
   setView(next);setOffline(false);
   if(next.role==='viewer'||next.trip.archived)setModal(m=>m==='scan'||m==='add-choice'?null:m);
   if(takeRejectedPhotos())setMessage(tr("A receipt needs attention. Open People to review or retry it."));
  }catch(error){
   if(!current())return;
   if(error instanceof SessionExpired||error instanceof ApiError&&error.status===401){
    await lockDevice(db.owner).catch(()=>{});if(!current())return;openAccount('');setUser(null);setSignedOut(true);setView(null);setTrips([]);setModal(null);setNotices([]);
    setMessage(tr("Sign in again to sync your changes."));return;
   }
   if(error instanceof ApiError&&error.tripDenied){
    switchTo(null);setTrips(prev=>prev.filter(t=>t.id!==id));setMessage(tr("You no longer have access to this trip."));
    await forgetTrip(id);return;
   }
   const cached=await cachedTrip(id);
   if(cached){
    const commands=(await pendingFor(id)).filter(e=>e.state==='pending').map(e=>e.command);
    if(current())setView({...cached,trip:overlay(cached.trip,commands)});
   }else if(current()){switchTo(null);setMessage(tr("Trip unavailable. Reconnect to load it."));}
   if(current())setOffline(true);
  }
  if(!current())return;
  const items=await pendingFor(id),photos=await photoCount(id);
  if(current()){setPending(items.length+photos);setConflicts(items.filter(i=>i.state!=='pending').length);}
 },[]);
 const enter=async(u:User,firstLogin=false)=>{
  // Apply a manual sign-in choice only for a newly created account.
  if(firstLogin&&!u.language&&loginChoice&&!user){
   try{u=await saveLanguage(u.id,loginChoice);}
   catch{setMessage(tr('Could not save language. Please reconnect.'));}
  }
  const previous=localStorage.getItem(trustedKey);
  if(previous&&previous!==u.id)await lockDevice(previous);
  openAccount(u.id);
  setView(null);setTrips([]);setUser(u);setSignedOut(false);
  const db=localDb;
  const rows=await api.trips();
  if(db!==localDb)return;
  setTrips(rows);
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
  });
  return()=>{live=false;};
 },[]);

 // Confirmations fade on their own; problems stay until tapped.
 const [confirmation,setConfirmation]=useState<string|null>(null);
 function confirmAction(text:string){setMessage(text);setConfirmation(text);}
 useEffect(()=>{
  if(!confirmation)return;
  if(confirmation!==message){setConfirmation(null);return;}
  const timer=setTimeout(()=>{setMessage('');setConfirmation(null);},3500);
  return ()=>clearTimeout(timer);
 },[message,confirmation]);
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
 /** Back to the trip list; the trip menu only makes sense inside a trip. */
 const showTrips=async()=>{switchTo(null);const db=localDb;try{const rows=await api.trips();if(db===localDb)setTrips(rows);}catch{}};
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
  setPending(items.length+photos);
 };
 // Quiet saves (a tick that lands a moment later) leave open dialogs, the busy state and the note alone.
 const run=async(command:Command,quiet=false,requireSuccess=false)=>{
  const mustConfirm=requireSuccess||command.entity==='payment'&&command.action==='save';
  const unavailable=(message:string)=>{setMessage(message);if(mustConfirm)throw new Error(message);return false;};
  if(!selected||selected!==trip.id||selected!==selectedRef.current)return unavailable(tr("Reopen the trip to save."));
  if(view?.role==='viewer'||(trip.archived&&command.entity!=='trip'))return unavailable(tr("This trip is read-only."));
  if(command.entity==='payment'&&command.action==='save'&&!status.valid)return unavailable(tr("Resolve invalid balances before recording a payment."));
  const id=selected,db=localDb;
  if(!quiet){setBusy(true);setMessage('');}
  try{
   if(trusted()){await queue(id,command);await showLocal(id);}
   else{
    const next=await api.command(id,command);
    if(db!==localDb||selectedRef.current!==id)return false;
    setView(prev=>prev&&prev.trip.version>next.trip.version?prev:next);
   }
   if(db!==localDb||selectedRef.current!==id)return false;
   if(!quiet||offline)confirmAction(offline?tr("Saved on this device. It will sync when you reconnect."):tr("Saved."));
   if(!quiet)setModal(null);setRefreshKey(x=>x+1);
  }catch(error){
   setMessage(error instanceof Error?error.message:tr("Could not save"));
   if(mustConfirm)throw error;
   void refresh(id);return false;
  }
  finally{if(!quiet)setBusy(false);}
  void refresh(id);return true;
 };
 const save=(entity:Command['entity'],value:any,existing?:{version:number},opts?:{quiet?:boolean;mutationId?:string;requireSuccess?:boolean})=>run({mutationId:opts?.mutationId??uid(),entity,action:'save',expectedVersion:existing?.version??0,value},opts?.quiet,opts?.requireSuccess);
 const remove=(entity:Command['entity'],existing:{id:string;version:number})=>run({mutationId:uid(),entity,action:'delete',expectedVersion:existing.version,value:{id:existing.id}});
 // Place photos go straight to the server (they are not queued offline like receipts).
 const photoActions:PhotoActions={userId:user?.id??'',organizer:view?.role==='organizer',
  add:async(place,files)=>{if(!selected)return;if(!navigator.onLine)throw new Error(tr("Adding photos needs a connection. Try again when you are back online."));
   for(const file of files)await api.photo(selected,placeTarget(place),await shrinkPhoto(file),crypto.randomUUID());
   await refresh(selected);setMessage(files.length===1?tr("Photo added."):tr("{value} photos added.",{value:files.length}));},
  refresh:async()=>{if(selected)await refresh(selected);},
  remove:async photo=>{if(!selected)return;try{await api.deletePhoto(selected,photo.id);await refresh(selected);setMessage(tr("Photo removed."));}catch(error){setMessage(error instanceof Error?error.message:tr("The photo could not be removed."));}}};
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
 const updateReady=useAppUpdate(!!modal||busy);
 // A short note when another family grabs something off the shopping list ("Wolf grabbed Butter").
 const [notices,setNotices]=useState<{id:string;text:string}[]>([]);
 const seenShop=useRef<{trip:string;items:Map<string,boolean>}|null>(null);
 useEffect(()=>{
  if(!view)return;const current=view.trip,mine=current.people.find(p=>p.email&&p.email===user?.email)?.familyId??null;
  const before=seenShop.current;seenShop.current={trip:current.id,items:new Map(current.shopping.map(i=>[i.id,i.done]))};
  if(!before||before.trip!==current.id)return;
  const grabbed=current.shopping.filter(i=>i.done&&before.items.get(i.id)===false&&i.boughtBy&&i.boughtBy!==mine);
  if(!grabbed.length)return;
  const fresh=grabbed.map(i=>({id:`${i.id}-${i.version}`,text:tr("{value} grabbed {other}",{value:current.families.find(f=>f.id===i.boughtBy)?.name??tr("Someone"),other:i.text})}));
  setNotices(n=>[...n.filter(x=>!fresh.some(f=>f.id===x.id)),...fresh].slice(-3));
  for(const f of fresh)setTimeout(()=>setNotices(n=>n.filter(x=>x.id!==f.id)),5000);
 },[view,user?.email]);
 const openPlan=(sheet:PlanSheet)=>{setTab('plan');setModal(null);setPlanIntent(i=>({sheet,n:(i?.n??0)+1}));};
 const combineReceipts=async(ids:string[])=>{if(!selected)return false;setBusy(true);try{await api.mergeReceipts(selected,ids);await refresh(selected);setMessage(tr("Combined {value} photos into one receipt. The fairy is reading it again.",{value:ids.length}));return true;}catch(error){setMessage(error instanceof Error?error.message:tr("Could not combine the receipts"));return false;}finally{setBusy(false);}};
 const receiptAction=async(id:string,action:'retry'|'manual'|'dismiss')=>{if(!selected)return;setBusy(true);try{await api.receiptAction(selected,id,action);await refresh(selected);(action==='manual'?setMessage:confirmAction)(action==='retry'?tr("Trying that receipt again."):action==='manual'?tr("Enter the items and total from the receipt."):tr("Receipt removed from the inbox."));}catch(error){setMessage(error instanceof Error?error.message:tr("Could not update the receipt"));}finally{setBusy(false);}};
 const logout=async()=>{const unsynced=await unsyncedCount(true);if(unsynced&&!window.confirm(countMessage("logout",unsynced)))return;try{await api.logout();}catch{setMessage(tr("Reconnect to sign out safely."));return;}switchTo(null);await clearOffline();openAccount('');setTrips([]);setUser(null);setSignedOut(true);setView(null);setSelected(null);};

 const onTrip=async(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();const fd=new FormData(e.currentTarget);setBusy(true);try{const t=await api.createTrip(String(fd.get('name')),String(fd.get('start')),String(fd.get('end')),String(fd.get('theme')||'classic'),fd.get('currency')==='USD'?'USD':'EUR');setTrips(await api.trips());await selectTrip(t.id);setModal(null);}catch(error){setMessage(error instanceof Error?error.message:tr("Could not create trip"));}finally{setBusy(false);}};
 const onInvite=async(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();if(!selected)return;const fd=new FormData(e.currentTarget);setBusy(true);try{const invitationLanguage=fd.get('language');await api.invite(selected,String(fd.get('email')),fd.get('role')==='viewer'?'viewer':'member',isLanguage(invitationLanguage)?invitationLanguage:'en');await refresh(selected);confirmAction(tr("Invitation sent. They must accept it before they can open this trip."));setModal(null);}catch(error){setMessage(error instanceof Error?error.message:tr("Could not invite"));}finally{setBusy(false);}};
 const projected={values:status.balances,transfers:status.transfers,optimal:status.optimal,
  error:status.valid?'':tr("invalid ledger or missing historical allocations")};
 if(user===undefined)return <Loading label={tr("Gathering your trip…")}/>;
 if(magicToken)return <MagicLogin picker={!user&&picker} token={magicToken} signedInAs={user?.email} onCancel={()=>setMagicToken(null)} onSignedIn={async u=>{const {isNew,...plain}=u;setMagicToken(null);setMessage('');localStorage.setItem('splitfairy-session-change',uid());await enter(plain,!!isNew);if(isNew)setNaming(true);}}/>;
 // Signing in again keeps this device's unsynced changes; they replay once the session is back.
 if((!user&&!view)||signedOut)return <SignIn picker={picker} initialNotice={message||undefined} onSignedIn={async u=>{const {isNew,...plain}=u;setMessage('');localStorage.setItem('splitfairy-session-change',uid());await enter(plain,!!isNew);if(isNew)setNaming(true);}}/>;
 if(selected&&view?.trip.id!==selected)return <Loading label={tr("Loading the trip…")}/>;
 const incomplete=offline||pending>0||trip.receipts.some(r=>['queued','processing','review','failed'].includes(r.status))||trip.expenses.some(e=>e.status==='draft');
 const viewer=view?.role==='viewer';
 return <div className="shell"><aside className="sidebar"><Logo/><button type="button" className="trip-switch" onClick={()=>void showTrips()} aria-label={selected?tr('Switch trip, current: {name}',{name:trip.name}):tr("All trips")}><span className="eyebrow">{selected?tr("Your vacation"):tr("Trips")}</span><strong>{selected?trip.name:tr("All trips")}</strong><small>{selected?tr("Switch trip"):tr("Choose a trip")}</small></button>{selected&&<nav className="nav">{([['today',LayoutDashboard,tr("Today")],['plan',CalendarDays,tr("The plan")],['packing',ListChecks,tr("Lists")],['expenses',ReceiptText,tr("Expenses")],['balances',Wallet,tr("Balances")],['people',Users,tr("People & settings")]] as const).map(([key,Icon,label])=><button key={key} className={onList(key)?'nav-link active':'nav-link'} aria-label={label} title={label} aria-current={onList(key)?'page':undefined} onClick={()=>openTab(key)}><Icon size={20}/><span>{label}</span>{key==='balances'&&overdueDays>0&&<i className="nav-alert" aria-hidden="true"/>}</button>)}</nav>}<div className="sidebar-bottom"><div className="side-note"><LogoMark size={18}/><span>{tr("Little details, fairly shared.")}</span></div><span className="small-user">{user?.name??tr("Offline guest")}</span><button className="text-button" onClick={logout}>{tr("Sign out")}</button></div></aside><div className="main-wrap"><header className={`topbar${selected?'':' no-trip'}`}><div className="mobile-logo"><Logo/></div>{selected&&<button className="trip-chip" onClick={()=>void showTrips()} aria-label={tr('Switch trip, current: {name}',{name:trip.name})}><span>{trip.name}</span><ChevronDown size={16}/></button>}<div className="breadcrumb">{selected?trip.name:tr("Your vacations")} <span>/</span> {tab==='today'?tr("Overview"):tab==='plan'?tr("Plan"):tab==='packing'?tr("Packing"):tab==='shopping'?tr("Shopping"):tab==='expenses'?tr("Expenses"):tab==='balances'?tr("Balances"):tr("People")}</div><div className="top-actions">{!selected&&user&&picker}{selected&&<><span className={`sync-indicator ${offline?'offline':''}`}>{offline?<CloudOff size={16}/>:pending?<CloudUpload size={16}/>:<Wifi size={16}/>}<span>{offline?tr("Offline"):conflicts?tr("{value} conflicts",{value:conflicts}):pending?tr("{value} pending",{value:pending}):tr("All synced")}</span></span>{!viewer&&!trip.archived&&<Button onClick={()=>setModal('add-choice')}> <Plus size={18}/> {tr("Add new")}</Button>}</>}</div></header><main className="content">{updateReady&&<UpdateBanner/>}<TickProvider>
 {!selected?<><Invitations key={user?.id} reload={showTrips}/><TripList canCreate={!!user?.admin||signupOpen} user={user} trips={trips} message={message} onDismiss={()=>setMessage('')} onOpen={id=>void selectTrip(id)} onCreate={()=>setModal('new-trip')} onLogout={()=>void logout()}/></>:
 <><div className="page-heading"><div><div className="eyebrow">{trip.start&&trip.end?`${fmt(trip.start)} – ${fmt(trip.end)}`:tr("A trip together")}</div><h1>{tab==='today'?<>{tr("Hello,")} <em>{user?.name?.split(' ')[0]??tr('traveler')}.</em></>:tab==='plan'?tr("The plan"):tab==='packing'?tr("Who brings what"):tab==='shopping'?tr("What we need"):tab==='expenses'?tr("Every little thing"):tab==='balances'?tr("Settle up together"):tr("Your people")}</h1><p>{tab==='today'?tr("Here's what's happening in {value}.",{value:trip.name}):tab==='plan'?tr("Meals, moments, and everything in between."):tab==='packing'?tr("Shared things to pack, so nothing is forgotten and nothing comes twice."):tab==='shopping'?tr("One list for the supermarket, the market and every meal."):tab==='expenses'?tr("Track what everyone paid and how it was shared."):tab==='balances'?tr("A clear picture of where everyone stands."):tr("The families and friends making this trip.")}</p></div><div className="heading-art"><LogoMark size={34}/></div></div>{message&&<div className="toast" onClick={()=>setMessage('')}>{message}<X size={16}/></div>}{trip.archived&&<Notice>{tr("This trip is archived and read-only.")}{view?.role==='organizer'?tr("Unarchive it in People → Trip settings to make changes."):''}</Notice>}{conflicts>0&&<Notice>{tr("Some offline changes could not be applied. Open People & settings to review them.")}</Notice>}
 {tab==='balances'&&<p className="helper">{tr("Check that everyone has synced. Entries on other offline devices may be missing.")}</p>}{viewer&&<Notice>{tr("You have read-only access to this trip.")}</Notice>}{projected.error&&<Notice>{tr("Balances can’t be calculated right now (")}{projected.error}{tr("). Nothing is lost; ask the organizer to check the latest changes.")}</Notice>}{tab==='today'&&<Today incomplete={incomplete} trip={trip} projected={projected} overdueDays={overdueDays} onAdd={setModal} onTab={setTab}/>}<div style={{display:tab==='plan'?'block':'none'}}><Plan key={trip.id} myFamily={trip.people.find(p=>p.email&&p.email===user?.email)?.familyId??null} routeDay={planDay} onDayChange={setPlanDay} trip={trip} save={save} remove={remove} busy={busy} photos={photoActions} who={{id:user?.id??'',organizer:view?.role==='organizer'}} intent={planIntent} onOpenShopping={()=>setTab('shopping')} onAddBill={eventId=>{setTab('expenses');setAddExpense({eventId});}}/></div>{isList&&<ListSwitch trip={trip} tab={tab} onTab={setTab}/>}{tab==='shopping'&&view&&<ShoppingList key={trip.id} trip={trip} myFamily={trip.people.find(p=>p.email&&p.email===user?.email)?.familyId??null} save={save} remove={remove} busy={busy}/>}{tab==='packing'&&view&&<Packing key={trip.id} trip={trip} user={user} save={save} remove={remove} busy={busy}/>}{tab==='expenses'&&<Expenses addRequested={addExpense} onAddHandled={()=>setAddExpense(null)} trip={trip} user={user} role={view?.role??'member'} save={save} onScan={()=>setModal('scan')} onReceiptAction={receiptAction} onCombine={combineReceipts} busy={busy}/>} {tab==='balances'&&!projected.error&&<Balances incomplete={incomplete} overdueDays={overdueDays} trip={trip} projected={projected} save={save} remove={remove} user={user} role={view?.role??'member'} busy={busy}/>} {tab==='balances'&&!projected.error&&!incomplete&&<Statements key={trip.id} trip={trip}/>}{tab==='people'&&!view&&<p className="helper" role="status">{tr("Loading the trip…")}</p>}{tab==='people'&&view&&<People languagePicker={user?picker:null} onSignupChange={setSignupOpen} onDisplay={next=>{setDisplay(next);setDisplayState(next);}} trip={trip} view={view} user={user} onRename={()=>setNaming(true)} onLogout={logout} save={save} remove={remove} describeActivity={describeActivity} onTripDeleted={()=>{setMessage(tr("Trip deleted."));void showTrips();}} onMessage={setMessage} onInvite={()=>setModal('invite')} pending={pending} selected={selected!} onRefresh={()=>refresh(selected!)} busy={busy}/>}</>}
 </TickProvider></main><LiveNotices notices={notices} onDismiss={id=>setNotices(n=>n.filter(x=>x.id!==id))}/>{selected&&<nav className="mobile-nav" aria-label={tr("Trip sections")}>{([['today',LayoutDashboard,tr("Today")],['plan',CalendarDays,tr("Plan")],['packing',ListChecks,tr("Lists")],['expenses',ReceiptText,tr("Spend")],['balances',Wallet,tr("Settle")],['people',Users,tr("People")]] as const).map(([key,Icon,label])=><button key={key} className={onList(key)?'active':''} aria-current={onList(key)?'page':undefined} onClick={()=>openTab(key)}><Icon size={20}/><span>{label}</span>{key==='balances'&&overdueDays>0&&<i className="nav-alert" aria-hidden="true"/>}</button>)}</nav>}</div>
 {modal&&<div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget)setModal(null);}}><BackToClose onClose={()=>setModal(null)}/><div className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div className="modal-head"><div><span className="eyebrow">Splitfairy</span><h2 id="modal-title">{modal==='new-trip'?tr("New vacation"):modal==='invite'?tr("Invite someone"):modal==='scan'?tr("Scan a receipt"):tr("Add to your trip")}</h2></div><button className="icon-button" onClick={()=>setModal(null)} aria-label={tr("Close")}><X/></button></div>{modal==='new-trip'?<form className="form-stack" onSubmit={onTrip}><label>{tr("Where are we going?")}<input name="name" placeholder={tr("Summer in Italy")} required autoFocus/></label><div className="form-row"><label>{tr("First day")}<input type="date" name="start" defaultValue={today()} required/></label><label>{tr("Last day")}<input type="date" name="end" defaultValue={today()} required/></label></div><label>{tr("Trip currency")}<select name="currency" defaultValue="EUR"><option value="EUR">{tr("Euro (EUR)")}</option><option value="USD">{tr("US dollar (USD)")}</option></select></label><p className="helper">{tr("Choose the currency for all expenses and repayments. It is fixed when you create the trip.")}</p><ThemePicker value={newTheme} onChange={setNewTheme}/><Button type="submit" disabled={busy}>{tr("Create vacation")} <ArrowRight size={17}/></Button></form>:modal==='invite'?<form className="form-stack" onSubmit={onInvite}><p>{tr("They must sign in and accept this trip invitation within seven days.")}</p><label>{tr("Access")}<select name="role"><option value="member">{tr("Member · can add expenses")}</option><option value="viewer">{tr("Viewer · read only")}</option></select></label><label>{tr("Invitation language")}<select name="language" defaultValue="en"><LanguageOptions/></select><small>{tr("An existing account preference takes priority.")}</small></label><label>{tr("Email address")}<input type="email" name="email" required placeholder="friend@example.com"/></label><Button type="submit" disabled={busy}>{tr("Send invitation")} <Mail size={17}/></Button></form>:modal==='scan'?<Scan trip={trip} selected={selected!} onDone={()=>{setModal(null);refresh(selected!);setTab('expenses');}} onMessage={setMessage} onSuccess={confirmAction}/>:<div className="choice-grid"><button onClick={()=>{setTab('expenses');setModal(null);setAddExpense({});}}><Coins/><strong>{tr("Add an expense")}</strong><span>{tr("Record what you paid")}</span></button><button onClick={()=>{setModal('scan');}}><ImagePlus/><strong>{tr("Scan a receipt")}</strong><span>{tr("Let the fairy do the first pass")}</span></button><button onClick={()=>openPlan('event')}><CalendarDays/><strong>{tr("Plan a meal or activity")}</strong><span>{tr("Put it on the day's timeline")}</span></button><button onClick={()=>openPlan('leg')}><Plane/><strong>{tr("Add travel")}</strong><span>{tr("A flight or a drive")}</span></button><button onClick={()=>openPlan('stay')}><BedDouble/><strong>{tr("Add stay")}</strong><span>{tr("Where you sleep, and what it costs")}</span></button><button onClick={()=>{setTab('shopping');setModal(null);}}><ShoppingBasket/><strong>{tr("Add to shopping")}</strong><span>{tr("Groceries and supplies")}</span></button></div>}</div></div>}
 {naming&&user&&<NameSheet user={user} onClose={()=>setNaming(false)} onSaved={u=>{setUser(u);setNaming(false);confirmAction(tr('Welcome, {name}!',{name:u.name.split(' ')[0]}));}}/>}
 </div>;
}
function Today({incomplete,trip,projected,onAdd,onTab,overdueDays=0}: {incomplete:boolean;overdueDays?:number;trip:Trip;projected:{error?:string;values:Record<string,number>;transfers:{from:string;to:string;amount:number}[];optimal:boolean};onAdd:(s:string)=>void;onTab:(s:Tab)=>void}){
 const coming=trip.events.filter(e=>e.date>=today()).sort((a,b)=>a.date.localeCompare(b.date)).slice(0,3);
 const pending=trip.receipts.filter(r=>r.status==='review'||r.status==='failed');
 const due=trip.shopping.filter(s=>!s.done).length;
 const cover=trip.photos?.[0];
 return <>{overdueDays>0&&<button type="button" className="urgent-banner as-button" onClick={()=>onTab('balances')}><AlertTriangle size={22} aria-hidden="true"/><div><strong>{tr("Settle up: overdue")} {countMessage("days",overdueDays)}</strong><p>{projected.transfers.map(t=>tr("{value} owes {other} {amount}",{value:trip.families.find(f=>f.id===t.from)?.name??tr("A family"),other:trip.families.find(f=>f.id===t.to)?.name??tr("another family"),amount:formatCurrency(t.amount,trip.currency)})).join(' · ')}</p></div><ArrowRight size={18} aria-hidden="true"/></button>}<div className={cover?'hero-banner with-photo':'hero-banner'}><div><span className="eyebrow">{tr("The trip at a glance")}</span><h2>{tr("More moments.")}<br/>{tr("Less money math.")}</h2><p>{tr("Everything your group needs, all in one sunny place.")}</p><Button onClick={()=>onAdd('add-choice')}> <Plus size={18}/> {tr("Add something")}</Button></div>{cover?<div className="hero-photo"><img src={photoUrl(trip.id,cover.id)} alt={`${trip.stays?.find(x=>x.id===cover.stayId)?.name??trip.events.find(x=>x.id===cover.eventId)?.title??trip.name}`}/></div>:<div className="hero-graphic"><div className="hero-sun"/><div className="hero-plate"><LogoMark size={47}/></div><div className="hero-orbit orbit-one"/><div className="hero-orbit orbit-two"/></div>}</div><div className="stat-grid"><div className="stat"><span><CalendarDays size={18}/> {tr("Coming up")}</span><strong>{coming.length}</strong><small>{tr("planned moments")}</small></div><button type="button" className="stat as-button" onClick={()=>onTab('shopping')} aria-label={tr("Shopping list: {value} things to buy",{value:due})}><span><ShoppingBasket size={18}/> {tr("On the list")}</span><strong>{due}</strong><small>{tr("things to buy")}</small></button><button type="button" className="stat as-button" onClick={()=>onTab('expenses')} aria-label={tr("Receipts to review: {value}",{value:pending.length})}><span><ReceiptText size={18}/> {tr("Needs a look")}</span><strong>{pending.length}</strong><small>{tr("receipts to review")}</small></button></div><div className="two-column"><section className="card"><div className="card-head"><h2>{tr("Up next")}</h2><button className="text-button" onClick={()=>onTab('plan')}>{tr("See the plan")} <ArrowRight size={15}/></button></div>{coming.length?coming.map(e=><div className="list-row" key={e.id}><span className="list-icon"><CalendarDays size={19}/></span><div><strong>{e.title}</strong><small>{fmt(e.date)} · {e.kind}</small></div><span className="row-tail">{joiningLabel(e,trip)}</span></div>):<Empty icon={<CalendarDays/>} heading={tr("A blank canvas")} body={tr("Add the first meal or activity and get the trip rolling.")} action={<Button kind="secondary" onClick={()=>onTab('plan')}>{tr("Plan something")}</Button>}/>}</section><section className="card"><div className="card-head"><h2>{tr("Money made simple")}</h2><button className="text-button" onClick={()=>onTab('balances')}>{tr("View balances")} <ArrowRight size={15}/></button></div>{projected.error?<p>{tr("Balances unavailable")}</p>:incomplete?<p>{tr("Balances are provisional. Check receipts and sync before settling.")}</p>:projected.transfers.length?projected.transfers.slice(0,3).map((t,i)=><div className="list-row" key={i}><span className="list-icon peach"><Wallet size={19}/></span><div><strong>{trip.families.find(f=>f.id===t.from)?.name??tr("Family")} {tr("pays")} {trip.families.find(f=>f.id===t.to)?.name??tr("Family")}</strong><small>{tr("Suggested settlement")}</small></div><b className="row-amount">{formatCurrency(t.amount,trip.currency)}</b></div>):<Empty icon={<Wallet/>} heading={tr("All square for now")} body={tr("Once the group adds expenses, suggested repayments appear here.")}/>}</section></div></>;
}
function Balances({incomplete,trip,projected,save,remove,user,role,busy,overdueDays=0}:{incomplete:boolean;overdueDays?:number;trip:Trip;remove:import('./common.js').Remove;user:User|null|undefined;role:string;projected:{error?:string;values:Record<string,number>;transfers:{from:string;to:string;amount:number}[];optimal:boolean};save:import('./common.js').Save;busy:boolean}){
 const family=(id:string)=>trip.families.find(f=>f.id===id)?.name??tr("Unknown family");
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
   setPaymentError(tr("Choose two different families and enter a positive amount with up to two decimals."));return;
  }
  const key=JSON.stringify([from,to,value]);
  if(!retry.current||retry.current.key!==key)retry.current={key,id:retry.current?.id??uid(),mutationId:uid(),day:today()};
  const {id,mutationId,day}=retry.current;
  recording.current=true;setPaymentError('');
  try{
   await save('payment',{id,from,to,amount:value,date:day,version:0},undefined,{mutationId});
   retry.current=null;setAmount('');
  }catch{setPaymentError(tr("Could not confirm this payment. Check recorded repayments before retrying."));}
  finally{recording.current=false;}
 };
 const summary=projected.transfers.length?projected.transfers.map(t=>tr("{value} pays {other} {amount} {currency}",{value:family(t.from),other:family(t.to),amount:formatCurrency(t.amount,trip.currency),currency:trip.currency??'EUR'})).join('\n'):tr("Everyone is settled.");
 const days=countMessage("days",overdueDays);
 return <>{overdueDays>0&&<div className="urgent-banner" role="alert"><AlertTriangle size={22} aria-hidden="true"/><div><strong>{tr("Overdue for")} {days}</strong><p>{tr(projected.transfers.length===1?"{trip} ended on {date} and {count} repayment is still open.":"{trip} ended on {date} and {count} repayments are still open.",{trip:trip.name,date:fmt(trip.end),count:projected.transfers.length})} {trip.remindersOff?tr("Weekly reminders are paused."):tr("Families who owe get a reminder email every week until it is settled.")} {tr("Record each payment below once it is made.")}</p></div></div>}<div className="balance-banner"><div><span className="eyebrow">{tr("A fair way home")}</span><h2>{incomplete?tr("Incomplete information"):projected.transfers.length?tr("Ready to settle"):tr("Everyone is settled.")}</h2><p>{incomplete?tr("Resolve pending changes and receipts, then reconnect before settling."):projected.optimal?tr("These payments use the smallest number of transfers for this group."):tr("These payments simplify the balances; a smaller set may exist for this large group.")}</p></div><Wallet size={58}/></div><div className="two-column"><section className="card"><div className="card-head"><h2>{tr("Who pays whom")}</h2><button className="text-button" onClick={async()=>{await navigator.clipboard.writeText(summary);}}>{tr("Copy summary")}</button></div>{projected.transfers.length?projected.transfers.map((t,i)=><div className="transfer-row" key={i}><span className="number-badge">{i+1}</span><div><strong>{family(t.from)}</strong><small>{tr("pays")} {family(t.to)}</small>{overdueDays>0&&<span className="overdue-badge">{tr("Overdue")} {days}</span>}</div><b>{formatCurrency(t.amount,trip.currency)}</b><button type="button" disabled={incomplete||role==='viewer'} className="text-button row-action" onClick={()=>setSheet({preset:t})} aria-label={tr("Mark {value} to {other} as paid",{value:family(t.from),other:family(t.to)})}>{tr("Mark paid")}</button></div>):<Empty icon={<Check/>} heading={incomplete?tr("Provisional balances"):tr("Nothing to settle")} body={incomplete?tr("Some entries may still be missing."):tr("Everyone's family balance is currently even.")}/>}</section><section className="card"><div className="card-head"><h2>{tr("Family balances")}</h2></div>{trip.families.map(f=><div className="balance-row" key={f.id}><span className="avatar">{f.name.slice(0,1).toUpperCase()}</span><div><strong>{f.name}</strong><small>{projected.values[f.id]>0?tr("is owed"):projected.values[f.id]<0?tr('owes'):incomplete?tr("has a provisional balance"):tr("is settled")}</small></div><b className={(projected.values[f.id]??0)>=0?'positive':'negative'}>{formatCurrency(Math.abs(projected.values[f.id]??0),trip.currency)}</b></div>)}{!trip.families.length&&<Empty icon={<Users/>} heading={tr("Add your families")} body={tr("Family balances will appear here.")}/>}</section></div><section className="card narrow-card"><div className="card-head"><div><span className="eyebrow">{tr("Already paid someone?")}</span><h2>{tr("Record a repayment")}</h2></div></div><form className="inline-form" onSubmit={record}>{paymentError&&<p role="alert">{paymentError}</p>}<div className="form-row"><label>{tr("From")}<select value={from} onChange={e=>setFrom(e.target.value)} required><option value="">{tr("Choose family")}</option>{trip.families.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label><label>{tr("To")}<select value={to} onChange={e=>setTo(e.target.value)} required><option value="">{tr("Choose family")}</option>{trip.families.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label><label>{tr("Amount in")} {trip.currency??'EUR'}<input value={amount} onChange={e=>setAmount(e.target.value)} inputMode="decimal" placeholder="25.00" required/></label></div><Button type="submit" disabled={busy||incomplete||role==='viewer'}>{tr("Record payment")} <Check size={17}/></Button></form></section><section className="card narrow-card"><div className="card-head"><div><span className="eyebrow">{tr("Already settled")}</span><h2>{tr("Recorded repayments")}</h2></div></div><RepaymentList trip={trip} user={user} role={role} onOpen={p=>setSheet({payment:p})}/></section>{sheet&&<RepaymentSheet trip={trip} payment={sheet.payment} preset={sheet.preset} save={save} remove={remove} busy={busy} onClose={()=>setSheet(null)}/>}</>;
}
function Scan({trip,selected,onDone,onMessage,onSuccess}:{onSuccess:(s:string)=>void;trip:Trip;selected:string;onDone:()=>void;onMessage:(s:string)=>void}){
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
  if(one){
   setBusy(tr("Uploading {value} photos…",{value:files.length}));
   try{const photos:File[]=[];for(const item of files)photos.push(await shrinkPhoto(item.file));const [first,...more]=photos;
    if(trusted()){await queuePhoto(selected,first,more);setBusy('');onMessage(tr("Receipt saved on this device. It will upload when connected."));onDone();return;}
    await api.receipt(selected,first,files[0].id,more);setBusy('');onSuccess(tr("Receipt uploaded ({value} photos). The fairy is reading it; review it in Expenses shortly.",{value:files.length}));onDone();}
   catch(error){setBusy('');setFailed(files.length);onMessage(error instanceof Error?error.message:tr("Could not upload the receipt"));}
   return;
  }
  for(const [i,item] of files.entries()){setBusy(tr("Uploading {value} of {other}…",{value:i+1,other:files.length}));
   try{const photo=await shrinkPhoto(item.file);if(trusted()){await queuePhoto(selected,photo);queued++;}else{await api.receipt(selected,photo,item.id);sent++;}}catch{left.push(item);}}
  setBusy('');
  if(left.length){setFiles(left);setFailed(left.length);onMessage(countMessage("failed",left.length,sent+queued));return;}
  onSuccess(queued?countMessage("queued",queued):countMessage("uploaded",sent));onDone();};
 return <div className="scan-form">
  <div className="upload-zone">
   <ImagePlus size={34}/><strong>{!files.length?tr("Add your receipts"):one?tr("1 receipt · {value} photos",{value:files.length}):countMessage("ready",files.length)}</strong>
   <p>{tr("A long receipt? Take it in parts, top to bottom. Or add several receipts at once.")}</p>
   <div className="upload-buttons">
    <label className="btn btn-secondary"><Camera size={17}/> {tr("Take photo")}<input type="file" aria-label={tr("Take a photo of a receipt")} accept="image/*" capture="environment" onChange={e=>{add(e.target.files);e.target.value='';}}/></label>
    <label className="btn btn-secondary"><ImagePlus size={17}/> {tr("Choose photos or files")}<input type="file" aria-label={tr("Choose receipt photos or files")} accept="image/*" multiple onChange={e=>{add(e.target.files);e.target.value='';}}/></label>
   </div>
  </div>
  {files.length>1&&<div className="segmented scan-kind" role="group" aria-label={tr("These photos are")}>{([[true,tr("One long receipt")],[false,tr("Separate receipts")]] as const).map(([v,l])=><button key={l} type="button" className={together===v?'on':''} aria-pressed={together===v} onClick={()=>setTogether(v)}>{l}</button>)}</div>}
  {files.length>1&&<p className="helper">{one?tr("All photos are read together as one receipt, in this order from top to bottom; overlap is fine."):tr("Each photo becomes its own receipt.")}</p>}
  {files.length>0&&<ul className="scan-thumbs" aria-label={tr("Receipts to upload")}>{files.map((f,i)=><li key={f.id}><img src={f.url} alt={tr("Receipt {value}",{value:i+1})}/>{one&&<span className="scan-order" aria-hidden="true">{i+1}</span>}<button type="button" className="icon-button" aria-label={tr("Remove receipt {value}",{value:i+1})} onClick={()=>drop(f.id)} disabled={!!busy}><X size={16}/></button></li>)}</ul>}
  {failed>0&&<p className="form-error" role="alert">{failed} {tr("could not be uploaded. Check the connection and try again.")}</p>}
  <Button onClick={upload} disabled={!files.length||!!busy}>{busy||(one?tr("Read 1 receipt ({value} photos)",{value:files.length}):files.length>1?tr("Read {value} receipts",{value:files.length}):tr("Extract items"))} <Camera size={17}/></Button>
  <p className="helper">{tr("AI suggestions stay as a draft until you check and confirm them.")}</p>
 </div>;
}

/** Packing and shopping share one tab; this switches between them and shows what is still open on each. */
function ListSwitch({trip,tab,onTab}:{trip:Trip;tab:Tab;onTab:(t:Tab)=>void}){
 const toPack=(trip.gear??[]).filter(i=>!i.packed).length,toBuy=trip.shopping.filter(i=>!i.done).length;
 return <div className="segmented list-switch" role="group" aria-label={tr("Lists")}>{([['packing',Luggage,tr("Packing"),toPack],['shopping',ShoppingBasket,tr("Shopping"),toBuy]] as const).map(([key,Icon,label,count])=><button key={key} type="button" className={tab===key?'on':''} aria-pressed={tab===key} onClick={()=>onTab(key)}><Icon size={16} aria-hidden="true"/>{label}{count>0&&<small aria-hidden="true">{count}</small>}</button>)}</div>;
}

/** Small notes at the bottom of the screen that fade by themselves; tap to dismiss. */
function LiveNotices({notices,onDismiss}:{notices:{id:string;text:string}[];onDismiss:(id:string)=>void}){
 return <div className="live-notices" role="status" aria-live="polite">{notices.map(n=><button type="button" key={n.id} className="live-notice" onClick={()=>onDismiss(n.id)}><ShoppingCart size={16} aria-hidden="true"/><span>{n.text}</span></button>)}</div>;
}
