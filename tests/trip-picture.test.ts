import {createHash,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {mkdtemp,realpath,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import sharp from 'sharp';
import {afterAll,afterEach,beforeAll,beforeEach,describe,expect,it} from 'vitest';
import {createApp} from '../apps/server/src/app.js';
import {tripPicture} from '../packages/domain/src/trip-picture.js';
import type {Command,Trip} from '../packages/domain/src/model.js';
import {overlay} from '../apps/web/src/overlay.js';
import {freshId,pairTrip,people,type PairTrip} from './support/pair-trip.js';
import {missing} from './support/tools.js';

type Who=keyof typeof people;
const as=(who:Who)=>({cookie:`splitfairy_session=${who}`});
let dataDir:string,t:PairTrip,app:Awaited<ReturnType<typeof createApp>>,image:string;
beforeAll(async()=>{image=(await sharp({create:{width:40,height:30,channels:3,background:'#3a7ca5'}}).jpeg().toBuffer()).toString('base64');});
beforeEach(async()=>{
 dataDir=mkdtempSync(join(tmpdir(),'sf-picture-'));t=pairTrip();
 for(const who of Object.keys(people))t.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update(who).digest('hex'),who,Date.now()+600_000);
 app=await createApp({store:t.store,dataDir,adminEmail:people.olga.email,secret:'synthetic trip picture secret',startWorker:false,sendMail:async()=>{}});
 for(const trip of [t.id,t.hills])t.store.mutate(people.olga,trip,save('stay',{id:'hut',name:'Hut',from:'2026-03-02',to:'2026-03-05'}));
 t.store.mutate(people.olga,t.id,save('event',{id:'walk',title:'Walk',date:'2026-03-04',kind:'activity',participants:[]}));
});
afterEach(async()=>{await app.close();t.db.close();rmSync(dataDir,{recursive:true});});
const save=(entity:Command['entity'],value:unknown,expectedVersion=0):Command=>({mutationId:freshId(),entity,action:'save',expectedVersion,value});
const remove=(entity:Command['entity'],id:string):Command=>({mutationId:freshId(),entity,action:'delete',expectedVersion:1,value:{id}});
const add=async(target:object,trip=t.id)=>{
 const reply=await app.inject({method:'POST',url:`/api/v1/trips/${trip}/photos`,headers:as('olga'),payload:{image,uploadId:randomUUID(),...target}});
 expect(reply.statusCode).toBe(201);return reply.json().id as string;
};
const choose=(who:Who|null,photoId:unknown,trip=t.id)=>app.inject({method:'PUT',url:`/api/v1/trips/${trip}/picture`,headers:who?as(who):{},payload:{photoId}});
/** What another device is given: for the trip list, and by the rule for Today. */
const shown=async(who:Who='ben')=>{
 const list=(await app.inject({url:'/api/v1/trips',headers:as(who)})).json(),{trip}=(await app.inject({url:`/api/v1/trips/${t.id}`,headers:as(who)})).json();
 const cover=list.find((x:{id:string})=>x.id===t.id).cover;expect(tripPicture(trip)?.id??null).toBe(cover);return cover;
};

it('shows the photo a member chose to everybody, and the first one while nobody has chosen',async()=>{
 expect(await shown()).toBeNull();
 const [first,second]=[await add({stayId:'hut'}),await add({eventId:'walk'})];
 expect(await shown()).toBe(first);expect(t.trip()).not.toHaveProperty('coverPhotoId');
 const reply=await choose('ana',second);
 expect(reply.statusCode).toBe(200);expect(reply.json()).toMatchObject({role:'member',trip:{coverPhotoId:second}});
 for(const who of ['ben','vic','olga'] as const)expect(await shown(who)).toBe(second);
 const {version,activity}=t.trip();expect(activity[0]).toMatchObject({actor:'ana',description:'save trip'});
 // The same choice again, as after a lost answer, changes nothing.
 expect((await choose('ana',second)).statusCode).toBe(200);expect(t.trip().version).toBe(version);
 await add({stayId:'hut'});expect(await shown()).toBe(second);
 await choose('ben',first);expect(await shown()).toBe(first);
});
it('refuses a viewer, an outsider, an archived trip and a photo of another trip',async()=>{
 const own=await add({stayId:'hut'}),mine=await add({stayId:'hut'}),foreign=await add({stayId:'hut'},t.hills),before=t.trip();
 const refused=async(who:Who|null,photo:unknown,status:number,code?:string)=>{const reply=await choose(who,photo);expect(reply.statusCode).toBe(status);if(code)expect(reply.json().code).toBe(code);};
 await refused('vic',mine,403);await refused('max',mine,403);await refused(null,mine,401);
 await refused('ana',foreign,400,'PHOTO_NOT_FOUND');await refused('ana','nothing',400,'PHOTO_NOT_FOUND');
 for(const photo of [null,undefined,'',7])await refused('ana',photo,400);
 expect(t.trip()).toEqual(before);
 t.settings({archived:true});const archived=t.trip();
 for(const who of ['ana','olga'] as const)await refused(who,mine,400,'TRIP_ARCHIVED');
 expect(t.trip()).toEqual(archived);expect(await shown()).toBe(own);
});
it('falls back to the first remaining photo, or to none, when the chosen photo, its stay or its plan is removed',async()=>{
 const [first,chosen]=[await add({stayId:'hut'}),await add({stayId:'hut'})];
 await choose('ana',chosen);
 await app.inject({method:'DELETE',url:`/api/v1/trips/${t.id}/photos/${first}`,headers:as('olga')});
 expect(t.trip().coverPhotoId).toBe(chosen);
 const again=await add({stayId:'hut'});
 await app.inject({method:'DELETE',url:`/api/v1/trips/${t.id}/photos/${chosen}`,headers:as('olga')});
 expect(t.trip()).not.toHaveProperty('coverPhotoId');expect(await shown()).toBe(again);

 const dish=await add({eventId:'walk'});await choose('ana',dish);
 t.store.mutate(people.ben,t.id,remove('event','walk'));
 expect(t.trip()).not.toHaveProperty('coverPhotoId');expect(await shown()).toBe(again);

 t.store.mutate(people.olga,t.id,save('event',{id:'swim',title:'Swim',date:'2026-03-04',kind:'activity',participants:[]}));
 const lake=await add({eventId:'swim'});await choose('ana',again);
 t.store.mutate(people.ben,t.id,remove('stay','hut'));
 expect(t.trip()).not.toHaveProperty('coverPhotoId');expect(await shown()).toBe(lake);
 await choose('ana',lake);t.store.mutate(people.ben,t.id,remove('event','swim'));
 expect(t.trip()).not.toHaveProperty('coverPhotoId');expect(await shown()).toBeNull();
});
it('shows the same offline while a removal waits, and the choice again when the removal is discarded',async()=>{
 const [first,dish]=[await add({stayId:'hut'}),await add({eventId:'walk'})];await choose('ana',dish);
 const saved=t.trip(),waiting=remove('event','walk'),local=overlay(saved,[waiting]);
 expect(tripPicture(local)?.id).toBe(first);
 expect(tripPicture(overlay(saved,[]))?.id).toBe(dish);expect(tripPicture(overlay(saved,[save('trip',{name:'Lakes'},saved.version)]))?.id).toBe(dish);
 t.store.mutate(people.ana,t.id,waiting);expect(tripPicture(t.trip())?.id).toBe(tripPicture(local)?.id);
});
it('keeps the choice through every other change, and out of what an assistant reads',async()=>{
 await add({stayId:'hut'});const second=await add({stayId:'hut'});await choose('ana',second);
 t.settings({name:'Lakes',theme:'coast'});t.store.mutate(people.ana,t.id,save('stay',{...t.trip().stays![0],name:'Cabin'},1));t.settings({archived:true});t.settings({archived:false});
 expect(await shown()).toBe(second);
 const {token}=t.store.createAccessToken(people.ana,'assistant');
 const reply=await app.inject({method:'POST',url:'/mcp',headers:{authorization:`Bearer ${token}`,accept:'application/json, text/event-stream'},payload:{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'get_trip',arguments:{trip_id:t.id}}}});
 expect(reply.body).toContain('Lakes');expect(reply.body).toContain(second);expect(reply.body).not.toContain('coverPhotoId');
});

