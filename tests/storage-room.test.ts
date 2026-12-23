import {mkdirSync,statSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import sharp from 'sharp';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import {storageRoom} from '../apps/server/src/storage.js';
import {cookie,dataDir,oneTrip,owner,shown,start,store,trip,type App} from './support/one-trip.js';

oneTrip();
describe('uploads on a full disk',()=>{
 const png=async()=>(await sharp({create:{width:100,height:100,channels:3,background:'#fff'}}).png().toBuffer()).toString('base64');
 const send=async(app:App,kind:string)=>app.inject({method:'POST',url:`/api/v1/trips/${trip}/${kind}`,headers:{cookie:cookie(owner)},payload:kind==='files'?{stayId:'s',name:'a.txt',data:Buffer.from('text').toString('base64')}:kind==='photos'?{stayId:'s',image:await png()}:{image:await png()}});
 const MB=1_000_000;
 beforeEach(()=>{const t=store.getTrip(owner,trip);t.stays=[{id:'s',version:1,name:'S',from:'2026-03-01',to:'2026-03-02'} as any];store.saveTrip(t);
  mkdirSync(join(dataDir,'files',trip),{recursive:true});writeFileSync(join(dataDir,'files',trip,'large'),Buffer.alloc(30*MB));});
 it.each(['files','photos','receipts'])('refuses %s while less than one more backup and a reserve fits, and takes them again after',async kind=>{
  let free=229*MB;const app=await start({freeSpace:async()=>free});
  const refused=await send(app,kind);
  expect(refused.statusCode).toBe(507);expect(refused.json().code).toBe('STORAGE_FULL');
  expect(shown(507,refused.json())).toEqual(['The server is running out of space and cannot take photos, receipts or documents. Tell whoever runs it.','Auf dem Server wird der Speicherplatz knapp. Er nimmt gerade keine Fotos, Belege oder Dokumente an. Sag der Person Bescheid, die ihn betreibt.']);
  // Everything else goes on.
  expect((await app.inject({method:'POST',url:`/api/v1/trips/${trip}/commands`,headers:{cookie:cookie(owner)},payload:{mutationId:'m',entity:'family',action:'save',expectedVersion:0,value:{id:'f',version:0,name:'F'}}})).statusCode).toBe(200);
  free=231*MB;expect((await send(app,kind)).statusCode).toBe(201);
 });
 it('does not count a backup that is being written against the next one',async()=>{
  const app=await start({freeSpace:async()=>215*MB});expect((await send(app,'files')).statusCode).toBe(507);
  const stage=join(dataDir,'backups','.incomplete-splitfairy-5f1c1f65-0d0b-4a53-8a55-6f1f1f1f1f1f','files');mkdirSync(stage,{recursive:true});writeFileSync(join(stage,'large'),Buffer.alloc(20*MB));
  expect((await send(app,'files')).statusCode).toBe(201);
 });
 it('never refuses because of an old measurement, and counts what was uploaded since',async()=>{
  const room=storageRoom(dataDir,join(dataDir,'backups'),async()=>240*MB),large=join(dataDir,'files',trip,'large');
  expect(await room(3*MB)).toBe(true);expect(await room(3*MB)).toBe(true);
  // Both are stored now: 36 MB.
  writeFileSync(large,Buffer.alloc(36*MB));expect(await room(3*MB)).toBe(false);
  writeFileSync(large,Buffer.alloc(33*MB));expect(await room(3*MB)).toBe(true);
 });
 it('needs no room for a backup that goes to another volume',async()=>{
  // A file system of its own on Linux and macOS.
  const elsewhere='/dev';expect(statSync(elsewhere).dev).not.toBe(statSync(dataDir).dev);
  const room=(free:number,backups:string)=>storageRoom(dataDir,backups,async()=>free*MB)(MB);
  expect(await room(202,elsewhere)).toBe(true);expect(await room(202,dataDir)).toBe(false);expect(await room(200,elsewhere)).toBe(false);
 });
 it('tells the operator, and measures the real disk by default',async()=>{
  const app=await start({freeSpace:async()=>0}),errors=vi.spyOn(app.log,'error').mockImplementation(()=>{});
  await send(app,'files');expect(errors).toHaveBeenCalledWith({event:'storage_low'},'upload refused: too little free space');
  expect((await send(await start(),'files')).statusCode).toBe(201);
 });
});
