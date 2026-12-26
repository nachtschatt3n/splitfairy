import {z} from 'zod';
import {CodedError,type ErrorCode} from '../../../packages/domain/src/errors.js';
import {activitySchema,readActivities,type Activity,type FetchedRows} from '../../../packages/domain/src/wise-activity.js';

/** Fixed on purpose: a key goes to this address and to no other. */
const WISE='https://api.wise.com/2026Q4';
const LARGEST=2*1024*1024,PAGES=10,STEP_MS=8000,ALL_MS=30_000,DAY=86_400_000;
/** Wise does not say whether it filters by the day of a payment or of its last change, so it is asked for a while longer. */
const LATER_DAYS=45;
export type Fetch=(url:string,init:RequestInit)=>Promise<Response>;
/** Says what happened in our own words. The cause stays out: Node repeats a header, key included, in some errors. */
export class KeyError<C extends ErrorCode=ErrorCode> extends CodedError<C>{statusCode=422;}

const profiles=z.array(z.object({type:z.string(),id:z.number().int().positive()})).max(100);
const page=z.object({cursor:z.string().max(2000).nullish(),activities:z.array(activitySchema).max(100)});

/** The only two requests this app makes with a key. Both read. */
export function wiseReader(fetcher:Fetch=fetch,now:()=>number=Date.now){
 async function read<T>(key:string,path:string,shape:z.ZodType<T>,until:number):Promise<T>{
  const wait=Math.min(STEP_MS,until-now());
  if(wait<=0)throw new KeyError('KEY_SERVICE_DOWN');
  let status=0,retry:string|null=null,approval=false,text='';
  try{
   const response=await fetcher(`${WISE}${path}`,{method:'GET',redirect:'error',signal:AbortSignal.timeout(wait),headers:{Authorization:`Bearer ${key}`,Accept:'application/json','User-Agent':'Splitfairy (self-hosted trip planner)'}});
   status=response.status;retry=response.headers.get('retry-after');approval=response.headers.has('x-2fa-approval');
   if(status===200){
    let size=0;const parts:Uint8Array[]=[];
    for await(const part of response.body??[]){size+=part.length;if(size>LARGEST)throw new Error('too long');parts.push(part);}
    text=Buffer.concat(parts).toString('utf8');
   }else{
    // A filter in front of Wise answers 403 with a web page. That says nothing about the key.
    if(status===403&&!approval&&!/json/i.test(response.headers.get('content-type')??''))status=503;
    await response.body?.cancel();
   }
  }catch{throw new KeyError('KEY_SERVICE_DOWN');}
  if(status===401)throw new KeyError('KEY_REFUSED');
  if(status===403)throw new KeyError(approval?'KEY_APPROVAL':'KEY_DENIED');
  if(status===429){const seconds=Number(retry);throw new KeyError('KEY_BUSY',{minutes:seconds>0&&seconds<86_400?Math.ceil(seconds/60):5});}
  if(status!==200)throw new KeyError(status>=500?'KEY_SERVICE_DOWN':'KEY_FORMAT');
  try{return shape.parse(JSON.parse(text));}catch{throw new KeyError('KEY_FORMAT');}
 }
 const list=(profile:number,query:Record<string,string>)=>`/profiles/${profile}/activities?${new URLSearchParams(query)}`;
 return {
  /** The number of the personal account, once the key has shown that it can read payments. */
  async check(key:string):Promise<number>{
   const until=now()+ALL_MS,found=(await read(key,'/profiles',profiles,until)).find(p=>p.type.toUpperCase()==='PERSONAL');
   if(!found)throw new KeyError('KEY_NO_PROFILE');
   await read(key,list(found.id,{size:'1',status:'COMPLETED'}),page,until);
   return found.id;
  },
  /** All or nothing: a list that is cut off would look complete. */
  async rows(key:string,profile:number,from:string,to:string):Promise<FetchedRows>{
   const until=now()+ALL_MS,all:Activity[]=[];let pages=0;
   const since=new Date(from).toISOString(),end=new Date(Math.min(now(),Date.parse(to)+(LATER_DAYS+1)*DAY)).toISOString();
   if(end<=since)return {rows:[],unread:0,skipped:0};
   for(const monetaryResourceType of ['CARD_TRANSACTION','TRANSFER']){
    const cursors=new Set<string>();let cursor:string|null|undefined;
    do{
     if(++pages>PAGES)throw new KeyError('KEY_TOO_MANY');
     const next=await read(key,list(profile,{since,until:end,status:'COMPLETED',monetaryResourceType,size:'100',...(cursor?{nextCursor:cursor}:{})}),page,until);
     all.push(...next.activities);cursor=next.cursor;
     if(cursor&&cursors.has(cursor))throw new KeyError('KEY_FORMAT');
     if(cursor)cursors.add(cursor);
    }while(cursor);
   }
   return readActivities(all,from,to);
  },
 };
}
