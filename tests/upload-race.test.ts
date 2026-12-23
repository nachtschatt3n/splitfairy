import {createHash,randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,readdirSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import sharp from 'sharp';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createApp} from '../apps/server/src/app.js';
import {Store} from '../apps/server/src/store.js';
import {databaseName,verifyDatabase} from '../scripts/backup.js';

/** Runs once at the next moment of that kind, while the request that caused it waits. */
const moment=vi.hoisted(()=>({written:null as null|(()=>Promise<unknown>),listing:null as null|(()=>Promise<unknown>)}));
vi.mock('node:fs/promises',async original=>{
 const real=await original<typeof import('node:fs/promises')>();
 const once=async(kind:'written'|'listing')=>{const work=moment[kind];moment[kind]=null;await work?.();};
 return {...real,
  writeFile:async(...args:Parameters<typeof real.writeFile>)=>{await real.writeFile(...args);await once('written');},
  readdir:async(...args:any[])=>{await once('listing');return (real.readdir as any)(...args);}};
});

const owner={id:'owner',admin:true,name:'Owner',email:'owner@example.invalid'},headers={cookie:'splitfairy_session=synthetic'};
let dataDir:string,store:Store,app:Awaited<ReturnType<typeof createApp>>,trip:string,image:string,change=0;
beforeEach(async()=>{
 dataDir=mkdtempSync(join(tmpdir(),'sf-race-'));store=new Store(new DatabaseSync(join(dataDir,databaseName)));store.addUser(owner);
 store.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update('synthetic').digest('hex'),owner.id,Date.now()+600_000);
 trip=store.createTrip(owner,'Trip','2026-03-01','2026-03-03').id;
 app=await createApp({store,dataDir,adminEmail:owner.email,secret:'a very long integration test secret',startWorker:false,sendMail:async()=>{}});
 for(const id of ['cabin','hut'])expect((await command('save',{id,version:0,name:id,from:'2026-03-01',to:'2026-03-02'})).statusCode).toBe(200);
 image=(await sharp({create:{width:200,height:200,channels:3,background:'#3a7ca5'}}).png().toBuffer()).toString('base64');
});
afterEach(async()=>{moment.written=moment.listing=null;await app.close();store.db.close();rmSync(dataDir,{recursive:true});});
const command=(action:'save'|'delete',value:{id:string;version:number;[key:string]:unknown})=>app.inject({method:'POST',url:`/api/v1/trips/${trip}/commands`,headers,payload:{mutationId:`m${change++}`,entity:'stay',action,expectedVersion:value.version,value}});
const upload=(kind:'files'|'photos',stayId='cabin')=>app.inject({method:'POST',url:`/api/v1/trips/${trip}/${kind}`,headers,payload:kind==='files'?{stayId,name:'a.txt',data:Buffer.from('synthetic document').toString('base64')}:{stayId,image}});
const remove=(kind:'files'|'photos',id:string)=>app.inject({method:'DELETE',url:`/api/v1/trips/${trip}/${kind}/${id}`,headers});
const removeStay=(id:string)=>command('delete',{id,version:store.getTrip(owner,trip).stays!.find(s=>s.id===id)!.version});
const stored=(kind:string)=>existsSync(join(dataDir,kind,trip))?readdirSync(join(dataDir,kind,trip)).sort():[];
/** What the backup checks before it publishes anything: every listed attachment is there and whole. */
const backupAccepts=()=>verifyDatabase(dataDir,['files','photos'].flatMap(kind=>stored(kind).map(name=>({path:`${kind}/${trip}/${name}`,bytes:statSync(join(dataDir,kind,trip,name)).size,sha256:''}))));
const expectKept=async(kind:'files'|'photos',id:string)=>{
 expect((await app.inject({url:`/api/v1/trips/${trip}/${kind}/${id}`,headers})).statusCode).toBe(200);
 expect(()=>backupAccepts()).not.toThrow();
};