/** Run from its tag, as after a rollback. CI checks out every tag; a clone without it skips. */
let commit:string|null=null;try{commit=execFileSync('git',['rev-parse','--verify','--quiet','refs/tags/v1.0.0^{commit}'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();}catch{/* no such tag here */}
if(!commit&&process.env.CI)throw new Error('CI must provide the v1.0.0 tag');
describe.skipIf(missing(commit,'the v1.0.0 tag'))('v1.0.0 run from its own code',{timeout:30_000},()=>{
 let work='',old:any;
 beforeAll(async()=>{
  work=await realpath(await mkdtemp(join(tmpdir(),'splitfairy-picture-old-')));
  execFileSync('tar',['-x','-C',work],{input:execFileSync('git',['archive',commit!,'apps','packages','scripts','package.json','tsconfig.json'],{maxBuffer:1e8})});
  await symlink(await realpath(resolve('node_modules')),join(work,'node_modules'));
  old={...await import(join(work,'apps/server/src/store.ts')),overlay:(await import(join(work,'apps/web/src/overlay.ts'))).overlay};
 },60_000);
 afterAll(()=>rm(work,{recursive:true,force:true}));
 it('keeps the choice when it saves the trip, and one it leaves behind does no harm',async()=>{
  const [first,second]=[await add({stayId:'hut'}),await add({stayId:'hut'})];await choose('ana',second);
  const previous=new old.Store(t.db),trip=():Trip=>previous.getTrip(people.olga,t.id);
  previous.mutate(people.olga,t.id,save('trip',{name:'Lakes'},trip().version));
  previous.mutate(people.ana,t.id,save('stay',{...trip().stays![0],name:'Cabin'},1));
  expect(old.overlay(trip(),[save('trip',{name:'Hills'},trip().version)])).toMatchObject({name:'Hills',coverPhotoId:second});
  expect(trip()).toMatchObject({name:'Lakes',coverPhotoId:second});expect(await shown()).toBe(second);
  // It removes the photo without clearing the choice.
  previous.removePhoto(people.olga,t.id,second);
  expect(trip().coverPhotoId).toBe(second);expect(await shown()).toBe(first);
  const third=await add({stayId:'hut'});t.store.removePhoto(people.olga,t.id,first);
  expect(t.trip()).not.toHaveProperty('coverPhotoId');expect(await shown()).toBe(third);
 });
});
