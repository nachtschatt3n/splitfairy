import type {FastifyReply,FastifyRequest} from 'fastify';
import {CodedError} from '../../../packages/domain/src/errors.js';

/** The largest body any route takes. */
export const LARGEST=16_000_000;
/** Bodies up to this size do not have to wait for uploads. All but the longest receipts are saved in far less. */
export const ORDINARY=1_000_000;
/** How long a request may stay in a room without being worked on. The app gives up after the same time. */
const STAY_MS=180_000;
/** How often a body that is arriving is looked at, and what has to have come in since: 1 KB a second. */
const LOOK_MS=30_000,TRICKLE=30_000;
/** After this long a request may go ahead of a larger one it does not delay. */
const PATIENCE_MS=1000;

type Seat={user:string;size:number;since:number;inside:boolean;ahead:boolean;working:boolean;admit:()=>void;leave:()=>void};
type Room={/** Bytes one person may hold, and everybody together. */each:number;total:number;/** Requests of one person that may wait. */queue:number;
 /** What a request counts at least. */least?:number;/** Whether an answer nobody reads is given up as well. Off for one that never ends. */limited?:boolean;lookMs?:number;stayMs?:number};
/** The seat a handler wrapped in `hold` keeps. */
const seats=new WeakMap<object,Seat>();

/**
 * A share of the server's memory. A request waits outside, unread, until there is room for it. The next in turn goes
 * first, except that nobody waits for the backlog of somebody else, and that a small request goes ahead of a large
 * one when the large one could still enter as soon as those before it have left.
 */
export function openRoom(who:(request:FastifyRequest)=>string,{each,total,queue,least=1,limited=true,lookMs=LOOK_MS,stayMs=STAY_MS}:Room){
 const held=new Map<string,number>();let waiting:Seat[]=[],used=0,ahead=0;
 const next=()=>{
  let first:Seat|undefined;
  for(const seat of [...waiting]){
   if((held.get(seat.user)??0)+seat.size>each)continue;
   const fits=used+seat.size<=total;
   if(first?!fits||Date.now()-seat.since<PATIENCE_MS||ahead+seat.size+first.size>total:!fits){first??=seat;continue;}
   waiting=waiting.filter(other=>other!==seat);seat.inside=true;seat.ahead=!!first;
   used+=seat.size;if(seat.ahead)ahead+=seat.size;
   held.set(seat.user,(held.get(seat.user)??0)+seat.size);seat.admit();
  }
 };
 /** Resolves once the request may go on. The seat is given back when the answer is out or the sender is gone. */
 const enter=(request:FastifyRequest,reply:FastifyReply,size=Number(request.headers['content-length']??each))=>new Promise<Seat>((resolve,reject)=>{
  const user=who(request);let timer:NodeJS.Timeout|undefined;
  const seat:Seat={user,size:Math.max(least,Math.min(size,each)),since:Date.now(),inside:false,ahead:false,working:false,
   admit(){
    clearTimeout(timer);
    if(limited){
     const started=Date.now(),{socket}=request.raw;let seen=socket.bytesRead;
     timer=setInterval(()=>{
      const slow=request.raw.complete===false&&socket.bytesRead-seen<TRICKLE*lookMs/LOOK_MS;seen=socket.bytesRead;
      if(!seat.working&&(slow||Date.now()-started>=stayMs))reply.raw.destroy();
     },lookMs).unref();
    }
    resolve(seat);
   },
   leave(){
    seat.leave=()=>{};clearTimeout(timer);
    if(seat.inside){
     used-=seat.size;if(seat.ahead)ahead-=seat.size;const rest=held.get(user)!-seat.size;
     if(rest)held.set(user,rest);else held.delete(user);
    }else{waiting=waiting.filter(other=>other!==seat);reject(Object.assign(new CodedError('REQUEST_STOPPED'),{statusCode:400}));}
    next();
   }};
  // A sender can hang up while the request is being worked on. It is still in memory then.
  const gone=()=>{if(!seat.working)seat.leave();};
  reply.raw.once('finish',gone).once('close',gone);
  const refuse=()=>{
   waiting=waiting.filter(other=>other!==seat);seat.leave=()=>{};next();
   reply.header('Retry-After','10');reject(Object.assign(new CodedError('TOO_MUCH_AT_ONCE'),{statusCode:429}));
  };
  waiting.push(seat);next();
  if(seat.inside)return;
  if(waiting.filter(other=>other.user===user).length>queue)return refuse();
  // Nobody reads from a sender who waits, so one who has hung up is not noticed and has to be given up as well.
  timer=setTimeout(()=>{next();if(!seat.inside)timer=setTimeout(refuse,stayMs).unref();},PATIENCE_MS+1).unref();
 });
 return {enter};
}
/** Keeps the seat of a body until the handler is done with it, also when the sender hangs up. */
const hold=<T>(handler:(request:FastifyRequest,reply:FastifyReply)=>Promise<T>)=>async(request:FastifyRequest,reply:FastifyReply)=>{
 const seat=seats.get(request);if(!seat)return handler(request,reply);
 seat.working=true;
 try{return await handler(request,reply);}finally{seat.leave();}
};
/** Holds back bodies until there is room for them. A photo in a JSON body takes several times its size in memory, so
 *  this has to happen before the body is read: `enter` and `enterLarge` are `onRequest` hooks, and `hold` wraps the
 *  handler. One person may hold one body of the largest size, and all together half as much again, so that one large
 *  upload does not keep everybody else waiting. `enterLarge` has a separate room for ordinary bodies. */
export function uploadRoom(who:(request:FastifyRequest)=>string,options:Partial<Room>={}){
 const large=openRoom(who,{each:LARGEST,total:1.5*LARGEST,queue:4,...options});
 const ordinary=openRoom(who,{each:2*ORDINARY,total:12*ORDINARY,queue:16,least:16_000,...options});
 const enter=async(request:FastifyRequest,reply:FastifyReply)=>{seats.set(request,await large.enter(request,reply));};
 const enterLarge=async(request:FastifyRequest,reply:FastifyReply)=>{
  if(Number(request.headers['content-length']??LARGEST)>ORDINARY)return enter(request,reply);
  seats.set(request,await ordinary.enter(request,reply));
 };
 return {enter,enterLarge,hold};
}
