import {test,expect} from '@playwright/test';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {withAdminLock,iso} from './helpers.js';

test('admin code lock serializes workers and survives an interrupted owner',async({},info)=>{
 const path=info.outputPath('admin.sqlite');
 const script=`import {withLock} from '${pathToFileURL(resolve('tests/e2e/admin-lock.ts')).href}';
 await withLock(process.argv[1],async()=>{process.send('locked');await new Promise(resolve=>process.once('disconnect',resolve));});`;
 const owner=spawn(process.execPath,['--input-type=module','-e',script,path],{stdio:['ignore','ignore','inherit','ipc']});
 try{
  const result=await Promise.race([once(owner,'message'),once(owner,'exit')]);
  expect(result[0]).toBe('locked');
  await expect(withAdminLock(async()=>{},path,50)).rejects.toThrow(/locked/);
  const exited=once(owner,'exit');owner.kill('SIGKILL');await exited;
  await expect(withAdminLock(async()=>true,path,500)).resolves.toBe(true);
 }finally{if(!owner.killed)owner.kill();}
});

test('Berlin calendar arithmetic survives DST and differs from US and UTC dates',()=>{
 expect(iso(1,'Europe/Berlin',Date.parse('2026-03-28T22:30Z'))).toBe('2026-03-29');
 expect(iso(1,'Europe/Berlin',Date.parse('2026-10-24T22:30Z'))).toBe('2026-10-26');
 const at=Date.parse('2026-06-30T22:30Z');
 expect(iso(0,'UTC',at)).toBe('2026-06-30');
 expect(iso(0,'Europe/Berlin',at)).toBe('2026-07-01');
 expect(iso(0,'America/Los_Angeles',at)).toBe('2026-06-30');
});
