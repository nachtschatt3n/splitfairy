import {createContext,useCallback,useContext,useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';

/**
 * Ticking off a list item: the tap is saved at once (so everyone sees it), the item is struck
 * through and flashes, but it stays where it is for a few seconds, so a second tap undoes a slip
 * and nothing moves under the finger. Then it slides down to the ticked items. Nothing blocks taps.
 */
const SETTLE=5000;

type Item={id:string;version:number};
/** A list item as it is on screen, what a tick makes of it, and how that is saved. */
type Row={item:Item;change:(item:Item,done:boolean)=>Item;send:(next:Item,item:Item)=>Promise<boolean>};
type Tick={held:(id:string)=>boolean;flashing:(id:string)=>boolean;arriving:(id:string)=>boolean;shown:(id:string,actual:boolean)=>boolean;tick:(id:string,next:boolean,row:Row)=>void;rows:Map<string,Row>};
const TickContext=createContext<Tick|null>(null);

/** Open items first, then the ticked ones under a small divider such as "Bought · 3". `isDone` should come from `useSettled`. */
export function withDone<T>(items:T[],isDone:(item:T)=>boolean,label:string,row:(item:T)=>ReactNode){
 const open=items.filter(i=>!isDone(i)),done=items.filter(isDone);
 return <>{open.map(row)}{done.length>0&&open.length>0&&<p className="done-divider" aria-hidden="true"><span>{label} · {done.length}</span></p>}{done.map(row)}</>;
}

/** One provider for the whole trip, so every list shares the same held items. */
export function TickProvider({children}:{children:ReactNode}){
 const [hold,setHold]=useState<Map<string,number>>(()=>new Map());
 const [flash,setFlash]=useState<Set<string>>(()=>new Set());
 const [arrive,setArrive]=useState<Set<string>>(()=>new Set());
 // What the box shows until the saved trip catches up with the tap.
 const [optimistic,setOptimistic]=useState<Map<string,boolean>>(()=>new Map());
 // The rows as last drawn, what is still being saved for each item, and when the box stops showing the tap.
 const [rows]=useState(()=>new Map<string,Row>()),saving=useRef(new Map<string,{wanted:boolean}>()),settling=useRef(new Map<string,ReturnType<typeof setTimeout>>());
 const holdRef=useRef(hold);holdRef.current=hold;
 const brief=(set:typeof setFlash,id:string,ms:number)=>{set(s=>new Set(s).add(id));setTimeout(()=>set(s=>{const n=new Set(s);n.delete(id);return n;}),ms);};
 useEffect(()=>{
  if(!hold.size)return;
  const timer=setInterval(()=>{
   const now=Date.now(),due=[...holdRef.current].filter(([,until])=>until<=now).map(([id])=>id);
   if(!due.length)return;
   setHold(h=>{const n=new Map(h);for(const id of due)n.delete(id);return n;});
   for(const id of due)brief(setArrive,id,600);
  },250);
  return()=>clearInterval(timer);
 },[hold.size]);
 /**
  * Saves the taps on one item one after the other, until the last one is saved. A change is refused unless it is
  * made on the newest version, which without the queue is only on screen some time after the answer.
  */
 const saveTaps=async(id:string,row:Row,job:{wanted:boolean})=>{
  for(let {item}=row;;){
   const {change,send}=rows.get(id)??row,done=job.wanted,next=change(item,done);
   if(!await send(next,item)||job.wanted===done)return;
   const drawn=rows.get(id)?.item;
   item=drawn&&drawn.version>item.version?drawn:{...next,version:item.version+1};
  }
 };
 const tick=useCallback((id:string,next:boolean,row:Row)=>{
  clearTimeout(settling.current.get(id));
  setOptimistic(o=>new Map(o).set(id,next));
  if(next){setHold(h=>new Map(h).set(id,Date.now()+SETTLE));brief(setFlash,id,750);}
  else setHold(h=>{const n=new Map(h);n.delete(id);return n;});
  const running=saving.current.get(id);if(running){running.wanted=next;return;}
  const job={wanted:next};saving.current.set(id,job);
  void saveTaps(id,row,job).finally(()=>{
   saving.current.delete(id);
   settling.current.set(id,setTimeout(()=>{settling.current.delete(id);setOptimistic(o=>{const n=new Map(o);n.delete(id);return n;});},1500));
  });
 },[]);
 const value:Tick={held:id=>hold.has(id),flashing:id=>flash.has(id),arriving:id=>arrive.has(id),shown:(id,actual)=>optimistic.has(id)?optimistic.get(id)!:actual,tick,rows};
 return <TickContext.Provider value={value}>{children}</TickContext.Provider>;
}

/** For one row: what the box shows, its highlight, and the handler. Without a provider it just saves. */
export function useTick<T extends Item>(item:T,actual:boolean,change:(item:T,done:boolean)=>T,send:(next:T,item:T)=>Promise<boolean>){
 const ctx=useContext(TickContext),id=item.id,rows=ctx?.rows,row={item,change,send} as unknown as Row;
 useLayoutEffect(()=>{rows?.set(id,row);});
 useLayoutEffect(()=>()=>{rows?.delete(id);},[rows,id]);
 if(!ctx)return {checked:actual,className:'',toggle:()=>void send(change(item,!actual),item)};
 const checked=ctx.shown(id,actual);
 return {checked,className:ctx.flashing(id)?' just-ticked':ctx.arriving(id)?' settle-in':'',toggle:()=>ctx.tick(id,!checked,row)};
}

/** Where a row belongs: ticked items stay among the open ones while they are held. */
export function useSettled(){
 const ctx=useContext(TickContext);
 return (id:string,done:boolean)=>{if(!ctx)return done;const shown=ctx.shown(id,done);return shown&&!ctx.held(id);};
}