describe.each(['files','photos'] as const)('%s being uploaded',kind=>{
 it('survive the deletion of another one',async()=>{
  const other=(await upload(kind)).json().id;let deleted=0;
  moment.written=async()=>{deleted=(await remove(kind,other)).statusCode;};
  const answer=await upload(kind);
  expect([answer.statusCode,deleted]).toEqual([201,200]);await expectKept(kind,answer.json().id);
  expect(stored(kind).some(name=>name.startsWith(other))).toBe(false);
 });
 it('survive the deletion of another stay, which takes its own with it',async()=>{
  const other=(await upload(kind,'hut')).json().id;let deleted=0;
  moment.written=async()=>{deleted=(await removeStay('hut')).statusCode;};
  const answer=await upload(kind);
  expect([answer.statusCode,deleted]).toEqual([201,200]);await expectKept(kind,answer.json().id);
  expect(stored(kind).some(name=>name.startsWith(other))).toBe(false);
 });
 it('survive a cleanup that began before they arrived',async()=>{
  const other=(await upload(kind)).json().id;let id='';
  moment.listing=async()=>{id=(await upload(kind)).json().id;};
  expect((await remove(kind,other)).statusCode).toBe(200);
  expect(id).not.toBe('');await expectKept(kind,id);
 });
 it('leave nothing behind when their stay is deleted meanwhile',async()=>{
  moment.written=()=>removeStay('cabin');
  expect((await upload(kind)).json().code).toBe('STAY_NOT_FOUND');
  expect(stored(kind)).toEqual([]);expect(readdirSync(join(dataDir,'.receipt-work'))).toEqual([]);
 });
 it('are not taken for leftovers, which a deletion still removes',async()=>{
  const other=(await upload(kind)).json().id,leftover=randomUUID()+(kind==='photos'?'.jpg':'');
  writeFileSync(join(dataDir,kind,trip,leftover),'cut off by a crash');
  expect((await remove(kind,other)).statusCode).toBe(200);expect(stored(kind)).toEqual([]);
 });
});
it('a refused photo leaves the one being uploaded alone',async()=>{
 const full=store.getTrip(owner,trip);
 full.photos=Array.from({length:12},()=>({id:randomUUID(),stayId:'hut',authorId:owner.id,author:owner.name,at:new Date().toISOString()}));store.saveTrip(full);
 mkdirSync(join(dataDir,'photos',trip),{recursive:true});
 for(const {id} of full.photos)for(const name of [`${id}.jpg`,`${id}-thumb.jpg`])writeFileSync(join(dataDir,'photos',trip,name),'synthetic');
 let refused='';moment.written=async()=>{refused=(await upload('photos','hut')).json().code;};
 const answer=await upload('photos');
 expect(answer.statusCode).toBe(201);expect(refused).toBe('PHOTOS_LIMIT');
 await expectKept('photos',answer.json().id);expect(stored('photos')).toHaveLength(26);
});
it('sending a stored photo again keeps it, also when the sender may no longer write',async()=>{
 const uploadId=randomUUID(),again=()=>app.inject({method:'POST',url:`/api/v1/trips/${trip}/photos`,headers,payload:{stayId:'cabin',image,uploadId}});
 let inner=0;moment.written=async()=>{inner=(await again()).statusCode;};
 expect((await again()).statusCode).toBe(201);expect(inner).toBe(201);
 await expectKept('photos',uploadId);expect(store.getTrip(owner,trip).photos).toHaveLength(1);
 store.db.prepare("INSERT INTO memberships VALUES(?,'other@example.invalid','organizer')").run(trip);
 const second=randomUUID();moment.written=async()=>{store.db.prepare("UPDATE memberships SET role='viewer' WHERE email=?").run(owner.email);};
 expect((await app.inject({method:'POST',url:`/api/v1/trips/${trip}/photos`,headers,payload:{stayId:'cabin',image,uploadId:second}})).statusCode).toBe(403);
 expect(stored('photos')).toEqual([`${uploadId}-thumb.jpg`,`${uploadId}.jpg`]);
});
it('one document sent twice at once keeps the stored one whole',async()=>{
 const uploadId=randomUUID(),send=(text:string)=>app.inject({method:'POST',url:`/api/v1/trips/${trip}/files`,headers,payload:{stayId:'cabin',name:'a.txt',data:Buffer.from(text).toString('base64'),uploadId}});
 let inner=0;moment.written=async()=>{inner=(await send('stored first')).statusCode;};
 const answer=await send('arrives later');
 expect([inner,answer.statusCode,answer.json().id]).toEqual([201,201,uploadId]);
 await expectKept('files',uploadId);expect(store.getTrip(owner,trip).files).toHaveLength(1);
 expect((await app.inject({url:`/api/v1/trips/${trip}/files/${uploadId}`,headers})).body).toBe('stored first');
});
it.each(['files','photos'] as const)('the ID of a stored one in capitals is the same one (%s)',async kind=>{
 const uploadId=randomUUID(),send=(id:string,text:string)=>app.inject({method:'POST',url:`/api/v1/trips/${trip}/${kind}`,headers,payload:{stayId:'cabin',uploadId:id,...(kind==='files'?{name:'a.txt',data:Buffer.from(text).toString('base64')}:{image})}});
 expect((await send(uploadId,'stored first')).statusCode).toBe(201);const before=stored(kind);
 expect((await send(uploadId.toUpperCase(),'another')).json().id).toBe(uploadId);
 expect(stored(kind)).toEqual(before);await expectKept(kind,uploadId);
 if(kind==='files')expect((await app.inject({url:`/api/v1/trips/${trip}/files/${uploadId}`,headers})).body).toBe('stored first');
});
it.each(['files','photos'] as const)('one stored earlier with capitals in its ID is found again (%s)',async kind=>{
 const {id}=(await upload(kind)).json(),full=store.getTrip(owner,trip);full[kind]!.find(f=>f.id===id)!.id=id.toUpperCase();store.saveTrip(full);
 const again=await app.inject({method:'POST',url:`/api/v1/trips/${trip}/${kind}`,headers,payload:{stayId:'cabin',uploadId:id.toUpperCase(),...(kind==='files'?{name:'a.txt',data:Buffer.from('another').toString('base64')}:{image})}});
 expect(again.json().id).toBe(id.toUpperCase());expect(store.getTrip(owner,trip)[kind]).toHaveLength(1);
});
