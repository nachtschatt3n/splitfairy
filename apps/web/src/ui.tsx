import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {AlertTriangle,ArrowLeft,ArrowRight,BedDouble,Camera,Luggage,ListChecks,CalendarDays,Check,ChevronDown,CloudOff,CloudUpload,Coins,ImagePlus,LayoutDashboard,Mail,Menu,Plane,Plus,ReceiptText,RefreshCw,UserCog,ShoppingBasket,ShoppingCart,Users,Wallet,Wifi, X} from 'lucide-react';
import {formatCurrency} from './currency.js';
import {api,ApiError,photoUrl} from './api.js';
import {Account} from './account.js';
import {Statements} from './statements.js';
import {TodayQuestion} from './twice.js';
import {WiseCard} from './wise.js';
import {Invitations} from './access.js';
import {openAccount,classifyFailure,enableOffline,localTrips,lockDevice,trustedKey,lastTripKey,trusted,forgetTrip,cachedTrip,clearOffline,localDb,pendingFor,queue,queuePhoto,savedTrips,SessionExpired,shrinkPhoto,syncTrip,takeRejectedPhotos,unsentByTrip,unsentCount,waitingCount,unsyncedCount,type Unsent} from './offline.js';
import {ReceiptReview} from './receipt-review.js';
import {AmountRead,Button,Empty,type Resolve,type SaveOptions,Logo,LogoMark,Notice,ThemePicker,cents,fmt,money,today,uid,getDisplay,setDisplay,type DisplaySettings,BackToClose,FeedbackButton,leave,leaving,routeWaits,whenRouteSettled} from './common.js';
import {t} from './i18n/app.js';
import {t as common} from './i18n/common.js';
import {errorText,LocalError,LOCAL_ERRORS} from './i18n/errors.js';
import {followAccount,useLanguage} from './language.js';
import {MagicLogin,NameSheet,SignIn,TripList} from './welcome.js';
import {Plan,joiningLabel,type PlanSheet} from './plan.js';
import {ShoppingList} from './shopping.js';
import {TickProvider} from './tick.js';
import {UpdateBanner,useAppUpdate} from './update.js';
import {placeTarget,type PhotoActions} from './photos.js';
import {uploadIds} from './upload-ids.js';
import {ARRIVED} from './new-item.js';
import {Expenses} from './expenses.js';
import {functionOf} from '../../../packages/domain/src/monitoring.js';
import {settleStatus} from '../../../packages/domain/src/settle-status.js';
import {tripPicture} from '../../../packages/domain/src/trip-picture.js';
import {parseRoute,routePath,type Tab} from './routes.js';
import {Reports} from './reports-admin.js';
import {countFunction,countPage} from './counting.js';
import {StatisticsCard,useStatistics} from './statistics.js';
import {drawing,showPage} from './trace.js';
import {People} from './people.js';
import {Packing} from './packing.js';
import {RepaymentList,RepaymentSheet} from './money.js';
import {Loading} from './recovery.js';
import {builtBy,overlay,touched} from './overlay.js';
import type {Language} from '../../../packages/domain/src/language.js';
import type {Command,Event,Expense,Payment,Person,Receipt,Trip,TripView,User} from '../../../packages/domain/src/model.js';
const blankTrip:Trip={id:'',name:'',start:'',end:'',version:0,archived:false,families:[],people:[],events:[],shopping:[],gear:[],transport:[],stays:[],legs:[],expenses:[],payments:[],receipts:[],activity:[]};
const SECTIONS=[['today',LayoutDashboard],['plan',CalendarDays],['packing',ListChecks],['expenses',ReceiptText],['balances',Wallet],['people',Users]] as const;
/** How long a start waits for the server before the saved trip is shown. */
const SLOW_START=5_000;
export function App(){
 const [user,setUser]=useState<User|null|undefined>(undefined),[trips,setTrips]=useState<(Pick<Trip,'id'|'name'|'start'|'end'|'archived'|'theme'|'currency'>&{cover?:string|null})[]>([]),[selected,setSelected]=useState<string|null>(()=>{const r=parseRoute(location.pathname);return r?r.tripId:null;}),[view,setView]=useState<TripView|null>(null),[tab,setTab]=useState<Tab>(()=>parseRoute(location.pathname)?.tab??'today'),[modal,setModal]=useState<string|null>(null),[busy,setBusy]=useState(false),[message,putMessage]=useState(''),[offline,setOffline]=useState(!navigator.onLine),[/** Whether the server has answered since this trip was opened. */confirmed,setConfirmed]=useState(false),[unsent,setUnsent]=useState<Record<string,Unsent>>({}),[refreshKey,setRefreshKey]=useState(0),[signedOut,setSignedOut]=useState(false),[naming,setNaming]=useState(false),[newTheme,setNewTheme]=useState('classic');
 const trip=view?.trip??blankTrip;
 // What this account has not sent: in the open trip, and in the others.
 const mine=selected?unsent[selected]:undefined,pending=unsentCount(mine),elsewhere=unsentCount(...Object.values(unsent))-pending,elsewhereWaiting=waitingCount(...Object.values(unsent))>waitingCount(mine),conflicts=trusted()?mine?.refused??0:0;
 // Whose screen this is. What an action of theirs does when its answer comes, a message or a step to another
 // place, goes through functions of this render, and is dropped once they have signed out or somebody else is here.
 const session=localDb,here=()=>session===localDb;
 const setMessage=(text:string)=>{if(here())putMessage(text);};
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
 // Your account belongs to no trip. A trip that was open stays open behind it, to go back to.
 const [person,setPerson]=useState<'account'|'reports'|null>(()=>{const r=parseRoute(location.pathname);return r?.reports?'reports':r?.account?'account':null;});
 const account=!!person,setAccount=(open:boolean)=>setPerson(open?'account':null);
 const firstRoute=useRef(true),fromHistory=useRef(false),selectedRef=useRef(selected);selectedRef.current=selected;
 const routeRef=useRef({tab,planDay,person});routeRef.current={tab,planDay,person};
 // A URL that had to wait takes the place that is open by then, not the one it was meant for.
 const pathRef=useRef('');
 useEffect(()=>{
  const path=routePath({tripId:selected,tab,day:tab==='plan'?planDay:null,...(account?{account}:{}),...(person==='reports'?{reports:true}:{})});pathRef.current=path;
  if(location.pathname!==path){const replace=firstRoute.current||fromHistory.current;whenRouteSettled(()=>{const now=pathRef.current;if(location.pathname===now)return;if(replace)history.replaceState(history.state,'',now);else history.pushState({route:true},'',now);});}
  firstRoute.current=false;fromHistory.current=false;
 },[selected,tab,planDay,person]);
 // Leaving the account page puts the keyboard back on the button that leads there.
 const wasAccount=useRef(account);
 useEffect(()=>{if(wasAccount.current&&!account)document.querySelector<HTMLElement>('[data-account-link]')?.focus();wasAccount.current=account;},[account]);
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
   if(event.key==='splitfairy-session-change')leave();
  };
  window.addEventListener('storage',onStorage);
  return()=>window.removeEventListener('storage',onStorage);
 },[]);
 // Whether the list is the server's. Until then it holds the trips saved on this device, or nothing.
 const listed=useRef(false);
 const list=(rows:typeof trips,answered:boolean)=>{listed.current=answered;setTrips(rows);};
 /** Reads again what this account has not sent. Without readable storage there is nothing to send either. */
 const count=async()=>{const db=localDb,found=await unsentByTrip().catch(()=>({}));if(db===localDb)setUnsent(found);};
 const switchTo=(id:string|null)=>{
  revision.current++;reopening.current=null;selectedRef.current=id;viewRef.current=null;setSelected(id);setView(null);setConfirmed(false);setModal(null);
  setNotices([]);setAddExpense(null);setPlanIntent(null);
  if(id&&trusted())localStorage.setItem(lastTripKey(),id);
  else if(localDb)localStorage.removeItem(lastTripKey());
 };
 /** The copy on this device with the waiting changes in it. With `first` it only fills an empty screen, never one the server filled meanwhile. */
 const showLocal=async(id:string,first=false)=>{
  const db=localDb,cached=await cachedTrip(id),commands=(await pendingFor(id)).filter(e=>e.state==='pending').map(e=>e.command);
  if(leaving||db!==localDb||selectedRef.current!==id)return false;
  if(cached){const saved={...cached,trip:overlay(cached.trip,commands)};setView(prev=>first&&prev?.trip.id===id?prev:saved);}
  await count();return !!cached;
 };
 /** The account whose entry is being saved, or was refused because the session had ended. Nothing else on this device has it. */
 const entry=useRef<typeof localDb|null>(null);
 /** The session is over. What was not sent stays on the device, locked, until its owner has signed in and turned offline access on again. */
 const expire=async(db:typeof localDb)=>{
  await lockDevice(db.owner).catch(()=>{});if(leaving||db!==localDb)return;
  // Only what is really here is called kept. Without readable storage nothing is.
  const kept=unsentCount(...Object.values(await unsentByTrip().catch(()=>({}))));if(leaving||db!==localDb)return;
  const lost=entry.current===db;entry.current=null;
  openAccount('');setUser(null);setSignedOut(true);setView(null);setConfirmed(false);list([],false);setUnsent({});setModal(null);setNotices([]);setNaming(false);
  putMessage([t.signInAgain,kept&&t.unsentKept,lost&&t.entryNotKept].filter(Boolean).join(' '));
 };
 /** The server has confirmed that this trip is no longer theirs. Unsent work goes with it, and that is said. */
 const forget=async(id:string,open:boolean)=>{
  const db=localDb,lost=unsentCount((await unsentByTrip())[id]);
  if(db!==localDb)return;
  await forgetTrip(id);if(db!==localDb)return;
  setTrips(prev=>prev.filter(x=>x.id!==id));
  if(lost)putMessage(`${open?t.noAccess:t.noAccessOther} ${t.lostUnsent(lost)}`);
  await count();
 };
 // One refresh at a time for the poll below: with a connection that never answers, the next poll starts just when the last one gives up.
 const running=useRef(new Map<string,number>()),applied=useRef(0),viewRef=useRef(view);viewRef.current=view;
 const refresh=useCallback(async(id:string)=>{
  if(id!==selectedRef.current||!localDb?.owner)return;
  const db=localDb,request=++revision.current;
  const open=()=>!leaving&&selectedRef.current===id&&db===localDb,current=()=>open()&&request===revision.current;
  // A failure counts even when another refresh has started since, because that one may not get an answer either. Only a later success outdates it.
  const failed=()=>open()&&applied.current<request;
  running.current.set(id,(running.current.get(id)??0)+1);
  try{
   if(viewRef.current?.trip.id!==id)void showLocal(id,true).catch(()=>{});
   const next=await syncTrip(id);
   if(!current())return;
   applied.current=request;reopening.current=null;setView(next);setOffline(false);
   if(next.role==='viewer'||next.trip.archived)setModal(m=>m==='scan'||m==='add-choice'?null:m);
   if(takeRejectedPhotos(id))putMessage(t.receiptNeedsAttention);
   // Known before anything can say that all is synced.
   await count();if(open())setConfirmed(true);
   void syncOthers();return;
  }catch(error){
   if(!failed())return;
   if(error instanceof SessionExpired||error instanceof ApiError&&error.status===401){await expire(db);return;}
   if(error instanceof ApiError&&error.tripDenied){
    switchTo(null);setTrips(prev=>prev.filter(x=>x.id!==id));putMessage(t.noAccess);
    await forget(id,true);return;
   }
   // Not proof of revocation, so local work stays. But a trip nobody asked for must not trap the user.
   if(reopening.current===id&&error instanceof ApiError&&(error.status===403||error.status===404)){
    switchTo(null);putMessage(t.lastTripUnavailable);return;
   }
   const cached=await cachedTrip(id),commands=(await pendingFor(id)).filter(e=>e.state==='pending').map(e=>e.command);
   if(!failed())return;
   if(cached)setView({...cached,trip:overlay(cached.trip,commands)});
   // A shared device has no copy. What is on the screen, and in an open form, stays there while the server only fails to answer.
   else if(viewRef.current?.trip.id!==id||classifyFailure(error)!=='retry-later'){switchTo(null);putMessage(t.tripUnavailable);return;}
   setOffline(true);
   await count();
  }finally{
   const left=running.current.get(id)!-1;if(left)running.current.set(id,left);else running.current.delete(id);
  }
 },[]);
 const replaying=useRef<typeof localDb|null>(null);
 /** Sends what waits in the trips that are not open, one trip after the other. The open one is sent by its own refresh. */
 const syncOthers=useCallback(async()=>{
  const db=localDb,here=()=>!leaving&&db===localDb&&trusted();
  if(!db?.owner||!here()||replaying.current===db)return;
  replaying.current=db;
  try{
   for(const [id,{waiting}] of Object.entries(await unsentByTrip())){
    if(!here())return;
    if(!waiting||id===selectedRef.current)continue;
    try{await syncTrip(id);}
    catch(error){
     if(!here())return;
     if(error instanceof SessionExpired||error instanceof ApiError&&error.status===401){await expire(db);return;}
     // Opened meanwhile: its own refresh says so.
     if(error instanceof ApiError&&error.tripDenied){if(id!==selectedRef.current)await forget(id,false);continue;}
     // Without any answer the next trip would not get one either.
     if(!(error instanceof ApiError))return;
    }
   }
  }catch{/* The storage of this browser cannot be read. The open trip says so by itself. */}
  finally{if(replaying.current===db)replaying.current=null;if(db===localDb&&db.owner)await count();}
 },[]);
 /**
  * A trip that is on this device but not in the list may be lost, or the list incomplete. The saved copy is hidden while that is
  * checked, and only a confirmed loss deletes the rest. After a session expired there is no copy, only unsent work.
  */
 const checkUnlisted=async(rows:{id:string}[])=>{
  const db=localDb,ids=(await localTrips()).filter(id=>!rows.some(x=>x.id===id));
  if(db!==localDb||!ids.length)return;
  await db.snapshots.bulkDelete(ids);
  void (async()=>{for(const id of ids){
   if(db!==localDb)return;
   try{await api.trip(id);}
   catch(error){if(db===localDb&&error instanceof ApiError&&error.tripDenied&&id!==selectedRef.current)await forget(id,false);}
  }})().catch(()=>{});
 };
 const enter=async(u:User)=>{
  const previous=localStorage.getItem(trustedKey);
  if(previous&&previous!==u.id)await lockDevice(previous);
  const before=localDb;openAccount(u.id);if(before!==localDb){putMessage('');setNaming(false);}
  const last=coldStart.current&&trusted()?localStorage.getItem(lastTripKey()):null;
  landing.current=coldStart.current;coldStart.current=false;
  // In the same step as the screen changes, so nobody sees it in the last person's language.
  followAccount(u.language);
  setView(null);setConfirmed(false);list([],false);setUnsent({});setSignedOut(false);
  // With a trip to reopen, the start screen stays until it is clear where to land.
  if(!last)setUser(u);
  const db=localDb;
  await settle(u,last).catch(error=>{landing.current=false;if(db===localDb)throw error;});
  return db===localDb;
 };
 /** The part of entering that waits for the server. Whoever left meanwhile is not affected by how it ends. */
 const settle=async(u:User,last:string|null)=>{
  const db=localDb;
  // Invitation emails link to "/", so a waiting invitation comes before the last trip.
  const [rows,invites]=await Promise.all([api.trips(),last?api.invitations().catch(()=>[]):[]]);
  // Not when the saved copy was opened while this was slow: they may have left it for the list by now.
  const land=landing.current;landing.current=false;
  if(db!==localDb)return;
  if(land&&last&&!selectedRef.current){
   if(!rows.some(x=>x.id===last))localStorage.removeItem(lastTripKey());
   else if(!invites.length){reopening.current=last;selectedRef.current=last;setSelected(last);}
  }
  setUser(u);list(rows,true);
  // Nothing is saved on a shared device, so nobody waits there for storage that may not be available.
  if(trusted())await checkUnlisted(rows);else void Promise.all([count(),checkUnlisted(rows)]).catch(()=>{});
  if(db!==localDb)return;
  const id=selectedRef.current;
  if(id&&rows.some(x=>x.id===id)){
   if(trusted())localStorage.setItem(lastTripKey(),id);
   await refresh(id);
  }
  else{if(id)switchTo(null);void syncOthers();}
 };
 useEffect(()=>{
  let live=true,shown:typeof localDb|undefined;
  // Only these reopen the last trip. The list of trips and other addresses keep their own place.
  const reopens=landing.current||account;
  /** Opens the saved copy of the trip in the address, or of the last one. Without either, the list shows what is saved here. */
  const showSaved=async()=>{
   const owner=localStorage.getItem(trustedKey);if(!owner)return false;
   openAccount(owner);
   const db=localDb,id=selectedRef.current??(reopens?localStorage.getItem(lastTripKey()):null),saved=await savedTrips(),open=!!id&&saved.some(x=>x.id===id);
   if(!live||db!==localDb||!trusted()||selectedRef.current&&(!open||selectedRef.current!==id))return false;
   if(!open&&(listed.current||!saved.length))return false;
   landing.current=coldStart.current=false;
   setSignedOut(false);if(!listed.current)list(saved,false);
   if(open){selectedRef.current=id;setSelected(id);await showLocal(id);}else await count();
   shown=db;return true;
  };
  // A connection that hangs is only given up after a while. The saved copy does not wait that long, and says that it is being checked.
  const slow=setTimeout(()=>{if(live&&!magicToken&&(selectedRef.current||!account))void showSaved().then(done=>{if(live&&done)setUser(u=>u===undefined?null:u);}).catch(()=>{});},SLOW_START);
  api.me().then(async u=>{
   // Nor when somebody has signed out or in on the saved copy meanwhile: this answer is about before.
   if(!live||shown&&shown!==localDb)return;
   // Their saved trip is open already: what they do in it must not be interrupted.
   if(u&&u.id===shown?.owner){followAccount(u.language);setUser(u);await settle(u,null);}
   else if(u)await enter(u);
   else if(shown)await expire(shown);
   else{await lockDevice(localStorage.getItem(trustedKey)??'');openAccount('');setView(null);setUnsent({});setUser(null);setSignedOut(true);}
  }).catch(async()=>{
   if(!live||shown&&shown!==localDb)return;
   // A later request may have got through already, and then it is known who this is.
   if(shown)setUser(u=>u??null);else{await showSaved().catch(()=>false);setUser(null);}
   if(!shown||applied.current)return;
   setOffline(true);if(selectedRef.current)void refresh(selectedRef.current);
  // However the start ended, an update after it must bring back the section that is open by then.
  }).finally(()=>{clearTimeout(slow);if(live)landing.current=false;});
  return()=>{live=false;clearTimeout(slow);};
 },[]);

 // Confirmations fade on their own; problems stay until tapped.
 const fading=useRef('');
 const say=(text:string,fades=false)=>{if(!here())return;fading.current=fades?text:'';setMessage(text);};
 useEffect(()=>{if(!message||message!==fading.current)return;const timer=setTimeout(()=>putMessage(''),3500);return()=>clearTimeout(timer);},[message]);
 /** Saves name and language. An answer that comes after signing out or a change of account concerns nobody here. */
 const rename=async(name:string,language:Language|null|undefined,done:(u:User)=>void)=>{
  const db=localDb,saved=await api.rename(name,language);
  if(db!==localDb)return null;
  followAccount(saved.language);setUser(saved);done(saved);return saved;
 };
 /** Said once for all devices of the account. */
 const answerStatistics=async(yes:boolean)=>{const db=localDb,saved=await api.answerStatistics(yes);if(db===localDb)setUser(saved);};
 useStatistics(user,offline,()=>{const db=localDb;api.me().then(me=>{if(me&&db===localDb)setUser(now=>now?.id===me.id?me:now);}).catch(()=>{});});
 const question=<StatisticsCard key={user?.id} user={user} offline={offline} onAnswer={answerStatistics}/>;
 /** After a start without a connection the app does not know who is signed in; ask again. */
 const reconnect=async()=>{
  // Also when offline access was switched off meanwhile: whose page this is stays known until it is left.
  const db=localDb;if(!db?.owner)return;
  let me:User|null;try{me=await api.me();}catch{return;}
  if(db!==localDb)return;
  if(me&&me.id!==db.owner){await enter(me);return;}
  if(me){followAccount(me.language);setUser(me);if(!selectedRef.current)setOffline(false);await loadTrips(true);return;}
  // An open trip finds out by itself.
  if(selectedRef.current)return;
  await expire(db);
 };
 useEffect(()=>{const onOnline=()=>{if(user===null&&!signedOut)void reconnect();/* An open trip is back once the server has answered. */if(selected)refresh(selected);else{setOffline(false);if(user&&!listed.current)void loadTrips(true);else void syncOthers();}};const onOffline=()=>setOffline(true);window.addEventListener('online',onOnline);window.addEventListener('offline',onOffline);return()=>{window.removeEventListener('online',onOnline);window.removeEventListener('offline',onOffline);};},[selected,refresh,user,signedOut]);
 useEffect(()=>{if(signedOut)return;const timer=setInterval(()=>{
  if(!navigator.onLine)return;
  if(user===null)void reconnect();
  if(!selected)void(user&&!listed.current?loadTrips(true):syncOthers());else if(!running.current.has(selected))void refresh(selected);
 },15_000);return()=>clearInterval(timer);},[selected,refresh,signedOut,user===null,!user]);
 // A connection that comes back without the browser noticing: the trip got its answer, so ask who this is, too.
 useEffect(()=>{if(confirmed&&user===null&&!signedOut)void reconnect();},[confirmed,user===null,signedOut]);
 // Live: the server says when the trip changed (someone ticked, added or edited something); fetch it right away.
 useEffect(()=>{
  if(!user||!selected||typeof EventSource==='undefined')return;
  const source=new EventSource(`/api/v1/trips/${encodeURIComponent(selected)}/events`);
  let wait:ReturnType<typeof setTimeout>|undefined;
  source.onmessage=()=>{clearTimeout(wait);wait=setTimeout(()=>{if(navigator.onLine)void refresh(selected);},250);};
  return()=>{clearTimeout(wait);source.close();};
 },[selected,refresh,user?.id]);
 const loadTrips=async(check=false)=>{const db=localDb;try{const rows=await api.trips();if(db!==localDb)return;list(rows,true);if(check)await checkUnlisted(rows);void syncOthers();}catch{}};
 /** Offline access is on again: what was kept is sent now. */
 const onOfflineAccess=()=>{if(selectedRef.current)void refresh(selectedRef.current);void loadTrips(true);};
 const sendHeld=async()=>{try{await enableOffline(view);onOfflineAccess();}catch(error){setMessage(errorText(error,t.couldNotTurnOn));}};
 /** Back to the trip list; the trip menu only makes sense inside a trip. */
 const showTrips=async()=>{if(!here())return;setAccount(false);switchTo(null);await loadTrips();};
 // The open trip's theme colours the whole app, sheets included; lists and sign-in stay Classic.
 useEffect(()=>{const theme=selected&&!account&&view?.trip?.id===selected?view.trip.theme??'classic':'classic';document.documentElement.dataset.tripTheme=theme;const color=getComputedStyle(document.documentElement).getPropertyValue('--primary').trim();document.querySelector('meta[name=theme-color]')?.setAttribute('content',color||'#153f40');},[selected,account,view?.trip?.id,view?.trip?.theme]);
 const selectTrip=async(id:string)=>{if(!id){await showTrips();return;}setAccount(false);switchTo(id);setTab('today');await refresh(id);};
 // Back and forward: take trip, section and day from the URL (sheets keep their own history entries).
 useEffect(()=>{
  const onPop=()=>{
   // A closed sheet's step back, with a newer tab waiting for it: that tab stays, and its URL follows.
   if(routeWaits())return;
   const route=parseRoute(location.pathname);if(!route)return;
   const place=route.reports?'reports':route.account?'account':null;
   if(place!==routeRef.current.person){fromHistory.current=true;setModal(null);setPerson(place);}
   if(route.account)return;
   // A step back that only closed a sheet leaves the route as it is.
   if(route.tripId===selectedRef.current&&route.tab===routeRef.current.tab&&(route.day??null)===(routeRef.current.tab==='plan'?routeRef.current.planDay??null:null))return;
   fromHistory.current=true;setModal(null);setTab(route.tab);setPlanDay(route.day);
   if(route.tripId!==selectedRef.current){
    switchTo(route.tripId);
    if(route.tripId){void refresh(route.tripId);}
    else void loadTrips();
   }
  };
  window.addEventListener('popstate',onPop);return()=>window.removeEventListener('popstate',onPop);
 },[refresh]);
 // A change is done once it is on this device: show it at once (showLocal) and let the server sync run in the background.
 // Quiet saves (a tick that lands a moment later) leave open dialogs, the busy state and the note alone.
 const run=async(command:Command,shown:unknown[],quiet=false,requireSuccess=false,onFailure?:SaveOptions['onFailure'])=>{
  const mustConfirm=requireSuccess||command.entity==='payment'&&command.action==='save';
  const unavailable=(message:string)=>{setMessage(message);if(mustConfirm)throw new Error(message);return false;};
  if(!here()||!selected||selected!==trip.id||selected!==selectedRef.current)return unavailable(t.reopenTrip);
  if(view?.role==='viewer'||(trip.archived&&command.entity!=='trip'))return unavailable(t.readOnlyTrip);
  if(command.entity==='payment'&&command.action==='save'&&!status.valid)return unavailable(t.resolveBalances);
  const id=selected,db=localDb;
  if(!quiet){setBusy(true);setMessage('');}
  let sent=true;entry.current=trusted()?null:db;
  try{
   if(trusted()){sent=await queue(id,command,shown.flatMap(item=>builtBy(item)??[]),
     // Not for a form whose setting changed while it was open: that one names an older version, to be compared.
     command.entity==='trip'&&command.expectedVersion===trip.version?touched(trip,command.value):undefined);await showLocal(id);}
   else{
    const next=await api.command(id,command);if(entry.current===db)entry.current=null;
    if(db!==localDb||selectedRef.current!==id)return false;
    setView(prev=>prev&&prev.trip.version>next.trip.version?prev:next);
    // The server knows a repeated change and does nothing. If the repayment was removed since, it is not stored.
    if(command.entity==='payment'&&command.action==='save'&&!next.trip.payments.some(p=>p.id===(command.value as Payment).id))throw new ApiError(LOCAL_ERRORS.REPAYMENT_GONE,409,false,'REPAYMENT_GONE');
   }
   if(sent&&db===localDb)countFunction(functionOf(command,shown[0] as object|undefined),command.mutationId);
   if(db!==localDb||selectedRef.current!==id)return false;
   if(!sent)setMessage(t.keptNotSent);
   else{const only=trusted()&&(offline||!confirmed);if(!quiet||only)say(only?t.savedHere:t.saved,true);}
   if(!quiet)setModal(null);setRefreshKey(x=>x+1);
  }catch(error){
   // Any other refusal leaves the form open, and says so there.
   entry.current=error instanceof SessionExpired||error instanceof ApiError&&error.status===401?db:null;
   setMessage(errorText(error,common.couldNotSave));
   onFailure?.(error);
   if(mustConfirm){
    // The list of repayments has to show whether it was stored after all.
    if(command.entity==='payment')void refresh(id);
    throw error;
   }
   void refresh(id);return false;
  }
  finally{if(!quiet)setBusy(false);}
  void refresh(id);return true;
 };
 const save=(entity:Command['entity'],value:any,existing?:{version:number},opts?:SaveOptions)=>run({mutationId:opts?.mutationId??uid(),entity,action:'save',expectedVersion:existing?.version??0,value,...(opts?.notDuplicateOf?.length?{notDuplicateOf:opts.notDuplicateOf}:{})},[existing,value?.bookingExpense],opts?.quiet,opts?.requireSuccess,opts?.onFailure);
 const remove=(entity:Command['entity'],existing:{id:string;version:number})=>run({mutationId:uid(),entity,action:'delete',expectedVersion:existing.version,value:{id:existing.id}},[existing]);
 const resolve:Resolve=async(answer,kept,other,{mutationId,notes})=>{
  const {allocations:_a,authorId:_b,...value}=kept;
  try{return await run({mutationId,entity:'expense',action:'resolve',expectedVersion:kept.version,value:{...value,...(notes===undefined?{}:{notes})},pair:{answer,id:other.id,version:other.version}},[kept,other],false,true);}
  // Refused because one of them has changed: show what they are now. Without a connection there is nothing newer to show.
  catch(error){if(selected&&error instanceof ApiError&&error.status===409)void refresh(selected);throw error;}
 };
 // Place photos go straight to the server (they are not queued offline like receipts).
 const photoActions:PhotoActions={userId:user?.id??'',organizer:view?.role==='organizer',
  add:async(place,files)=>{if(!selected)return;if(!navigator.onLine)throw new Error(t.photosNeedConnection);
   const upload=await uploadIds(`${selected} ${place.id}`,files);
   for(const [i,file] of files.entries()){const photo=await shrinkPhoto(file);if(!here())return;await api.photo(selected,placeTarget(place),photo,upload.ids[i]);}
   upload.arrived();countFunction('photoAdded');
   await refresh(selected);setMessage(t.photosAdded(files.length));},
  refresh:async()=>{if(selected)await refresh(selected);},
  remove:async photo=>{if(!selected)return;try{await api.deletePhoto(selected,photo.id);await refresh(selected);setMessage(t.photoRemoved);}catch(error){setMessage(errorText(error,t.photoNotRemoved));}},
  notify:setMessage,
  ...(view?.role==='viewer'||trip.archived?{}:{choose:async photo=>{
   if(!selected)return;if(!navigator.onLine)throw new LocalError('UNREACHABLE');
   await api.choosePicture(selected,photo.id);if(!here())return;await refresh(selected);setMessage(t.pictureChanged);}})};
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
  // Not between the saved copy and the first answer: that is old news.
  if(!view||!confirmed)return;const current=view.trip,mine=current.people.find(p=>p.email&&p.email===user?.email)?.familyId??null;
  const before=seenShop.current;seenShop.current={trip:current.id,items:new Map(current.shopping.map(i=>[i.id,i.done]))};
  if(!before||before.trip!==current.id)return;
  const grabbed=current.shopping.filter(i=>i.done&&before.items.get(i.id)===false&&i.boughtBy&&i.boughtBy!==mine);
  if(!grabbed.length)return;
  const fresh=grabbed.map(i=>({id:`${i.id}-${i.version}`,text:t.grabbed(current.families.find(f=>f.id===i.boughtBy)?.name,i.text)}));
  setNotices(n=>[...n.filter(x=>!fresh.some(f=>f.id===x.id)),...fresh].slice(-3));
  for(const f of fresh)setTimeout(()=>setNotices(n=>n.filter(x=>x.id!==f.id)),5000);
 },[view,confirmed,user?.email]);
 const openPlan=(sheet:PlanSheet)=>{setTab('plan');setModal(null);setPlanIntent(i=>({sheet,n:(i?.n??0)+1}));};
 const combineReceipts=async(ids:string[])=>{if(!selected)return false;setBusy(true);try{await api.mergeReceipts(selected,ids);countFunction('receiptsCombined');await refresh(selected);setMessage(t.combined(ids.length));return true;}catch(error){setMessage(errorText(error,t.couldNotCombine));return false;}finally{setBusy(false);}};
 const receiptAction=async(id:string,action:'retry'|'manual'|'dismiss')=>{if(!selected)return;setBusy(true);try{await api.receiptAction(selected,id,action);await refresh(selected);say(t.receiptAction[action],action!=='manual');}catch(error){setMessage(errorText(error,t.couldNotUpdateReceipt));}finally{setBusy(false);}};
 const logout=async()=>{const db=localDb,unsynced=await unsyncedCount(true);if(db!==localDb||unsynced&&!window.confirm(t.signOutUnsynced(unsynced)))return;try{await api.logout();}catch{if(db===localDb)setMessage(t.signOutOffline);return;}if(db!==localDb)return;switchTo(null);try{await clearOffline();}finally{localStorage.setItem('splitfairy-session-change',uid());}openAccount('');followAccount(null);list([],false);setUnsent({});setUser(null);setSignedOut(true);setView(null);setSelected(null);setAccount(false);setNaming(false);putMessage('');};

 const onTrip=async(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();const db=localDb,fd=new FormData(e.currentTarget);setBusy(true);try{const created=await api.createTrip(String(fd.get('name')),String(fd.get('start')),String(fd.get('end')),String(fd.get('theme')||'classic'),fd.get('currency')==='USD'?'USD':'EUR');if(db!==localDb)return;countFunction('tripCreated');await loadTrips();if(db!==localDb)return;await selectTrip(created.id);setModal(null);}catch(error){if(db===localDb)setMessage(errorText(error,t.couldNotCreateTrip));}finally{setBusy(false);}};
 const onInvite=async(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();if(!selected)return;const fd=new FormData(e.currentTarget);setBusy(true);try{await api.invite(selected,String(fd.get('email')),fd.get('role')==='viewer'?'viewer':'member');countFunction('personInvited');await refresh(selected);if(!here())return;say(t.invitationSent,true);setModal(null);}catch(error){setMessage(errorText(error,t.couldNotInvite));}finally{setBusy(false);}};
 const projected={values:status.balances,transfers:status.transfers,optimal:status.optimal,invalid:!status.valid};
 const signIn=(!user&&!view&&!(localDb?.owner&&(account||trips.length&&trusted())))||signedOut;
 // For a report. While this page is drawn already, because a page that crashes is never shown.
 const place=user===undefined?null:magicToken||signIn?'signIn':person??(selected?tab:'trips');
 if(place)drawing(place);
 // With the page itself, not a moment later: somebody can press a button at once.
 useLayoutEffect(()=>{if(place)showPage(place);});
 // Counted once each time it opens, when there is something to see.
 const opened=place===tab&&view?.trip.id!==selected?null:place;
 useEffect(()=>{if(opened)countPage(opened);},[opened]);
 if(user===undefined)return <Loading label={t.gathering}/>;
 if(magicToken)return <MagicLogin token={magicToken} signedInAs={user?.email} onCancel={()=>setMagicToken(null)} onSignedIn={async u=>{const {isNew,...plain}=u;setMagicToken(null);setMessage('');localStorage.setItem('splitfairy-session-change',uid());if(await enter(plain)&&isNew)setNaming(true);}}/>;
 // Signing in again keeps this device's unsent changes. They are sent once offline access is on again (t.held).
 if(signIn)return <SignIn initialNotice={message||undefined} onSignedIn={async u=>{const {isNew,...plain}=u;setMessage('');localStorage.setItem('splitfairy-session-change',uid());if(await enter(plain)&&isNew)setNaming(true);}}/>;
 if(selected&&!account&&view?.trip.id!==selected)return <Loading label={t.loadingTrip}/>;
 const incomplete=offline||!confirmed||pending>0||trip.receipts.some(r=>['queued','processing','review','failed'].includes(r.status))||trip.expenses.some(e=>e.status==='draft');
 const viewer=view?.role==='viewer';
 // After a start without a connection nobody has said who this is, but the trip on screen is this account's.
 const me=user??(localDb?.owner?{id:localDb.owner}:null);
 const inTrip=!!selected&&!account;
 return <div className="shell"><aside className="sidebar"><Logo/><button type="button" className="trip-switch" onClick={()=>void showTrips()} aria-label={inTrip?t.switchCurrent(trip.name):t.allTrips}><span className="eyebrow">{inTrip?t.yourVacation:t.trips}</span><strong data-private={inTrip?"":undefined}>{inTrip?trip.name:t.allTrips}</strong><small>{inTrip?t.switchTrip:t.chooseTrip}</small></button>{inTrip&&<nav className="nav">{SECTIONS.map(([key,Icon])=><button key={key} className={onList(key)?'nav-link active':'nav-link'} aria-label={t.nav[key]} title={t.nav[key]} aria-current={onList(key)?'page':undefined} onClick={()=>openTab(key)}><Icon size={20}/><span>{t.nav[key]}</span>{key==='balances'&&overdueDays>0&&<i className="nav-alert" aria-hidden="true"/>}</button>)}</nav>}<div className="sidebar-bottom"><div className="side-note"><LogoMark size={18}/><span>{t.motto}</span></div><button type="button" className="text-button small-user" aria-label={t.yourAccount(user?.name??t.guest)} aria-current={account?'page':undefined} onClick={()=>setAccount(true)}><UserCog size={16} aria-hidden="true"/> {user?.name??t.guest}</button><button className="text-button" onClick={logout}>{t.signOut}</button></div></aside><div className="main-wrap"><header className={`topbar${inTrip?'':' no-trip'}`}><div className="mobile-logo"><Logo/></div>{inTrip&&<button className="trip-chip" onClick={()=>void showTrips()} aria-label={t.switchCurrent(trip.name)}><span data-private="">{trip.name}</span><ChevronDown size={16}/></button>}<div className="breadcrumb">{account?t.account:<>{inTrip?<bdi data-private="">{trip.name}</bdi>:t.yourVacations} <span>/</span> {t.breadcrumb[tab]}</>}</div><div className="top-actions">{inTrip&&<><span className={`sync-indicator ${offline?'offline':''}`}>{offline?<CloudOff size={16}/>:pending||elsewhere?<CloudUpload size={16}/>:!confirmed?<RefreshCw size={16}/>:<Wifi size={16}/>}<span>{offline?t.offline:conflicts?t.conflicts(conflicts):pending?t.pending(pending):!confirmed?t.checking:elsewhere?elsewhereWaiting?t.elsewhere(elsewhere):t.elsewhereRefused(elsewhere):t.allSynced}</span></span></>}<FeedbackButton subtle/>{inTrip&&<>{!viewer&&!trip.archived&&<Button label={t.addNew} onClick={()=>setModal('add-choice')}><Plus size={18}/><span>{t.addNew}</span></Button>}</>}{!inTrip&&!account&&user&&<button type="button" className="account-chip" data-account-link="" aria-label={t.yourAccount(user.name,user.email)} onClick={()=>setAccount(true)}><span><strong>{user.name}</strong><small>{user.email}</small></span><UserCog size={18} aria-hidden="true"/></button>}</div></header><main className="content">{updateReady&&<UpdateBanner/>}{user&&!trusted()&&pending+elsewhere>0&&<Notice><span>{t.held(pending+elsewhere)}</span><button type="button" className="text-button" onClick={()=>void sendHeld()}>{t.sendHeld}</button></Notice>}<TickProvider>
 {person==='reports'&&user?.admin?<Reports onBack={()=>setAccount(true)}/>:account?<><div role="status" className="account-note">{message&&<div className="toast" onClick={()=>setMessage('')}>{message}<X size={16} aria-hidden="true"/></div>}</div>
  <Account key={String(naming)} user={user} view={view} back={selected?view?.trip.name??null:null} onBack={()=>{if(selected)setAccount(false);else void showTrips();}} onRename={(name,language)=>rename(name,language,()=>say(t.saved,true))} onDisplay={next=>{setDisplay(next);setDisplayState(next);}} onLogout={()=>void logout()} onReconnect={reconnect} onReports={()=>setPerson('reports')} onOffline={onOfflineAccess} onStatistics={answerStatistics}/></>
 :!selected?<>{!listed.current&&trips.length>0&&<Notice>{t.savedTrips}</Notice>}{user&&<Invitations key={user.id} reload={loadTrips}/>}<TripList canCreate={!!user?.admin||signupOpen} user={user} trips={trips} unsent={unsent} message={message} onDismiss={()=>setMessage('')} onOpen={id=>void selectTrip(id)} onCreate={()=>setModal('new-trip')} onLogout={()=>void logout()}>{question}</TripList></>:
 <><div className="page-heading"><div><div className="eyebrow">{trip.start&&trip.end?`${fmt(trip.start)} – ${fmt(trip.end)}`:t.tripTogether}</div><h1>{tab==='today'?t.hello(user?.name?.split(' ')[0]):t.headings[tab]}</h1><p>{tab==='today'?t.happening(trip.name):t.leads[tab]}</p></div><div className="heading-art"><LogoMark size={34}/></div></div>{message&&<div className="toast" onClick={()=>setMessage('')}>{message}<X size={16}/></div>}{trip.archived&&<Notice>{t.archived}{view?.role==='organizer'?` ${t.unarchive}`:''}</Notice>}{conflicts>0&&<Notice>{t.changesRefused}</Notice>}
 {tab==='balances'&&<p className="helper">{t.checkSynced}</p>}{viewer&&<Notice>{t.viewerOnly}</Notice>}{projected.invalid&&<Notice>{t.noBalances}</Notice>}{tab==='today'&&<Today me={me} role={view?.role??'member'} incomplete={incomplete} trip={trip} projected={projected} overdueDays={overdueDays} onAdd={setModal} onTab={setTab}/>}<div style={{display:tab==='plan'?'block':'none'}}><Plan key={trip.id} myFamily={trip.people.find(p=>p.email&&p.email===user?.email)?.familyId??null} routeDay={planDay} onDayChange={setPlanDay} trip={trip} save={save} remove={remove} busy={busy} photos={photoActions} who={{id:user?.id??'',organizer:view?.role==='organizer'}} intent={planIntent} onOpenShopping={()=>setTab('shopping')} onAddBill={eventId=>{setTab('expenses');setAddExpense({eventId});}}/></div>{isList&&<ListSwitch trip={trip} tab={tab} onTab={setTab}/>}{tab==='shopping'&&view&&<ShoppingList key={trip.id} trip={trip} myFamily={trip.people.find(p=>p.email&&p.email===user?.email)?.familyId??null} save={save} remove={remove} busy={busy}/>}{tab==='packing'&&view&&<Packing key={trip.id} trip={trip} user={user} save={save} remove={remove} busy={busy}/>}{tab==='expenses'&&<Expenses addRequested={addExpense} onAddHandled={()=>setAddExpense(null)} trip={trip} user={me} role={view?.role??'member'} save={save} resolve={resolve} onScan={()=>setModal('scan')} onReceiptAction={receiptAction} onCombine={combineReceipts} busy={busy}/>} {tab==='balances'&&!projected.invalid&&<Balances incomplete={incomplete} overdueDays={overdueDays} trip={trip} projected={projected} save={save} remove={remove} onRefresh={()=>void refresh(trip.id)} user={user} role={view?.role??'member'} busy={busy}/>} {tab==='balances'&&!projected.invalid&&!incomplete&&<Statements key={trip.id} trip={trip}/>}
 {tab==='balances'&&view&&<WiseCard key={`wise-${trip.id}`} trip={trip} email={user?.email} onSignedOut={()=>{if(here())void refresh(trip.id);}}/>}{tab==='people'&&!view&&<p className="helper" role="status">{t.loadingTrip}</p>}{tab==='people'&&view&&<People onSignupChange={setSignupOpen} trip={trip} view={view} user={user} onAccount={()=>setAccount(true)} onLogout={logout} save={save} remove={remove} describeActivity={t.activity} onTripDeleted={()=>{if(!here())return;setMessage(t.tripDeleted);void showTrips();}} onMessage={say} onInvite={()=>setModal('invite')} pending={pending} elsewhere={elsewhere} elsewhereWaiting={elsewhereWaiting} selected={selected!} onRefresh={()=>refresh(selected!)} busy={busy}/>}{tab==='today'&&question}</>}
 </TickProvider></main><LiveNotices notices={account?[]:notices} onDismiss={id=>setNotices(n=>n.filter(x=>x.id!==id))}/>{inTrip&&<nav className="mobile-nav" aria-label={t.sections}>{SECTIONS.map(([key,Icon])=><button key={key} className={onList(key)?'active':''} aria-current={onList(key)?'page':undefined} onClick={()=>openTab(key)}><Icon size={20}/><span>{t.tabs[key]}</span>{key==='balances'&&overdueDays>0&&<i className="nav-alert" aria-hidden="true"/>}</button>)}</nav>}</div>
 {modal&&<div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget)setModal(null);}}><BackToClose onClose={()=>setModal(null)} screen={modal==='new-trip'?'newTrip':modal==='invite'?'invite':modal==='scan'?'scan':'add'}/><div className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div className="modal-head"><div><span className="eyebrow">Splitfairy</span><h2 id="modal-title">{modal==='new-trip'?t.dialogs.trip:modal==='invite'?t.dialogs.invite:modal==='scan'?t.dialogs.scan:t.dialogs.add}</h2></div><div className="modal-actions"><button className="icon-button" onClick={()=>setModal(null)} aria-label={common.close}><X/></button><FeedbackButton/></div></div>{modal==='new-trip'?<form className="form-stack" onSubmit={onTrip}><label>{t.newTrip.where}<input name="name" placeholder={t.newTrip.example} required autoFocus/></label><div className="form-row"><label>{t.newTrip.firstDay}<input type="date" name="start" defaultValue={today()} required/></label><label>{t.newTrip.lastDay}<input type="date" name="end" defaultValue={today()} required/></label></div><label>{t.newTrip.currency}<select name="currency" defaultValue="EUR"><option value="EUR">{t.newTrip.euro} (EUR)</option><option value="USD">{t.newTrip.dollar} (USD)</option></select></label><p className="helper">{t.newTrip.currencyFixed}</p><ThemePicker value={newTheme} onChange={setNewTheme}/><Button type="submit" disabled={busy}>{t.newTrip.create} <ArrowRight size={17}/></Button></form>:modal==='invite'?<form className="form-stack" onSubmit={onInvite}><p>{t.invite.lead}</p><label>{t.invite.access}<select name="role"><option value="member">{t.invite.member}</option><option value="viewer">{t.invite.viewer}</option></select></label><label>{t.invite.email}<input type="email" name="email" required placeholder={t.invite.example}/></label><Button type="submit" disabled={busy}>{t.invite.send} <Mail size={17}/></Button></form>:modal==='scan'?<Scan trip={trip} selected={selected!} onQueued={count} onDone={()=>{if(!here())return;setModal(null);refresh(selected!);setTab('expenses');}} onMessage={say}/>:<div className="choice-grid"><button onClick={()=>{setTab('expenses');setModal(null);setAddExpense({});}}><Coins/><Choice text={t.choices.expense}/></button><button onClick={()=>{setModal('scan');}}><ImagePlus/><Choice text={t.choices.scan}/></button><button onClick={()=>openPlan('event')}><CalendarDays/><Choice text={t.choices.event}/></button><button onClick={()=>openPlan('leg')}><Plane/><Choice text={t.choices.leg}/></button><button onClick={()=>openPlan('stay')}><BedDouble/><Choice text={t.choices.stay}/></button><button onClick={()=>{setTab('shopping');setModal(null);}}><ShoppingBasket/><Choice text={t.choices.shopping}/></button></div>}</div></div>}
 {naming&&user&&<NameSheet user={user} onClose={()=>setNaming(false)} onRename={(name,language)=>rename(name,language,u=>{setNaming(false);say(t.welcome(u.name.split(' ')[0]),true);})}/>}
 </div>;
}
const Choice=({text:[title,hint]}:{text:string[]})=><><strong>{title}</strong><span>{hint}</span></>;
function Today({me,role,incomplete,trip,projected,onAdd,onTab,overdueDays=0}: {me:Pick<User,'id'>|null;role:string;incomplete:boolean;overdueDays?:number;trip:Trip;projected:{invalid:boolean;values:Record<string,number>;transfers:{from:string;to:string;amount:number}[];optimal:boolean};onAdd:(s:string)=>void;onTab:(s:Tab)=>void}){
 const coming=trip.events.filter(e=>e.date>=today()).sort((a,b)=>a.date.localeCompare(b.date)).slice(0,3);
 const pending=trip.receipts.filter(r=>r.status==='review'||r.status==='failed');
 const due=trip.shopping.filter(s=>!s.done).length;
 const cover=tripPicture(trip);
 const family=(id:string)=>trip.families.find(f=>f.id===id)?.name;
 return <>{overdueDays>0&&<button type="button" className="urgent-banner as-button" onClick={()=>onTab('balances')}><AlertTriangle size={22} aria-hidden="true"/><div><strong>{t.today.overdue(overdueDays)}</strong><p>{projected.transfers.map(x=>t.today.owes(family(x.from),family(x.to),formatCurrency(x.amount,trip.currency))).join(' · ')}</p></div><ArrowRight size={18} aria-hidden="true"/></button>}<TodayQuestion trip={trip} me={me} role={role} onOpen={()=>onTab('expenses')}/><div className={cover?'hero-banner with-photo':'hero-banner'}><div><span className="eyebrow">{t.today.glance}</span><h2>{t.today.slogan}</h2><p>{t.today.lead}</p><Button onClick={()=>onAdd('add-choice')}> <Plus size={18}/> {t.today.add}</Button></div>{cover?<div className="hero-photo"><img src={photoUrl(trip.id,cover.id)} alt={`${trip.stays?.find(x=>x.id===cover.stayId)?.name??trip.events.find(x=>x.id===cover.eventId)?.title??trip.name}`}/></div>:<div className="hero-graphic"><div className="hero-sun"/><div className="hero-plate"><LogoMark size={47}/></div><div className="hero-orbit orbit-one"/><div className="hero-orbit orbit-two"/></div>}</div><div className="stat-grid"><div className="stat"><span><CalendarDays size={18}/> {t.today.comingUp}</span><strong>{coming.length}</strong><small>{t.today.planned}</small></div><button type="button" className="stat as-button" onClick={()=>onTab('shopping')} aria-label={t.today.shoppingLabel(due)}><span><ShoppingBasket size={18}/> {t.today.onList}</span><strong>{due}</strong><small>{t.today.toBuy}</small></button><button type="button" className="stat as-button" onClick={()=>onTab('expenses')} aria-label={t.today.receiptsLabel(pending.length)}><span><ReceiptText size={18}/> {t.today.needsLook}</span><strong>{pending.length}</strong><small>{t.today.toReview}</small></button></div><div className="two-column"><section className="card"><div className="card-head"><h2>{t.today.upNext}</h2><button className="text-button" onClick={()=>onTab('plan')}>{t.today.seePlan} <ArrowRight size={15}/></button></div>{coming.length?coming.map(e=><div className="list-row" key={e.id}><span className="list-icon"><CalendarDays size={19}/></span><div><strong>{e.title}</strong><small>{fmt(e.date)} · {t.today.kinds[e.kind]}</small></div><span className="row-tail">{joiningLabel(e,trip)}</span></div>):<Empty icon={<CalendarDays/>} heading={t.today.blank} body={t.today.blankHint} action={<Button kind="secondary" onClick={()=>onTab('plan')}>{t.today.planSomething}</Button>}/>}</section><section className="card"><div className="card-head"><h2>{t.today.money}</h2><button className="text-button" onClick={()=>onTab('balances')}>{t.today.viewBalances} <ArrowRight size={15}/></button></div>{projected.invalid?<p>{t.today.unavailable}</p>:incomplete?<p>{t.today.provisional}</p>:projected.transfers.length?projected.transfers.slice(0,3).map((x,i)=><div className="list-row" key={i}><span className="list-icon peach"><Wallet size={19}/></span><div><strong>{t.today.pays(family(x.from),family(x.to))}</strong><small>{t.today.suggested}</small></div><b className="row-amount">{formatCurrency(x.amount,trip.currency)}</b></div>):<Empty icon={<Wallet/>} heading={t.today.square} body={t.today.squareHint}/>}</section></div></>;
}
/** Only in memory, for each account and trip. */
type UnconfirmedRepayment={id:string;mutationId:string;amount:number;day:string};
const unconfirmed=new Map<string,Map<string,UnconfirmedRepayment>>();
function Balances({incomplete,trip,projected,save,remove,onRefresh,user,role,busy,overdueDays=0}:{incomplete:boolean;onRefresh:()=>void;overdueDays?:number;trip:Trip;remove:import('./common.js').Remove;user:User|null|undefined;role:string;projected:{invalid:boolean;values:Record<string,number>;transfers:{from:string;to:string;amount:number}[];optimal:boolean};save:import('./common.js').Save;busy:boolean}){
 const family=(id:string)=>trip.families.find(f=>f.id===id)?.name??t.balances.unknownFamily;
 const [from,setFrom]=useState(''),[to,setTo]=useState(''),[amount,setAmount]=useState('');
 const [sheet,setSheet]=useState<{payment?:Payment;preset?:{from:string;to:string;amount:number}}|null>(null);
 const [paymentError,setPaymentError]=useState(''),[recording,setRecording]=useState(false);
 /**
  * Repayments sent without an answer, one for each pair of families. The same one is sent again as the same change, so it
  * is stored once. Another amount may be a correction or one more repayment, so a stored one is never replaced here: the
  * person is told, and decides. They are kept beside this page, which goes away when another one is opened.
  */
 const open=unconfirmed.get(`${user?.id} ${trip.id}`)??new Map<string,UnconfirmedRepayment>(),working=useRef(false);
 unconfirmed.set(`${user?.id} ${trip.id}`,open);
 const pair=from+' '+to,form=useRef({pair,amount});form.current={pair,amount};
 const holds=(which:string,value:number)=>form.current.pair===which&&cents(form.current.amount)===value;
 const recorded=(stored:Payment)=>setPaymentError(t.balances.firstRecorded(formatCurrency(stored.amount,trip.currency)));
 useEffect(()=>{
  for(const [which,sent] of open){
   const stored=trip.payments.find(p=>p.id===sent.id);if(!stored)continue;
   open.delete(which);
   if(holds(which,stored.amount)){setAmount('');setPaymentError('');}
   else if(form.current.pair===which)recorded(stored);
   else if(!open.size)setPaymentError(now=>now===t.balances.notConfirmed?'':now);
  }
 },[trip.payments]);
 const record=async(e:FormEvent)=>{
  e.preventDefault();
  if(working.current||incomplete||role==='viewer')return;
  const value=cents(amount);
  if(!from||!to||from===to||!Number.isSafeInteger(value)||value<=0){
   setPaymentError(t.balances.invalid);return;
  }
  const find=async(id:string)=>(await api.trip(trip.id)).trip.payments.find(p=>p.id===id);
  let sent=open.get(pair)??{id:uid(),mutationId:uid(),amount:value,day:today()},reason:unknown;
  working.current=true;setRecording(true);setPaymentError('');
  try{
   if(sent.amount!==value){
    const stored=await find(sent.id);
    if(stored){open.delete(pair);onRefresh();recorded(stored);return;}
    sent={...sent,amount:value,day:today()};
   }
   open.set(pair,sent);
   await save('payment',{id:sent.id,from,to,amount:value,date:sent.day,version:0},undefined,{mutationId:sent.mutationId,onFailure:error=>{reason=error;}});
   // The list may have shown it already, and something else may have been typed meanwhile.
   if(open.delete(pair)&&holds(pair,value))setAmount('');
  }catch{
   const code=(reason as {code?:string}|undefined)?.code??'';
   // The list has shown it in the meantime, and the form says so.
   if(!open.has(pair))return;
   setPaymentError(t.balances.notConfirmed);
   // The earlier amount arrived after all, so this one was not taken.
   if(ARRIVED.includes(code)){
    const stored=await find(sent.id).catch(()=>null);
    if(stored===null)return;
    // Not there any more: somebody has removed it, so the next one is a new one.
    open.delete(pair);if(stored)recorded(stored);
   }else if(reason&&['conflict','rejected'].includes(classifyFailure(reason))){
    open.delete(pair);if(code==='REPAYMENT_GONE')setPaymentError(errorText(reason));
   }
  }
  finally{working.current=false;setRecording(false);}
 };
 const summary=projected.transfers.length?projected.transfers.map(x=>t.balances.pays(family(x.from),family(x.to),`${formatCurrency(x.amount,trip.currency)} ${trip.currency??'EUR'}`)).join('\n'):t.balances.settled;
 return <>{overdueDays>0&&<div className="urgent-banner" role="alert"><AlertTriangle size={22} aria-hidden="true"/><div><strong>{t.balances.overdueFor(overdueDays)}</strong><p>{t.balances.stillOpen(trip.name,fmt(trip.end),projected.transfers.length)} {trip.remindersOff?t.balances.remindersPaused:t.balances.remindersWeekly} {t.balances.recordEach}</p></div></div>}<div className="balance-banner"><div><span className="eyebrow">{t.balances.fairWay}</span><h2>{incomplete?t.balances.incomplete:projected.transfers.length?t.balances.ready:t.balances.settled}</h2><p>{incomplete?t.balances.incompleteHint:projected.optimal?t.balances.fewest:t.balances.simplified}</p></div><Wallet size={58}/></div><div className="two-column"><section className="card"><div className="card-head"><h2>{t.balances.who}</h2><button className="text-button" onClick={async()=>{await navigator.clipboard.writeText(summary);}}>{t.balances.copy}</button></div>{projected.transfers.length?projected.transfers.map((x,i)=><div className="transfer-row" key={i}><span className="number-badge">{i+1}</span><div><strong>{family(x.from)}</strong><small>{t.balances.paysTo(family(x.to))}</small>{overdueDays>0&&<span className="overdue-badge">{t.balances.overdue(overdueDays)}</span>}</div><b>{formatCurrency(x.amount,trip.currency)}</b><button type="button" disabled={incomplete||role==='viewer'} className="text-button row-action" onClick={()=>setSheet({preset:x})} aria-label={t.balances.markLabel(family(x.from),family(x.to))}>{t.balances.markPaid}</button></div>):<Empty icon={<Check/>} heading={incomplete?t.balances.provisional:t.balances.nothing} body={incomplete?t.balances.mayBeMissing:t.balances.even}/>}</section><section className="card"><div className="card-head"><h2>{t.balances.families}</h2></div>{trip.families.map(f=><div className="balance-row" key={f.id}><span className="avatar">{f.name.slice(0,1).toUpperCase()}</span><div><strong>{f.name}</strong><small>{projected.values[f.id]>0?t.balances.state.owed:projected.values[f.id]<0?t.balances.state.owes:incomplete?t.balances.state.provisional:t.balances.state.settled}</small></div><b className={(projected.values[f.id]??0)>=0?'positive':'negative'}>{formatCurrency(Math.abs(projected.values[f.id]??0),trip.currency)}</b></div>)}{!trip.families.length&&<Empty icon={<Users/>} heading={t.balances.addFamilies} body={t.balances.addFamiliesHint}/>}</section></div><section className="card narrow-card"><div className="card-head"><div><span className="eyebrow">{t.balances.alreadyPaid}</span><h2>{t.balances.record}</h2></div></div><form className="inline-form" onSubmit={record}>{paymentError&&<p role="alert">{paymentError}</p>}<div className="form-row"><label>{t.balances.from}<select value={from} onChange={e=>setFrom(e.target.value)} required><option value="">{t.balances.chooseFamily}</option>{trip.families.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label><label>{t.balances.to}<select value={to} onChange={e=>setTo(e.target.value)} required><option value="">{t.balances.chooseFamily}</option>{trip.families.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label><label>{t.balances.amountIn(trip.currency??'EUR')}<input value={amount} onChange={e=>setAmount(e.target.value)} inputMode="decimal" placeholder={money(2500)} required/></label></div><AmountRead value={amount} currency={trip.currency}/><Button type="submit" disabled={busy||recording||incomplete||role==='viewer'}>{recording?common.saving:t.balances.recordPayment} <Check size={17}/></Button></form></section><section className="card narrow-card"><div className="card-head"><div><span className="eyebrow">{t.balances.alreadySettled}</span><h2>{t.balances.recorded}</h2></div></div><RepaymentList trip={trip} user={user} role={role} onOpen={p=>setSheet({payment:p})}/></section>{sheet&&<RepaymentSheet trip={trip} payment={sheet.payment} preset={sheet.preset} save={save} remove={remove} busy={busy} onClose={()=>setSheet(null)}/>}</>;
}
function Scan({trip,selected,onQueued,onDone,onMessage}:{trip:Trip;selected:string;/** A photo waits on this device now. */onQueued:()=>Promise<void>;onDone:()=>void;/** `fades` is for a plain confirmation; a problem stays until tapped. */onMessage:(s:string,fades?:boolean)=>void}){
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
 // The rest is not sent under the name of whoever is signed in by then.
 const upload=async()=>{if(!files.length)return;const db=localDb;let queued=0,sent=0;const left:typeof files=[];
  if(one){
   setBusy(t.scan.uploadingPhotos(files.length));
   try{const photos:File[]=[];for(const item of files)photos.push(await shrinkPhoto(item.file));if(db!==localDb)return;const [first,...more]=photos;
    if(trusted()){await queuePhoto(selected,first,more);countFunction('receiptScanned');await onQueued();setBusy('');onMessage(t.scan.savedOne);onDone();return;}
    await api.receipt(selected,first,files[0].id,more);countFunction('receiptScanned');setBusy('');onMessage(t.scan.uploadedOne(files.length),true);onDone();}
   catch(error){setBusy('');setFailed(files.length);onMessage(errorText(error,t.scan.couldNotUpload));}
   return;
  }
  for(const [i,item] of files.entries()){setBusy(t.scan.uploadingOf(i+1,files.length));
   try{const photo=await shrinkPhoto(item.file);if(db!==localDb)return;if(trusted()){await queuePhoto(selected,photo);queued++;countFunction('receiptScanned');await onQueued();}else{await api.receipt(selected,photo,item.id);sent++;countFunction('receiptScanned');}}catch{left.push(item);}}
  setBusy('');
  if(left.length){setFiles(left);setFailed(left.length);onMessage(t.scan.someFailed(sent+queued,left.length));return;}
  onMessage(queued?t.scan.saved(queued):t.scan.uploaded(sent));onDone();};
 return <div className="scan-form">
  <div className="upload-zone">
   <ImagePlus size={34}/><strong>{!files.length?t.scan.add:one?t.scan.oneReady(files.length):t.scan.ready(files.length)}</strong>
   <p>{t.scan.hint}</p>
   <div className="upload-buttons">
    <label className="btn btn-secondary"><Camera size={17}/> {t.scan.take}<input type="file" aria-label={t.scan.takeLabel} accept="image/*" capture="environment" onChange={e=>{add(e.target.files);e.target.value='';}}/></label>
    <label className="btn btn-secondary"><ImagePlus size={17}/> {t.scan.choose}<input type="file" aria-label={t.scan.chooseLabel} accept="image/*" multiple onChange={e=>{add(e.target.files);e.target.value='';}}/></label>
   </div>
  </div>
  {files.length>1&&<div className="segmented scan-kind" role="group" aria-label={t.scan.photosAre}>{[true,false].map(v=><button key={String(v)} type="button" className={together===v?'on':''} aria-pressed={together===v} onClick={()=>setTogether(v)}>{v?t.scan.long:t.scan.separate}</button>)}</div>}
  {files.length>1&&<p className="helper">{one?t.scan.longHint:t.scan.separateHint}</p>}
  {files.length>0&&<ul className="scan-thumbs" aria-label={t.scan.toUpload}>{files.map((f,i)=><li key={f.id}><img src={f.url} alt={t.scan.receipt(i+1)}/>{one&&<span className="scan-order" aria-hidden="true">{i+1}</span>}<button type="button" className="icon-button" aria-label={t.scan.remove(i+1)} onClick={()=>drop(f.id)} disabled={!!busy}><X size={16}/></button></li>)}</ul>}
  {failed>0&&<p className="form-error" role="alert">{t.scan.failed(failed)}</p>}
  <Button onClick={upload} disabled={!files.length||!!busy}>{busy||(one?t.scan.readOne(files.length):files.length>1?t.scan.readMany(files.length):t.scan.extract)} <Camera size={17}/></Button>
  <p className="helper">{t.scan.draftHint}</p>
 </div>;
}

/** Packing and shopping share one tab; this switches between them and shows what is still open on each. */
function ListSwitch({trip,tab,onTab}:{trip:Trip;tab:Tab;onTab:(t:Tab)=>void}){
 const toPack=(trip.gear??[]).filter(i=>!i.packed).length,toBuy=trip.shopping.filter(i=>!i.done).length;
 return <div className="segmented list-switch" role="group" aria-label={t.lists.label}>{([['packing',Luggage,toPack],['shopping',ShoppingBasket,toBuy]] as const).map(([key,Icon,count])=><button key={key} type="button" className={tab===key?'on':''} aria-pressed={tab===key} onClick={()=>onTab(key)}><Icon size={16} aria-hidden="true"/>{t.lists[key]}{count>0&&<small aria-hidden="true">{count}</small>}</button>)}</div>;
}

/** Small notes at the bottom of the screen that fade by themselves; tap to dismiss. */
function LiveNotices({notices,onDismiss}:{notices:{id:string;text:string}[];onDismiss:(id:string)=>void}){
 return <div className="live-notices" role="status" aria-live="polite">{notices.map(n=><button type="button" key={n.id} className="live-notice" onClick={()=>onDismiss(n.id)}><ShoppingCart size={16} aria-hidden="true"/><span>{n.text}</span></button>)}</div>;
}
