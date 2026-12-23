import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {test as base,type Page} from '@playwright/test';
import {createApp} from '../../../apps/server/src/app.js';
import {Store} from '../../../apps/server/src/store.js';
import type {Command} from '../../../packages/domain/src/model.js';

export const owner={id:'owner',name:'Owner',email:'owner@example.invalid',admin:true};
const friend={id:'friend',name:'Friend',email:'friend@example.invalid',admin:false};

/** The app on a shared device, so without the queue, in front of the real server code. Three families of one: Alex, Jordan and Kim. */
async function setup(page:Page,dataDir:string){
 const store=new Store(new DatabaseSync(':memory:'));
 for(const user of [owner,friend])store.addUser(user);
 store.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update('synthetic').digest('hex'),owner.id,Date.now()+600_000);
 const app=await createApp({store,dataDir,adminEmail:owner.email,secret:'synthetic test configuration only',startWorker:false,sendMail:async()=>{}});
 const id=store.createTrip(owner,'Lake week','2026-05-01','2026-05-08',undefined,false,'EUR').id;
 store.db.prepare('INSERT INTO memberships(trip_id,email,role) VALUES(?,?,?)').run(id,friend.email,'organizer');
 let count=0;
 /** What someone else did on another device, straight to the server. */
 const other=(entity:Command['entity'],value:unknown,expectedVersion=0,action:Command['action']='save')=>
  store.mutate(friend,id,{mutationId:`other-${++count}`,entity,action,expectedVersion,value});
 for(const [family,person,email] of [['cedar','Alex',owner.email],['elm','Jordan',friend.email],['fir','Kim','']]){
  other('family',{id:family,name:family[0].toUpperCase()+family.slice(1)});
  other('person',{id:person.toLowerCase(),name:person,familyId:family,weight:1,email});
 }
 const state={
  /** How many of the next writes are stored without their answer getting through. */
  lose:0,
  /** How many of the next writes never reach the server. */
  drop:0,
  /** Milliseconds until a change is answered. */
  delay:0,
  /** Without a connection nothing is read either. */
  offline:false,sent:[] as Command[],refused:[] as number[],
 };
 await page.route('**/api/v1/**',async route=>{
  const request=route.request(),url=new URL(request.url()),body=request.postData(),write=!!body&&request.method()==='POST';
  if(url.pathname.endsWith('/events'))return route.fulfill({status:204});
  if(state.offline)return route.abort('internetdisconnected');
  if(write&&state.drop){state.drop--;return route.abort('connectionreset');}
  const command=url.pathname.endsWith('/commands');
  if(command)state.sent.push(request.postDataJSON());
  const account=request.headers()['x-splitfairy-account'];
  const reply=await app.inject({method:request.method() as 'GET',url:url.pathname+url.search,
   headers:{cookie:'splitfairy_session=synthetic',...(body?{'content-type':'application/json'}:{}),...(account?{'x-splitfairy-account':account}:{})},...(body?{payload:body}:{})});
  if(write&&reply.statusCode>=400)state.refused.push(reply.statusCode);
  if(write&&state.lose){state.lose--;return route.abort('connectionreset');}
  if(command&&state.delay)await new Promise(done=>setTimeout(done,state.delay));
  await route.fulfill({status:reply.statusCode,contentType:reply.headers['content-type'] as string,body:reply.rawPayload});
 });
 return {id,state,other,app,store,get:()=>store.getTrip(owner,id),open:(section:string)=>page.goto(`/trips/${id}/${section}`)};
}
export type World=Awaited<ReturnType<typeof setup>>;
export const test=base.extend<{world:World}>({world:async({page},use)=>{
 const dataDir=mkdtempSync(join(tmpdir(),'sf-shared-')),world=await setup(page,dataDir);
 await use(world);
 await page.unrouteAll({behavior:'ignoreErrors'});
 await world.app.close();world.store.db.close();rmSync(dataDir,{recursive:true});
}});
