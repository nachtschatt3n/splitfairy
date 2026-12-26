import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,test as base,type Page} from '@playwright/test';
import {createApp} from '../../apps/server/src/app.js';
import type {Command,Currency} from '../../packages/domain/src/model.js';
import {settleStatus} from '../../packages/domain/src/settle-status.js';
import {currencyTrip,organizer} from './currency-trip.js';

/** The app in the browser against the real server code, on the trip of the currency cases: Ana (Cedar) and Ben (Elm). */
async function start(page:Page,currency:Currency){
 const t=currencyTrip(currency),dataDir=mkdtempSync(join(tmpdir(),'sf-currency-')),state={offline:false,open:0,sent:[] as Command[]};
 t.store.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update('synthetic').digest('hex'),organizer.id,Date.now()+600_000);
 const app=await createApp({store:t.store,dataDir,adminEmail:organizer.email,secret:'synthetic test configuration only',startWorker:false,sendMail:async()=>{}});
 await page.addInitScript(user=>localStorage.setItem('splitfairy-personal-device',user),organizer.id);
 await page.route('**/api/v1/**',async route=>{
  if(state.offline)return route.abort('internetdisconnected');
  const request=route.request(),url=new URL(request.url()),body=request.postData(),account=request.headers()['x-splitfairy-account'];
  if(url.pathname.endsWith('/events'))return route.fulfill({status:204});
  if(url.pathname.endsWith('/commands'))state.sent.push(request.postDataJSON());
  state.open++;
  try{const reply=await app.inject({method:request.method() as 'GET',url:url.pathname+url.search,
   headers:{cookie:'splitfairy_session=synthetic',...(body?{'content-type':'application/json'}:{}),...(account?{'x-splitfairy-account':account}:{})},...(body?{payload:body}:{})});
  await route.fulfill({status:reply.statusCode,contentType:'application/json',body:reply.payload});}finally{state.open--;}
 });
 const signal=(name:'online'|'offline')=>page.evaluate(event=>{window.dispatchEvent(new Event(event));},name);
 /** What another device did reaches this one with the next refresh. */
 const online=async()=>{state.offline=false;await signal('online');await expect.poll(async()=>(await outbox()).filter(e=>e.state==='pending').length,{timeout:15_000}).toBe(0);};
 const outbox=()=>page.evaluate(async id=>{const path='/apps/web/src/offline.ts';return (await import(path)).pendingFor(id);},t.id) as Promise<{state:string;command:Command}[]>;
 return {...t,app,state,outbox,online,dialog:page.getByRole('dialog'),
  /** An answer that is still on its way would say that the app is back, so the event comes after the last one. */
  offline:async()=>{state.offline=true;await expect(async()=>{expect(state.open).toBe(0);await signal('offline');await page.waitForTimeout(100);await expect(page.locator('.sync-indicator.offline')).toHaveCount(1,{timeout:200});}).toPass({timeout:10_000});},
  open:(tab:string)=>page.goto(`/trips/${t.id}/${tab}`),
  balance:()=>settleStatus(t.trip(),'2026-03-10').balances.cedar,
  close:async()=>{await page.unrouteAll({behavior:'ignoreErrors'});await app.close();t.store.db.close();rmSync(dataDir,{recursive:true});}};
}
export type World=Awaited<ReturnType<typeof start>>;
export const test=base.extend<{ledger:Currency;world:World}>({ledger:['EUR',{option:true}],world:async({page,ledger},use)=>{
 const world=await start(page,ledger);
 await use(world);
 await world.close();
}});
/** Intl puts a narrow or a fixed space between amount and sign. */
export const plain=(text:string)=>text.replace(/[\u00a0\u202f]/g,' ');
/** Nothing is wider than the screen, and no button or field label cuts its words off. */
export const fits=async(page:Page,where:string)=>expect(await page.evaluate(()=>{
 const wide=[...document.querySelectorAll<HTMLElement>('main button,main p,main b,main small,[role=dialog] button,[role=dialog] label,[role=dialog] p,[role=dialog] legend,[role=dialog] dd,[role=dialog] pre')].filter(el=>{
  const box=el.getBoundingClientRect();if(!box.width||el.closest('.filter-chips,.day-strip'))return false;
  return box.right>innerWidth+1||box.left<-1||el.matches('button:not(.receipt-target button)')&&el.scrollWidth>el.clientWidth+1;
 }).map(el=>el.innerText.slice(0,60));
 return document.documentElement.scrollWidth>innerWidth?[...wide,'page']:wide;
}),where).toEqual([]);
