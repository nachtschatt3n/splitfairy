import {afterEach,beforeEach,expect,it} from 'vitest';
import {DatabaseSync,backup} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {Store} from '../apps/server/src/store.js';

let dir:string,db:string,copy:string,plan:string,sha:string,store:Store,tripId:string;
const owner={id:'owner',email:'owner@example.invalid',admin:true,name:'Owner'};
const guest={id:'guest',email:'active@example.invalid',admin:false,name:'Guest'};
const legacy='legacy@example.invalid';
const run=(...args:string[])=>spawnSync(process.execPath,['scripts/review-memberships.ts','--db',db,...args],{encoding:'utf8'});
const apply=()=>run('--review',plan,'--apply','--checkpoint',copy,'--verified-sha256',sha);
const digest=(path:string)=>createHash('sha256').update(readFileSync(path)).digest('hex');
function prepare(){
 const result=run('--inventory',plan);
 expect(result.status,result.stderr).toBe(0);
 const review=JSON.parse(readFileSync(plan,'utf8'));
 expect(review.decisions).toEqual([{tripId,email:legacy,role:'member',decision:'skip',organizerId:''}]);
 review.decisions[0].organizerId=owner.id;
 review.decisions[0].decision='revoke';
 writeFileSync(plan,JSON.stringify(review));
 return review;
}

beforeEach(async()=>{
 dir=mkdtempSync(join(tmpdir(),'splitfairy-review-'));
 db=join(dir,'source.sqlite');copy=join(dir,'checkpoint.sqlite');plan=join(dir,'review.json');
 store=new Store(new DatabaseSync(db));
 store.addUser(owner);store.addUser(guest);
 tripId=store.createTrip(owner,'Private trip','2026-10-01','2026-10-02').id;
 store.respondToInvite(guest,store.addMember(owner,tripId,guest.email,'member'),'accept');
 store.addMember(owner,tripId,'pending@example.invalid','viewer');
 store.db.prepare('INSERT INTO memberships VALUES(?,?,?)').run(tripId,legacy,'member');
 await backup(store.db,copy);sha=digest(copy);
});
afterEach(()=>{store.db.close();rmSync(dir,{recursive:true});});

it('defaults to counts only, including before the audit table exists',()=>{
 const result=run();
 expect(result.status,result.stderr).toBe(0);
 expect(JSON.parse(result.stdout)).toEqual({organizers:1,explicit:1,legacy:1});
 store.db.exec('DROP TABLE access_audit');
 expect(JSON.parse(run().stdout)).toEqual({organizers:1,explicit:0,legacy:2});
 expect(store.db.prepare("SELECT name FROM sqlite_schema WHERE name='access_audit'").get()).toBeUndefined();
});
it('previews privately and revokes only reviewed legacy access once',()=>{
 prepare();
 expect(statSync(plan).mode&0o777).toBe(0o600);
 expect(run('--inventory',plan).status).toBe(1);
 const dry=run('--review',plan);
 expect(dry.status,dry.stderr).toBe(0);
 expect(dry.stdout).not.toContain('example.invalid');
 expect(store.hasMembership(legacy,tripId)).toBe(true);
 const result=apply();
 expect(result.status,result.stderr).toBe(0);
 expect(store.hasMembership(legacy,tripId)).toBe(false);
 expect(store.role(owner,tripId)).toBe('organizer');
 expect(store.role(guest,tripId)).toBe('member');
 expect(store.members(owner,tripId)).toContainEqual({email:'pending@example.invalid',role:'viewer',joined:false});
 expect(digest(copy)).toBe(sha);
 expect(apply().status).toBe(1);
});
it('records reconfirmation and excludes reconfirmed grants on subsequent runs',()=>{
 const review=prepare();
 review.decisions[0].decision='keep';
 writeFileSync(plan,JSON.stringify(review));
 expect(apply().status).toBe(0);
 expect(store.hasMembership(legacy,tripId)).toBe(true);
 expect(JSON.parse(run().stdout)).toMatchObject({legacy:0});
});
it('rejects unauthorized decisions, protected rows and incomplete or stale checkpoints',()=>{
 const review=prepare();
 expect(run('--apply','--review',plan).status).toBe(1);
 const correct=sha;sha='0'.repeat(64);expect(apply().status).toBe(1);sha=correct;
 const original=review.decisions[0];
 for(const patch of [{organizerId:guest.id},{email:guest.email},{email:owner.email},{decision:'delete'}]){
  writeFileSync(plan,JSON.stringify({...review,decisions:[{...original,...patch}]}));
  expect(apply().status).toBe(1);
 }
 writeFileSync(plan,JSON.stringify(review));
 store.renameUser(guest.id,'Changed');
 expect(apply().status).toBe(1);
 expect(store.hasMembership(legacy,tripId)).toBe(true);
});
it('rejects a matching digest of a different database and rolls back a failed audit',()=>{
 store.renameUser(guest.id,'New name');
 prepare();
 expect(apply().stderr).toContain('Checkpoint differs');
 store.db.exec("CREATE TRIGGER reject_audit BEFORE INSERT ON access_audit BEGIN SELECT RAISE(ABORT,'test'); END");
 store.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
 const current=join(dir,'updated.sqlite');
 writeFileSync(current,readFileSync(db));
 copy=current;sha=digest(copy);plan=join(dir,'updated.json');
 prepare();
 expect(apply().stderr).toContain('Review failed');
 expect(store.hasMembership(legacy,tripId)).toBe(true);
});
it('a revoked acceptance cannot confirm a recreated legacy grant',()=>{
 store.removeMember(owner,tripId,guest.email);
 store.db.prepare('INSERT INTO memberships VALUES(?,?,?)').run(tripId,guest.email,'member');
 expect(JSON.parse(run().stdout)).toEqual({organizers:1,explicit:0,legacy:2});
});
