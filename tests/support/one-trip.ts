import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {afterEach,beforeEach,vi} from 'vitest';
import {createApp,type Config} from '../../apps/server/src/app.js';
import {Store} from '../../apps/server/src/store.js';
import {setLanguage} from '../../apps/web/src/language.js';
import {ApiError} from '../../apps/web/src/api.js';
import {errorText} from '../../apps/web/src/i18n/errors.js';

export const owner={id:'owner',admin:true,name:'Owner',email:'owner@example.invalid'},other={id:'other',admin:false,name:'Other',email:'other@example.invalid'};
export const cookie=(user:{id:string})=>`splitfairy_session=${user.id}`;
export let dataDir:string,store:Store,trip:string,mails:{to:string;text:string}[];
const apps:Awaited<ReturnType<typeof createApp>>[]=[];
/** A server on the same database; more than one, for a restart. */
export async function start(more:Partial<Config>={}){
 const app=await createApp({store,dataDir,adminEmail:owner.email,secret:'a very long integration test secret',startWorker:false,sendMail:async(to,_subject,text)=>{mails.push({to,text});},...more});
 apps.push(app);return app;
}
export type App=Awaited<ReturnType<typeof start>>;
export function addSession(user:{id:string}){store.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update(user.id).digest('hex'),user.id,Date.now()+30*86400_000);}
/** Before each test: two signed-in people, a trip of the first, and nothing sent. */
export function oneTrip(){
 beforeEach(()=>{
  dataDir=mkdtempSync(join(tmpdir(),'sf-trip-'));store=new Store(new DatabaseSync(':memory:'));mails=[];
  for(const user of [owner,other]){store.addUser(user);addSession(user);}
  trip=store.createTrip(owner,'Trip','2026-03-01','2026-03-03').id;
 });
 afterEach(async()=>{vi.useRealTimers();for(const app of apps.splice(0))await app.close();store.db.close();rmSync(dataDir,{recursive:true});});
}
/** The English and the German text the app shows for a refusal. */
export function shown(status:number,body:any){
 const error=new ApiError(body.error,status,false,body.code,body.params);
 try{return (['en','de'] as const).map(language=>{setLanguage(language);return errorText(error,'?');});}finally{setLanguage('en');}
}
