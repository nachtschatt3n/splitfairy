import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,statSync,writeFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {z} from 'zod';

const schema=z.strictObject({
 snapshot:z.string().regex(/^[a-f0-9]{64}$/),
 decisions:z.array(z.strictObject({
  tripId:z.string(),email:z.string(),role:z.enum(['member','viewer']),
  decision:z.enum(['skip','keep','revoke']),organizerId:z.string(),
 })),
});

class ReviewError extends Error{}
function check(value:unknown,message:string):asserts value{
 if(!value)throw new ReviewError(message);
}

// SQLite backups need not be byte-identical to their source, especially in WAL mode.
// Compare all schema definitions and table contents in deterministic row order.
function fingerprint(db:DatabaseSync){
 const hash=createHash('sha256');
 const objects=db.prepare('SELECT type,name,sql FROM sqlite_schema ORDER BY type,name').all();
 hash.update(JSON.stringify(objects));
 for(const {type,name} of objects){
  if(type!=='table')continue;
  const table='"'+String(name).replaceAll('"','""')+'"';
  hash.update(JSON.stringify(name)+'\n');
  const query=db.prepare(`SELECT rowid AS _review_rowid,* FROM ${table} ORDER BY rowid`);
  query.setReadBigInts(true);
  for(const row of query.iterate()){
   hash.update(JSON.stringify(row,(_,v)=>typeof v==='bigint'?{integer:String(v)}:v)+'\n');
  }
 }
 return hash.digest('hex');
}

function verifyCheckpoint(source:string,path:string,sha:string,snapshot:string){
 const src=statSync(source),file=statSync(path);
 check(file.isFile()&&(src.dev!==file.dev||src.ino!==file.ino),'Use a separate checkpoint');
 for(const suffix of ['-wal','-journal']){
  check(!existsSync(path+suffix)||!statSync(path+suffix).size,'Use a standalone checkpoint');
 }
 check(createHash('sha256').update(readFileSync(path)).digest('hex')===sha,'Checkpoint digest mismatch');
 const copy=new DatabaseSync(path,{readOnly:true});
 try{
  check(copy.prepare('PRAGMA integrity_check').get()?.integrity_check==='ok','Checkpoint failed integrity check');
  check(fingerprint(copy)===snapshot,'Checkpoint differs from the current database');
 }finally{copy.close();}
}

function main(){
 const {values:args}=parseArgs({options:{
  db:{type:'string'},inventory:{type:'string'},review:{type:'string'},apply:{type:'boolean'},
  checkpoint:{type:'string'},'verified-sha256':{type:'string'},
 }});
 const {db:path,inventory,review,apply,checkpoint,'verified-sha256':sha}=args;
 check(path&&statSync(path).isFile(),'Provide --db with an existing SQLite file');
 check(!(inventory&&review),'Choose either --inventory or --review');
 if(apply)check(review&&checkpoint&&sha,'Apply requires --review, --checkpoint and --verified-sha256');
 const db=new DatabaseSync(path,{readOnly:!apply});
 try{
  // Revoking a membership deletes that person's bank links; see apps/server/src/store.ts.
  if(apply)db.exec('PRAGMA secure_delete=ON');
  db.exec(apply?'BEGIN IMMEDIATE':'BEGIN');
  const audit=!!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='access_audit'").get();
  check(!apply||audit,'Upgrade the schema before applying decisions');
  const known=audit?`(SELECT a.action FROM access_audit a WHERE a.trip_id=m.trip_id
    AND a.email=m.email AND a.action IN ('accept','reconfirm','migrate','revoke') ORDER BY a.rowid DESC LIMIT 1)`:'NULL';
  const rows=db.prepare(`SELECT trip_id tripId,email,role,${known} origin
   FROM memberships m ORDER BY trip_id,email`).all();
  const candidates=rows.filter(r=>r.role!=='organizer'&&(!r.origin||r.origin==='revoke'));
  const organizers=rows.filter(r=>r.role==='organizer').length;
  const migrated=rows.filter(r=>r.role!=='organizer'&&r.origin==='migrate').length;
  const counts={organizers,explicit:rows.length-organizers-candidates.length-migrated,migrated,legacy:candidates.length};
  if(!inventory&&!review){console.log(JSON.stringify(counts));return;}

  const snapshot=fingerprint(db);
  if(inventory){
   const decisions=candidates.map(({tripId,email,role})=>({tripId,email,role,decision:'skip',organizerId:''}));
   writeFileSync(inventory,JSON.stringify(schema.parse({snapshot,decisions}),null,2),{flag:'wx',mode:0o600});
   console.log(JSON.stringify(counts));return;
  }
  const plan=schema.parse(JSON.parse(readFileSync(review!,'utf8')));
  check(snapshot===plan.snapshot,'Stale inventory. Start a fresh review');
  check(plan.decisions.length===candidates.length,'Keep every inventory row in the review');
  const organizer=db.prepare(`SELECT 1 FROM memberships m JOIN users u ON u.email=m.email
   JOIN trips t ON t.id=m.trip_id WHERE u.id=? AND m.trip_id=? AND m.role='organizer'`);
  const actions={keep:0,revoke:0,skip:0};
  for(const [i,d] of plan.decisions.entries()){
   const r=candidates[i];
   check(d.tripId===r.tripId&&d.email===r.email&&d.role===r.role,'Inventory rows changed or reordered');
   if(d.decision!=='skip')check(d.organizerId&&organizer.get(d.organizerId,d.tripId),'Missing current trip organizer');
   actions[d.decision]++;
  }
  if(apply){
   verifyCheckpoint(path,checkpoint!,sha!,snapshot);
   const revoke=db.prepare("DELETE FROM memberships WHERE trip_id=? AND email=? AND role=? AND role<>'organizer'");
   const record=db.prepare('INSERT INTO access_audit(trip_id,actor_id,email,action,role,at) VALUES(?,?,?,?,?,?)');
   for(const d of plan.decisions){
    if(d.decision==='skip')continue;
    if(d.decision==='revoke')check(revoke.run(d.tripId,d.email,d.role).changes===1,'Revocation failed');
    record.run(d.tripId,d.organizerId,d.email,d.decision==='keep'?'reconfirm':'revoke',d.role,Date.now());
   }
   db.exec('COMMIT');
  }
  console.log(JSON.stringify({...counts,...actions,applied:!!apply}));
 }finally{
  if(db.isTransaction)db.exec('ROLLBACK');
  db.close();
 }
}

try{main();}catch(error){
 console.error(error instanceof ReviewError?error.message:'Review failed. Check arguments, private files and database schema.');
 process.exitCode=1;
}
