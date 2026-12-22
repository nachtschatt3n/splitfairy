import {afterEach,beforeEach,expect,it} from 'vitest';
import {DatabaseSync,backup} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {Store} from '../apps/server/src/store.js';
import {createBackup,databaseName} from '../scripts/backup.js';
import {ensureFlock,missing} from './support/tools.js';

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
 expect(JSON.parse(result.stdout)).toEqual({organizers:1,explicit:1,migrated:0,legacy:1});
 store.db.exec('DROP TABLE access_audit');
 expect(JSON.parse(run().stdout)).toEqual({organizers:1,explicit:0,migrated:0,legacy:2});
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
it('leaves nothing of a revoked member’s bank links in the file',async()=>{
 const reference='CARD-777000111';
 store.db.prepare('INSERT INTO wise_links VALUES(?,?,?,?,?,?,?,?)').run('link',tripId,legacy,'dinner',reference,'2026-10-01',-100,'EUR');
 rmSync(copy);await backup(store.db,copy);sha=digest(copy);
 const holds=()=>{store.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');return readFileSync(db).includes(reference);};
 expect(holds()).toBe(true);
 prepare();
 const result=apply();
 expect(result.status,result.stderr).toBe(0);
 expect(store.db.prepare('SELECT * FROM wise_links').all()).toEqual([]);
 expect(holds()).toBe(false);
});
it.skipIf(missing(ensureFlock(),'flock (util-linux)'))('accepts a scheduled backup as the checkpoint, also when rows were deleted before',async()=>{
 // The comparison includes row IDs, which a plain VACUUM would renumber.
 store.removeMember(owner,tripId,guest.email);
 store.db.exec("DELETE FROM access_audit WHERE rowid=(SELECT min(rowid) FROM access_audit WHERE action='accept')");
 const data=join(dir,'data');mkdirSync(data);await backup(store.db,join(data,databaseName));
 copy=join(await createBackup(data,join(dir,'backups')),databaseName);sha=digest(copy);
 prepare();
 const result=apply();
 expect(result.status,result.stderr).toBe(0);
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
 expect(JSON.parse(run().stdout)).toEqual({organizers:1,explicit:0,migrated:0,legacy:2});
});

it('automatically carries over only the existing per-trip grants once on upgrade',()=>{
 const friend={...guest,id:'friend',email:'friend@example.invalid'};
 store.addUser(friend);
 const friends=store.createTrip(owner,'Friends','2026-10-01','2026-10-02').id;
 const shared=store.createTrip(owner,'Shared','2026-10-01','2026-10-02').id;
 const dbh=store.db;
 // Reproduce the old membership and invitation tables without any new access metadata.
 dbh.exec('DROP TABLE access_audit; DROP TABLE trip_invitations; DROP TABLE settings; DELETE FROM memberships');
 const add=dbh.prepare('INSERT INTO memberships VALUES(?,?,?)');
 for(const id of [tripId,friends,shared])add.run(id,owner.email,'organizer');
 add.run(tripId,guest.email,'member');
 add.run(friends,friend.email,'member');
 add.run(shared,friend.email,'viewer');
 dbh.prepare('INSERT INTO invites VALUES(?,?,?)').run(tripId,friend.email,'organizer');
 dbh.prepare('UPDATE trips SET data=json_set(data,\'$.people\',json(?)) WHERE id=?')
  .run(JSON.stringify([{id:'contact',name:'Contact only',email:guest.email,weight:1}]),friends);
 const grants=()=>dbh.prepare('SELECT * FROM memberships ORDER BY trip_id,email').all();
 const before=grants();
 expect(JSON.parse(run().stdout)).toMatchObject({legacy:3});
 const upgraded=new Store(dbh);
 expect(grants()).toEqual(before);
 expect(upgraded.listTrips(guest).map(t=>t.id)).toEqual([tripId]);
 expect(upgraded.listTrips(friend).map(t=>t.id).sort()).toEqual([friends,shared].sort());
 expect(upgraded.role(friend,shared)).toBe('viewer');
 expect(()=>upgraded.getTrip(guest,friends)).toThrow('Access denied');
 expect(()=>upgraded.getTrip(friend,tripId)).toThrow('Access denied');
 expect(upgraded.invitations(friend)).toEqual([]);
 expect(JSON.parse(run().stdout)).toEqual({organizers:3,explicit:0,migrated:3,legacy:0});
 const events=()=>dbh.prepare("SELECT trip_id,email,role FROM access_audit WHERE action='migrate' ORDER BY trip_id,email").all();
 expect(events()).toEqual(before);
 new Store(dbh);
 expect(events()).toEqual(before);
 upgraded.removeMember(owner,friends,friend.email);
 const restarted=new Store(dbh);
 expect(restarted.hasMembership(friend.email,friends)).toBe(false);
 expect(JSON.parse(run().stdout)).toMatchObject({legacy:0,migrated:2});
 const id=restarted.addMember(owner,friends,friend.email,'viewer');
 expect(restarted.hasMembership(friend.email,friends)).toBe(false);
 restarted.respondToInvite(friend,id,'accept');
 expect(JSON.parse(run().stdout)).toEqual({organizers:3,explicit:1,migrated:2,legacy:0});
});

it('rolls back a failed carryover and preserves accepted and revoked provenance when retrying',()=>{
 const dbh=store.db;
 dbh.exec("DELETE FROM settings; CREATE TRIGGER reject_auto BEFORE INSERT ON access_audit WHEN NEW.action='migrate' AND NEW.role='member' BEGIN SELECT RAISE(ABORT,'interrupted'); END");
 expect(()=>new Store(dbh)).toThrow('interrupted');
 expect(dbh.prepare("SELECT * FROM access_audit WHERE action='migrate'").all()).toEqual([]);
 dbh.exec('DROP TRIGGER reject_auto');
 new Store(dbh);
 expect(JSON.parse(run().stdout)).toEqual({organizers:1,explicit:1,migrated:1,legacy:0});
 store.removeMember(owner,tripId,guest.email);
 dbh.prepare('INSERT INTO memberships VALUES(?,?,?)').run(tripId,guest.email,'member');
 dbh.exec('DELETE FROM settings');
 new Store(dbh);
 expect(JSON.parse(run().stdout)).toEqual({organizers:1,explicit:0,migrated:1,legacy:1});
});
