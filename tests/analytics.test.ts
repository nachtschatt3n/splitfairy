import {createHash,randomUUID} from 'node:crypto';
import {mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import sharp from 'sharp';
import {createApp} from '../apps/server/src/app.js';
import {Store} from '../apps/server/src/store.js';
import {pruneUsage,usageTotals} from '../apps/server/src/usage.js';
import {createBackup} from '../scripts/backup.js';
import {restoreBackup} from '../scripts/restore.js';
import {ensureFlock,missing} from './support/tools.js';

// The backup/restore round-trip below spawns `flock`, which Homebrew keeps keg-only.
// See tests/support/tools.ts.
const noFlock=missing(ensureFlock(),'flock (util-linux)');

const admin={id:'owner',admin:true,name:'Owner',email:'owner@example.invalid'};
const member={id:'member',admin:false,name:'Guest',email:'guest@example.invalid'};
const url='/api/v1/admin/usage',cookie='splitfairy_session=owner';
let store:Store,app:Awaited<ReturnType<typeof createApp>>,dataDir:string;
beforeEach(async()=>{
 dataDir=mkdtempSync(join(tmpdir(),'sf-usage-'));
 store=new Store(new DatabaseSync(':memory:'));
 for(const user of [admin,member]){
  store.addUser(user);
  store.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update(user.id).digest('hex'),user.id,Date.now()+60_000);
 }
 app=await createApp({store,dataDir,adminEmail:admin.email,secret:'synthetic test configuration for analytics',startWorker:false,sendMail:async()=>{}});
});
afterEach(async()=>{
 vi.restoreAllMocks();await app.close();store.db.close();rmSync(dataDir,{recursive:true});
});
const read=()=>app.inject({method:'GET',url,headers:{cookie}});
const trip=()=>store.createTrip(admin,'Private trip','2026-10-01','2026-10-03').id;

it('requires a current admin session and never caches the report',async()=>{
 const token=store.createAccessToken(admin,'test').token;
 for(const [headers,status] of [
  [{},401],[{cookie:'splitfairy_session=member'},403],[{authorization:'Bearer '+token},401],
  [{cookie,'x-splitfairy-account':member.id},401],[{cookie},200],
 ] as const){
  const res=await app.inject({method:'GET',url,headers});
  expect(res.statusCode).toBe(status);
  expect(res.headers['cache-control']).toBe('no-store');
 }
});

it('counts successful actions once and exposes only installation totals',async()=>{
 const id=trip();
 expect(()=>store.createTrip(member,'Denied','2026-10-01','2026-10-03')).toThrow();
 store.respondToInvite(member,store.addMember(admin,id,member.email,'member'),'decline');
 const invite=store.addMember(admin,id,member.email,'member');
 store.respondToInvite(member,invite,'accept');
 expect(()=>store.respondToInvite(member,invite,'accept')).toThrow();

 store.mutate(admin,id,{entity:'family',action:'save',mutationId:'f',expectedVersion:0,value:{id:'f1',name:'A',version:0}});
 store.mutate(admin,id,{entity:'person',action:'save',mutationId:'p',expectedVersion:0,value:{id:'p1',name:'Ann',familyId:'f1',weight:1,version:0}});
 const value={id:'x1',title:'Private',date:'2026-10-01',category:'food',total:100,payers:[{familyId:'f1',amount:100}],
  lines:[{id:'l1',label:'Eggs',amount:100,splits:[{amount:100,eventId:null,weights:[{id:'p1',weight:1}],fixed:[]}]}],notes:'',receiptIds:[],status:'posted',version:0};
 const save={entity:'expense',action:'save',mutationId:'e',expectedVersion:0,value} as const;
 store.mutate(admin,id,save);
 store.mutate(admin,id,save);
 store.mutate(admin,id,{...save,expectedVersion:1,mutationId:'edit',value:{...value,title:'Edited'}});
 const image=(await sharp({create:{width:300,height:400,channels:3,background:'#fff'}}).jpeg().toBuffer()).toString('base64');
 const payload={image,more:[image],uploadId:randomUUID()};
 for(const status of [201,200]){
  const res=await app.inject({method:'POST',url:'/api/v1/trips/'+id+'/receipts',headers:{cookie},payload});
  expect(res.statusCode).toBe(status);
 }
 const totals={trips:1,invitations:1,expenses:1,receipts:1};
 expect((await read()).json()).toEqual(totals);
 expect(store.db.prepare('SELECT * FROM daily_usage').all()).toEqual([{day:expect.any(Number),...totals}]);
});

it('retains the current UTC day and the preceding 29, without modifying usage during a read',async()=>{
 const today=Date.now(),day=86_400_000;
 const clock=vi.spyOn(Date,'now');
 for(let i=30;i>=0;i--){clock.mockReturnValue(today-i*day);trip();}
 expect((store.db.prepare('SELECT COUNT(*) n FROM daily_usage').get())?.n).toBe(30);
 expect((await read()).json().trips).toBe(30);
 clock.mockReturnValue(today+30*day);
 store.db.exec('UPDATE sessions SET expires=expires+2592000000');
 store.db.exec('PRAGMA query_only=ON');
 expect((await read()).json()).toEqual({trips:0,invitations:0,expenses:0,receipts:0});
 store.db.exec('PRAGMA query_only=OFF');
 expect(store.db.prepare('SELECT COUNT(*) n FROM daily_usage').get()?.n).toBe(30);
 pruneUsage(store.db);
 expect(store.db.prepare('SELECT * FROM daily_usage').all()).toEqual([]);
});

it('keeps core writes working when a usage counter fails',()=>{
 store.db.exec("CREATE TRIGGER broken BEFORE INSERT ON daily_usage BEGIN SELECT RAISE(ABORT,'failure'); END");
 expect(store.getTrip(admin,trip()).name).toBe('Private trip');
});

it.skipIf(noFlock)('upgrades a database without usage history and restores counters independently of the ledger',async()=>{
 const source=join(dataDir,'source'),restored=join(dataDir,'restored');
 mkdirSync(source);
 const db=new DatabaseSync(join(source,'splitfairy.sqlite'));
 let id:string;
 try{
  const previous=new Store(db);
  previous.addUser(admin);
  id=previous.createTrip(admin,'Existing','2026-03-01','2026-03-07').id;
  db.exec('DROP TABLE daily_usage');
  const current=new Store(db);
  expect(usageTotals(db)?.trips).toBe(0);
  current.createTrip(admin,'New','2026-03-02','2026-03-04');
  const backup=await createBackup(source,join(dataDir,'backups'));
  await restoreBackup(backup,restored,source);
 }finally{db.close();}
 const copy=new DatabaseSync(join(restored,'splitfairy.sqlite'));
 try{
  const recovered=new Store(copy);
  expect(usageTotals(copy)?.trips).toBe(1);
  expect(recovered.getTrip(admin,id).name).toBe('Existing');
  expect(recovered.listTrips(admin)).toHaveLength(2);
 }finally{copy.close();}
});
