import {it,expect} from 'vitest';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {Store} from '../apps/server/src/store.js';
import {createApp} from '../apps/server/src/app.js';

it('operator code lets an invited address sign in without email, and refuses strangers',{timeout:25_000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'sf-code-'));
 try{
  const env={DATA_DIR:dir,AUTH_SECRET:'s'.repeat(40),ADMIN_EMAIL:'Admin@Example.com'};
  const run=(email:string)=>spawnSync(process.execPath,['--import','tsx','scripts/signin-code.ts',email],{env,encoding:'utf8',timeout:10_000});
  const issued=run('admin@example.com');
  expect(issued.status).toBe(0);
  const code=issued.stdout.match(/\b\d{6}\b/)![0];
  const refused=run('stranger@example.com');
  expect(refused.status).toBe(1);
  expect(refused.stderr).toContain('neither the admin nor invited');
  const db=new DatabaseSync(join(dir,'splitfairy.sqlite'));
  try{
   const store=new Store(db);
   const app=await createApp({store,adminEmail:env.ADMIN_EMAIL,secret:env.AUTH_SECRET,sendMail:async()=>{},dataDir:dir,startWorker:false});
   try{
    const res=await app.inject({method:'POST',url:'/api/v1/auth/verify',payload:{email:'admin@example.com',code,name:'Mathias'}});
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({email:'admin@example.com',admin:true});
   }finally{await app.close();}
  }finally{db.close();}
 }finally{rmSync(dir,{recursive:true,force:true});}
});
