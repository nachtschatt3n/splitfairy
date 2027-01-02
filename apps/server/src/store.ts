import {recordUsage} from './usage.js';
import {z} from 'zod';
import {DatabaseSync} from 'node:sqlite';
import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {allocateExpense} from '../../../packages/domain/src/accounting.js';
import {enteredAs,withEntered} from '../../../packages/domain/src/spread.js';
import {STATISTICS_LIMITS,type AppWindow,type StatisticKind} from '../../../packages/domain/src/monitoring.js';
import {answered,rememberBoth,similar} from '../../../packages/domain/src/duplicates.js';
import {photoOf,removePhotos} from '../../../packages/domain/src/trip-picture.js';
import {settleStatus} from '../../../packages/domain/src/settle-status.js';
import {localDay} from './day.js';
import {CodedError,type ErrorCode} from '../../../packages/domain/src/errors.js';
import {isLanguage,type Language} from '../../../packages/domain/src/language.js';
import {sameExpenseSplit,sameExpenseEntry,entryOf,isExtra,receiptReading,tripRate,ROLES,CURRENCIES,rate as rateSchema,NORMAL_SPLITS,normalSplit,MAX_EXPENSE_RECEIPTS,type Role,type Invitation,type Currency,TRIP_THEMES,commandSchema,eventSchema,gearSchema,legSchema,staySchema,transportSchema,paymentSchema,expenseSchema,familySchema,personSchema,shoppingSchema,type Command,type Payment,type Expense,type Photo,type Receipt,type StayFile,type Trip,type User} from '../../../packages/domain/src/model.js';

export class ConflictError<C extends ErrorCode=ErrorCode> extends CodedError<C>{statusCode=409;}
export class AccessError extends CodedError<'ACCESS_DENIED'>{statusCode=403;constructor(){super('ACCESS_DENIED');}}
export class InputError<C extends ErrorCode=ErrorCode> extends CodedError<C>{statusCode=400;}
export class LimitError<C extends ErrorCode=ErrorCode> extends CodedError<C>{statusCode=429;}
export type {Role};
function readTrip(data:string):Trip{
 const trip:Trip=JSON.parse(data);
 trip.currency??='EUR';
 if(!CURRENCIES.includes(trip.currency))throw new InputError('TRIP_CURRENCY_UNSUPPORTED');
 return trip;
}
function checkDates(start:string,end:string){
 if(!z.iso.date().safeParse(start).success||!z.iso.date().safeParse(end).success||end<start)throw new InputError('TRIP_DATES_INVALID');
 if(Date.parse(end)-Date.parse(start)>365*86400_000)throw new InputError('TRIP_TOO_LONG');
}
export function adminChanges(db:DatabaseSync,email:string){
 const target=z.email().parse(email.trim().toLowerCase());
 return db.prepare('SELECT id,email,email=? AS promote FROM users WHERE admin<>(email=?)').all(target,target) as {id:string;email:string;promote:number}[];
}
/** The most bytes a stored trip may grow to, without its activity log, which has a length limit of its own. Real trips take
 *  tens of kilobytes; the largest expense the app can make takes 18 MB. */
export const TRIP_LIMIT=24_000_000;
/** Kept free beyond the limit, so that an expense can still be voided in a full trip. */
const VOID_RESERVE=1_000_000;
const bulk=(trip:Trip,data:string)=>Buffer.byteLength(data)-Buffer.byteLength(JSON.stringify(trip.activity));
export const PHOTOS_PER_STAY=12;
/** The families a signed-in user belongs to on a trip (through a person with their email). */
export const familiesOf=(trip:Trip,email:string)=>new Set(trip.people.filter(p=>p.email&&p.email.toLowerCase()===email.toLowerCase()).map(p=>p.familyId));
/** What a user may see of a trip: other families' private packing items are left out. */
export function visibleTrip(trip:Trip,user:User):Trip{
 if(!(trip.gear??[]).some(g=>g.visibility==='family'))return trip;
 const mine=familiesOf(trip,user.email);
 return {...trip,gear:(trip.gear??[]).filter(g=>g.visibility!=='family'||(g.familyId&&mine.has(g.familyId)))};
}
/** Invitation emails in 24 hours: from one person, from one person to one address for one trip and for all trips, and to
 *  one address from everybody. A group of 15 relatives can be invited and reminded several times, and a partner to many
 *  trips. The last limit is higher than the one before it, so that one person alone cannot use up what others may send
 *  to an address.
 *  An attempt counts even if the mail server refuses the email, so that nobody can try addresses without end. */
const INVITE_LIMITS={attempt:300,sender:100,trip:5,pair:15,recipient:20};
const inviteKeys=(sender:string,tripId:string,email:string)=>[['sender',sender],['trip',`${sender} ${tripId} ${email}`],['pair',`${sender} ${email}`],['recipient',email]] as const;
export const MAX_ACCESS_TOKENS=20;
export const FILES_PER_STAY=10;
const tokenHash=(token:string)=>createHash('sha256').update(token).digest('hex');
export const freshTrip=(id:string,name:string,start:string,end:string):Trip=>({id,name,start,end,version:0,archived:false,families:[],people:[],events:[],shopping:[],gear:[],transport:[],stays:[],legs:[],expenses:[],payments:[],receipts:[],activity:[]});

type TripListener=(tripId:string)=>void;
export class Store{
 /** Open apps listen here (server-sent events) to refresh as soon as anyone changes their trip. */
 private listeners=new Set<TripListener>();
 onTripChange(listener:TripListener){this.listeners.add(listener);return()=>{this.listeners.delete(listener);};}
 // After the current transaction has committed.
 /** For writes outside `mutate` (receipt uploads and the receipt reader). */
 notifyChange(tripId:string){this.changed(tripId);}
 private changed(tripId:string){setImmediate(()=>{for(const l of this.listeners)try{l(tripId);}catch{/* a closed stream */}});}
 constructor(public db:DatabaseSync){
  // secure_delete: keeps most of a removed bank link out of the file's free space. Backups leave all free space out (scripts/backup.ts).
  db.exec(`PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; PRAGMA journal_mode=WAL;
  CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,admin INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS user_language(user_id TEXT PRIMARY KEY,language TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS admin_audit(user_id TEXT NOT NULL,admin INTEGER NOT NULL,at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS receipt_sources(trip_id TEXT NOT NULL,source_id TEXT NOT NULL,target_id TEXT NOT NULL,first_page INTEGER NOT NULL,source TEXT NOT NULL,pending INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(trip_id,source_id));
  CREATE TABLE IF NOT EXISTS trips(id TEXT PRIMARY KEY,data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS memberships(trip_id TEXT NOT NULL,email TEXT NOT NULL,role TEXT NOT NULL,PRIMARY KEY(trip_id,email));
  CREATE TABLE IF NOT EXISTS invites(trip_id TEXT NOT NULL,email TEXT NOT NULL,role TEXT NOT NULL,PRIMARY KEY(trip_id,email));
  CREATE TABLE IF NOT EXISTS trip_invitations(id TEXT PRIMARY KEY,trip_id TEXT NOT NULL,email TEXT NOT NULL,role TEXT NOT NULL,expires INTEGER NOT NULL,UNIQUE(trip_id,email));
  CREATE INDEX IF NOT EXISTS invitation_recipient ON trip_invitations(email,expires);
  CREATE TABLE IF NOT EXISTS access_audit(trip_id TEXT NOT NULL,actor_id TEXT NOT NULL,email TEXT NOT NULL,action TEXT NOT NULL,role TEXT,at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS codes(email TEXT PRIMARY KEY,hash TEXT NOT NULL,expires INTEGER NOT NULL,attempts INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS browser_codes(email TEXT NOT NULL,browser TEXT NOT NULL,hash TEXT NOT NULL,expires INTEGER NOT NULL,attempts INTEGER NOT NULL,PRIMARY KEY(email,browser));
  CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL,expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS magic_links(email TEXT PRIMARY KEY,token_hash TEXT UNIQUE NOT NULL,expires INTEGER NOT NULL,created_by TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS daily_usage(day INTEGER PRIMARY KEY,trips INTEGER NOT NULL,invitations INTEGER NOT NULL,expenses INTEGER NOT NULL,receipts INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS settle_reminders(trip_id TEXT NOT NULL,family_id TEXT NOT NULL,last_sent TEXT NOT NULL,PRIMARY KEY(trip_id,family_id));
  CREATE TABLE IF NOT EXISTS access_tokens(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,name TEXT NOT NULL,token_hash TEXT UNIQUE NOT NULL,prefix TEXT NOT NULL,created_at TEXT NOT NULL,last_used_at TEXT);
  CREATE TABLE IF NOT EXISTS mutations(id TEXT PRIMARY KEY,trip_id TEXT NOT NULL,user_id TEXT NOT NULL,created INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS repayment_mutations(id TEXT PRIMARY KEY REFERENCES mutations(id) ON DELETE CASCADE,digest TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS auth_throttle(email TEXT PRIMARY KEY,window_start INTEGER NOT NULL,requests INTEGER NOT NULL,failures INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS invite_throttle(kind TEXT NOT NULL,key TEXT NOT NULL,window_start INTEGER NOT NULL,sent INTEGER NOT NULL,PRIMARY KEY(kind,key));
  CREATE TABLE IF NOT EXISTS expense_revisions(trip_id TEXT NOT NULL,expense_id TEXT NOT NULL,version INTEGER NOT NULL,data TEXT NOT NULL,changed_at TEXT NOT NULL,changed_by TEXT NOT NULL,PRIMARY KEY(trip_id,expense_id,version));
  CREATE TABLE IF NOT EXISTS wise_links(id TEXT PRIMARY KEY,trip_id TEXT NOT NULL,email TEXT NOT NULL,expense_id TEXT NOT NULL,reference TEXT NOT NULL,date TEXT NOT NULL,amount INTEGER NOT NULL,currency TEXT NOT NULL,
   UNIQUE(email,trip_id,expense_id,reference,date,amount,currency),FOREIGN KEY(trip_id,email) REFERENCES memberships(trip_id,email) ON UPDATE CASCADE ON DELETE CASCADE);
  CREATE TABLE IF NOT EXISTS feedback(number TEXT PRIMARY KEY,user_id TEXT NOT NULL,submission TEXT NOT NULL,kind TEXT NOT NULL,text TEXT NOT NULL,technical TEXT NOT NULL,created INTEGER NOT NULL,done INTEGER,announced INTEGER NOT NULL DEFAULT 0,UNIQUE(user_id,submission));
  CREATE TABLE IF NOT EXISTS feedback_pictures(number TEXT PRIMARY KEY REFERENCES feedback(number) ON DELETE CASCADE,data BLOB NOT NULL);
  CREATE TABLE IF NOT EXISTS client_crashes(id TEXT PRIMARY KEY,kind TEXT NOT NULL,class TEXT NOT NULL,place TEXT NOT NULL,positions TEXT NOT NULL,known INTEGER NOT NULL,count INTEGER NOT NULL,first INTEGER NOT NULL,last INTEGER NOT NULL,first_build TEXT,last_build TEXT,screen TEXT NOT NULL,browser TEXT NOT NULL,system TEXT NOT NULL,UNIQUE(kind,class,place));
  CREATE TABLE IF NOT EXISTS statistic_counts(week TEXT NOT NULL,kind TEXT NOT NULL,name TEXT NOT NULL,count INTEGER NOT NULL,PRIMARY KEY(week,kind,name));
  CREATE TABLE IF NOT EXISTS window_counts(week TEXT NOT NULL,width INTEGER NOT NULL,height INTEGER NOT NULL,ratio REAL NOT NULL,device TEXT NOT NULL,count INTEGER NOT NULL,PRIMARY KEY(week,width,height,ratio,device));
  CREATE TABLE IF NOT EXISTS statistic_answers(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,yes INTEGER NOT NULL);`);
  this.migrateMemberships();
 }
 private migrateMemberships(){
  // Memberships already enforce the same trip and role boundaries. Record their
  // origin once, without creating grants or impersonating a user accepting them.
  const key='migration.memberships.v1';
  if(this.setting(key)!==null)return;
  this.accessChange(()=>{
   if(this.setting(key)!==null)return;
   this.db.prepare(`INSERT INTO access_audit(trip_id,actor_id,email,action,role,at)
    SELECT m.trip_id,'system:membership-migration',m.email,'migrate',m.role,?
    FROM memberships m JOIN trips t ON t.id=m.trip_id
    WHERE m.role IN ('organizer','member','viewer') AND NOT EXISTS (
     SELECT 1 FROM access_audit a WHERE a.trip_id=m.trip_id AND a.email=m.email
      AND a.action IN ('accept','reconfirm','migrate','revoke')
    )`).run(Date.now());
   this.setSetting(key,'done');
  });
 }
 reconcileAdmin(email:string){
  this.accessChange(()=>{
   const changes=adminChanges(this.db,email);
   for(const row of changes){
    this.db.prepare('DELETE FROM sessions WHERE user_id=?').run(row.id);
    this.db.prepare('DELETE FROM access_tokens WHERE user_id=?').run(row.id);
    this.db.prepare('DELETE FROM magic_links WHERE created_by=? OR email=?').run(row.id,row.email);
    this.forgetCodes(row.email);
    this.db.prepare('UPDATE users SET admin=? WHERE id=?').run(row.promote,row.id);
    this.db.prepare('INSERT INTO admin_audit VALUES(?,?,?)').run(row.id,row.promote,Date.now());
   }
   if(changes.length)this.forgetCodes(email);
  });
 }
 resetForTests(){this.db.exec('DELETE FROM client_crashes;DELETE FROM statistic_counts;DELETE FROM window_counts;DELETE FROM statistic_answers;DELETE FROM feedback_pictures;DELETE FROM feedback;DELETE FROM user_language;DELETE FROM daily_usage;DELETE FROM admin_audit;DELETE FROM receipt_sources;DELETE FROM access_audit;DELETE FROM trip_invitations;DELETE FROM auth_throttle;DELETE FROM invite_throttle;DELETE FROM expense_revisions;DELETE FROM mutations;DELETE FROM sessions;DELETE FROM codes;DELETE FROM browser_codes;DELETE FROM invites;DELETE FROM memberships;DELETE FROM trips;DELETE FROM users;');}
 registerUser(user:User){
  this.accessChange(()=>{
   this.addUser(user);
   if(user.admin)this.db.prepare('INSERT INTO admin_audit VALUES(?,1,?)').run(user.id,Date.now());
  });
 }
 addUser(user:User){this.db.prepare('INSERT INTO users(id,email,name,admin) VALUES(?,?,?,?) ON CONFLICT(email) DO UPDATE SET name=excluded.name').run(user.id,user.email.toLowerCase(),user.name,user.admin?1:0);}
 renameUser(id:string,name:string){this.db.prepare('UPDATE users SET name=? WHERE id=?').run(name,id);}
 /** Null forgets the choice: the app follows the device again. A table of its own, so older versions still open the database. */
 setLanguage(id:string,language:Language|null){
  if(language)this.db.prepare('INSERT INTO user_language(user_id,language) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET language=excluded.language').run(id,language);
  else this.db.prepare('DELETE FROM user_language WHERE user_id=?').run(id);
 }
 /** May it be counted how the app is used? The answer goes with the account, and the counts name nobody. */
 setStatistics(id:string,yes:boolean){this.db.prepare('INSERT INTO statistic_answers(user_id,yes) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET yes=excluded.yes').run(id,Number(yes));}
 /** Adds to the counts of a week, inside the transaction of the caller. The rowid is random: SQLite would number the rows as
  *  they come, and that would say which counts came in together. */
 countStatistic(week:string,kind:StatisticKind,name:string,times:number){
  this.db.prepare('INSERT INTO statistic_counts(rowid,week,kind,name,count) VALUES(random(),?,?,?,?) ON CONFLICT(week,kind,name) DO UPDATE SET count=count+excluded.count').run(week,kind,name,times);
 }
 /** A new window is left out when the week is full. */
 countWindow(week:string,{width,height,ratio,device}:AppWindow,times:number){
  const window=[week,width,height,ratio,device];
  if(this.db.prepare('UPDATE window_counts SET count=count+? WHERE week=? AND width=? AND height=? AND ratio=? AND device=?').run(times,...window).changes)return;
  if((this.db.prepare('SELECT count(*) n FROM window_counts WHERE week=?').get(week) as {n:number}).n<STATISTICS_LIMITS.windowsPerWeek)
   this.db.prepare('INSERT INTO window_counts(rowid,week,width,height,ratio,device,count) VALUES(random(),?,?,?,?,?,?)').run(...window,times);
 }
 /** A language this version does not have, e.g. after a rollback, counts as none. */
 private user(where:'id'|'email',value:string):User|null{
  const row=this.db.prepare(`SELECT u.*,l.language,s.yes FROM users u LEFT JOIN user_language l ON l.user_id=u.id LEFT JOIN statistic_answers s ON s.user_id=u.id WHERE u.${where}=?`).get(value) as any;
  return row?{id:row.id,email:row.email,name:row.name,admin:!!row.admin,...(isLanguage(row.language)?{language:row.language}:{}),...(row.yes===null?{}:{statistics:!!row.yes})}:null;
 }
 userByEmail(email:string):User|null{return this.user('email',email.toLowerCase());}
 userById(id:string):User|null{return this.user('id',id);}
 // Legacy invites have neither explicit consent nor an expiry. Preserve them for operator review only.
 canLogin(email:string,adminEmail:string,signupOpen=false){
  const e=email.toLowerCase();
  return signupOpen||e===adminEmail.toLowerCase()||this.hasMembership(e)||
   !!this.db.prepare("SELECT 1 FROM trip_invitations i JOIN trips t ON t.id=i.trip_id WHERE i.email=? AND i.expires>? AND NOT json_extract(t.data,'$.archived')").get(e,Date.now());
 }
 hasMembership(email:string,tripId?:string){
  return !!this.db.prepare("SELECT 1 FROM memberships WHERE email=? AND (? IS NULL OR trip_id=?) AND role IN ('organizer','member','viewer')").get(email.toLowerCase(),tripId??null,tripId??null);
 }
 setting(key:string){return (this.db.prepare('SELECT value FROM settings WHERE key=?').get(key) as {value:string}|undefined)?.value??null;}
 setSetting(key:string,value:string){this.db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,value);}
 /** Admins create trips; with sign-up open, anyone signed in may (openSignup). */
 createTrip(user:User,name:string,start:string,end:string,theme:Trip['theme']='classic',openSignup=false,currency:Currency='EUR'):Trip{if(!CURRENCIES.includes(currency))throw new InputError('CURRENCY_UNSUPPORTED');if(!user.admin&&!openSignup)throw new AccessError();checkDates(start,end);if(!name.trim())throw new InputError('NAME_REQUIRED');const trip={...freshTrip(randomUUID(),name.trim(),start,end),theme,currency};this.db.prepare('INSERT INTO trips(id,data) VALUES(?,?)').run(trip.id,JSON.stringify(trip));this.db.prepare('INSERT INTO memberships(trip_id,email,role) VALUES(?,?,?)').run(trip.id,user.email.toLowerCase(),'organizer');recordUsage(this.db,'trip');return trip;}
 role(user:User,tripId:string):Role{const row=this.db.prepare('SELECT role FROM memberships WHERE trip_id=? AND email=?').get(tripId,user.email.toLowerCase()) as {role:Role}|undefined;if(!row||!ROLES.includes(row.role))throw new AccessError();return row.role;}
 /** The first and last day of a trip, without reading the rest. */
 tripDays(user:User,tripId:string){this.role(user,tripId);return this.db.prepare("SELECT json_extract(data,'$.start') start,json_extract(data,'$.end') end FROM trips WHERE id=?").get(tripId) as {start:string;end:string};}
 getTrip(user:User,tripId:string):Trip{this.role(user,tripId);const row=this.db.prepare('SELECT data FROM trips WHERE id=?').get(tripId) as {data:string}|undefined;if(!row)throw new AccessError();return readTrip(row.data);}
 expenseRevisions(user:User,tripId:string,expenseId:string){
  const trip=this.getTrip(user,tripId);
  if(!trip.expenses.some(e=>e.id===expenseId))throw new AccessError();
  // The newest that fit in one answer. Of real expenses that is all of them.
  const revisions=this.db.prepare(`SELECT r.data,r.changed_at,u.name
   FROM (SELECT *,sum(octet_length(data)) OVER (ORDER BY version DESC) size FROM expense_revisions
    WHERE trip_id=? AND expense_id=?) r LEFT JOIN users u ON u.id=r.changed_by
   WHERE r.size<=? ORDER BY r.version DESC`).all(tripId,expenseId,TRIP_LIMIT);
  return revisions.map(row=>({expense:JSON.parse(String(row.data)) as Expense,changedAt:row.changed_at,changedBy:row.name??'Former member'}));
 }
 private recordMutation(id:string,tripId:string,actor:User){
  this.db.prepare('INSERT INTO mutations(id,trip_id,user_id,created) VALUES(?,?,?,?)').run(id,tripId,actor.id,Date.now());
 }
 private recordRevision(tripId:string,expense:Expense,actor:User){
  this.db.prepare('INSERT INTO expense_revisions(trip_id,expense_id,version,data,changed_at,changed_by) VALUES(?,?,?,?,?,?)')
   .run(tripId,expense.id,expense.version,JSON.stringify(expense),new Date().toISOString(),actor.id);
 }
 /** One trip at a time: together they may be more than fits in memory. */
 *tripsOf(user:User):Generator<Trip>{
  const rows=this.db.prepare("SELECT data FROM trips WHERE id IN (SELECT trip_id FROM memberships WHERE email=? AND role IN ('organizer','member','viewer'))").iterate(user.email.toLowerCase());
  for(const row of rows)yield readTrip(String(row.data));
 }
 listTrips(user:User):Trip[]{return [...this.tripsOf(user)];}
 /** Every stored trip in turn, for work that goes through all of them. */
 *everyTrip():Generator<{id:string;data:string}>{
  const one=this.db.prepare('SELECT id,data FROM trips WHERE id=?');
  for(const {id} of this.db.prepare('SELECT id FROM trips').all()){const row=one.get(id);if(row)yield row as {id:string;data:string};}
 }
 /** Bytes of the trip, or of what is shown of the earlier versions of an expense. */
 answerSize(tripId:string,expenseId?:string){
  const row=expenseId===undefined?this.db.prepare('SELECT octet_length(data) size FROM trips WHERE id=?').get(tripId)
   :this.db.prepare('SELECT sum(octet_length(data)) size FROM expense_revisions WHERE trip_id=? AND expense_id=?').get(tripId,expenseId);
  return Number(row?.size??0);
 }
 /** Stores a changed trip. One over the limit may still be changed in any way that does not make it larger. */
 saveTrip(trip:Trip,limit=TRIP_LIMIT){
  const data=JSON.stringify(trip);
  if(Buffer.byteLength(data)>limit){
   const before=String(this.db.prepare('SELECT data FROM trips WHERE id=?').get(trip.id)!.data);
   if(bulk(trip,data)>Math.max(limit,bulk(readTrip(before),before)))throw new InputError('TRIP_FULL');
  }
  this.db.prepare('UPDATE trips SET data=? WHERE id=?').run(data,trip.id);
 }
 writeRole(user:User,tripId:string){
  const role=this.role(user,tripId);
  if(role==='viewer')throw new AccessError();
  return role;
 }
 members(user:User,tripId:string){
  if(this.role(user,tripId)!=='organizer')return [];
  const rows=this.db.prepare(`SELECT email,role,1 joined FROM memberships WHERE trip_id=?
   UNION ALL SELECT email,role,0 FROM trip_invitations WHERE trip_id=? AND expires>? ORDER BY email`).all(tripId,tripId,Date.now()) as {email:string;role:Role;joined:number}[];
  return rows.map(m=>({...m,joined:!!m.joined}));
 }
 invitations(user:User):Invitation[]{
  const rows=this.db.prepare(`SELECT i.id,i.trip_id tripId,json_extract(t.data,'$.name') tripName,i.role,i.expires
   FROM trip_invitations i JOIN trips t ON i.trip_id=t.id WHERE i.email=? AND i.expires>? AND NOT json_extract(t.data,'$.archived') ORDER BY i.expires`)
   .all(user.email.toLowerCase(),Date.now()) as (Omit<Invitation,'expiresAt'>&{expires:number})[];
  return rows.map(({expires,...row})=>({...row,expiresAt:new Date(expires).toISOString()}));
 }
 private accessChange<T>(change:()=>T){
  this.db.exec('BEGIN IMMEDIATE');
  try{const result=change();this.db.exec('COMMIT');return result;}
  catch(error){this.db.exec('ROLLBACK');throw error;}
 }
 private audit(actor:User,tripId:string,email:string,action:string,role:Role|null){
  this.db.prepare('INSERT INTO access_audit(trip_id,actor_id,email,action,role,at) VALUES(?,?,?,?,?,?)').run(tripId,actor.id,email,action,role,Date.now());
  this.changed(tripId);
 }
 /** Counts one invitation email, or refuses it. Part of the transaction that stores the invitation. */
 private inviteBudget(sender:string,tripId:string,email:string,now=Date.now()){
  this.db.prepare('DELETE FROM invite_throttle WHERE window_start<=?').run(now-86400_000);
  for(const [kind,key] of [['attempt',sender] as const,...inviteKeys(sender,tripId,email)]){
   const {sent}=this.db.prepare(`INSERT INTO invite_throttle(kind,key,window_start,sent) VALUES(?,?,?,1)
    ON CONFLICT(kind,key) DO UPDATE SET sent=sent+1 RETURNING sent`).get(kind,key,now) as {sent:number};
   if(sent>INVITE_LIMITS[kind])throw new LimitError('INVITES_LIMIT');
  }
 }
 /** An invitation whose email could not be sent does not count. The invitation itself stands. */
 inviteNotSent(sender:string,tripId:string,email:string){
  this.accessChange(()=>{for(const [kind,key] of inviteKeys(sender,tripId,email.trim().toLowerCase()))this.db.prepare('UPDATE invite_throttle SET sent=sent-1 WHERE kind=? AND key=? AND sent>0').run(kind,key);});
 }
 addMember(actor:User,tripId:string,email:string,role:Role){
  return this.accessChange(()=>{
   if(this.role(actor,tripId)!=='organizer')throw new AccessError();
   if(this.getTrip(actor,tripId).archived)throw new InputError('TRIP_ARCHIVED');
   email=email.trim().toLowerCase();
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!ROLES.includes(role))throw new InputError('INVITATION_INVALID');
   if(this.hasMembership(email,tripId))throw new ConflictError('ALREADY_MEMBER');
   this.inviteBudget(actor.id,tripId,email);
   const id=randomUUID();
   this.db.prepare(`INSERT INTO trip_invitations(id,trip_id,email,role,expires) VALUES(?,?,?,?,?)
    ON CONFLICT(trip_id,email) DO UPDATE SET id=excluded.id,role=excluded.role,expires=excluded.expires`).run(id,tripId,email,role,Date.now()+7*86400_000);
   this.audit(actor,tripId,email,'invite',role);
   return id;
  });
 }
 respondToInvite(user:User,id:string,action:'accept'|'decline'){
  this.accessChange(()=>{
   const email=user.email.toLowerCase();
   const invite=this.db.prepare(`DELETE FROM trip_invitations WHERE id=? AND email=? AND expires>?
    AND trip_id IN (SELECT id FROM trips WHERE NOT json_extract(data,'$.archived')) RETURNING trip_id,role`)
    .get(id,email,Date.now()) as {trip_id:string;role:Role}|undefined;
   if(!invite||!ROLES.includes(invite.role))throw new AccessError();
   if(action==='accept'){
    if(this.hasMembership(email,invite.trip_id))throw new ConflictError('ALREADY_MEMBER');
    this.db.prepare('INSERT INTO memberships(trip_id,email,role) VALUES(?,?,?)').run(invite.trip_id,email,invite.role);
   }
   this.audit(user,invite.trip_id,email,action,invite.role);
  });
  if(action==='accept')recordUsage(this.db,'invitation');
 }
 /** Retry extraction, enter manual review, or dismiss a receipt from the inbox. */
 updateReceipt(actor:User,tripId:string,receiptId:string,action:'retry'|'manual'|'dismiss'):Trip{
  const role=this.writeRole(actor,tripId);
  this.db.exec('BEGIN IMMEDIATE');
  try{
   const row=this.db.prepare('SELECT data FROM trips WHERE id=?').get(tripId) as {data:string}|undefined;if(!row)throw new AccessError();const trip=readTrip(row.data);
   if(trip.archived)throw new InputError('TRIP_ARCHIVED');
   const receipt=trip.receipts.find(r=>r.id===receiptId);if(!receipt)throw new InputError('RECEIPT_NOT_FOUND');
   if(receipt.authorId!==actor.id&&role!=='organizer')throw new AccessError();
   if(action==='retry'){if(receipt.status!=='failed')throw new InputError('RECEIPT_RETRY_FAILED_ONLY');receipt.status='queued';receipt.error=null;delete receipt.reading;delete receipt.credits;}
   else if(action==='manual'){if(receipt.status!=='failed')throw new InputError('RECEIPT_MANUAL_FAILED_ONLY');receipt.status='review';receipt.error=null;}
   else{if(!['failed','review'].includes(receipt.status))throw new InputError('RECEIPT_NOT_DISMISSIBLE');receipt.status='dismissed';}
   receipt.version++;trip.version++;
   trip.activity.unshift({id:randomUUID(),at:new Date().toISOString(),actor:actor.name,description:`${action} receipt`});trip.activity=trip.activity.slice(0,300);
   this.saveTrip(trip,Infinity);this.changed(tripId);this.db.exec('COMMIT');return trip;
  }catch(error){this.db.exec('ROLLBACK');throw error;}
 }
 /** Checks that receipts can be combined (same trip, yours or you organize, not read or posted yet) and returns them in order with their photo counts. */
 receiptsToMerge(actor:User,tripId:string,ids:string[]):{id:string;pages:number;version:number}[]{
  const role=this.writeRole(actor,tripId),trip=this.getTrip(actor,tripId);
  if(trip.archived)throw new InputError('TRIP_ARCHIVED');
  if(new Set(ids).size!==ids.length)throw new InputError('RECEIPTS_SAME');
  return ids.map(id=>{
   const receipt=trip.receipts.find(r=>r.id===id);if(!receipt)throw new InputError('RECEIPT_NOT_FOUND');
   if(receipt.authorId!==actor.id&&role!=='organizer')throw new AccessError();
   if(!['queued','review','failed'].includes(receipt.status))throw new InputError(receipt.status==='processing'?'RECEIPT_BEING_READ':'RECEIPT_NOT_IN_INBOX');
   return {id,pages:receipt.pages??1,version:receipt.version};
  });
 }
 /** After the photos were copied: the first receipt gets them all and is read again; the others leave the inbox. */
 mergeReceipts(actor:User,tripId:string,plan:{id:string;pages:number;version:number}[],pages:number):Trip{
  this.db.exec('BEGIN IMMEDIATE');
  try{
   const row=this.db.prepare('SELECT data FROM trips WHERE id=?').get(tripId) as {data:string}|undefined;if(!row)throw new AccessError();const trip=readTrip(row.data);
   const current=this.receiptsToMerge(actor,tripId,plan.map(p=>p.id));
   if(current.some((r,i)=>r.version!==plan[i].version||r.pages!==plan[i].pages)||pages!==current.reduce((sum,r)=>sum+r.pages,0))throw new ConflictError('RECEIPTS_CHANGED');
   const [target,...sources]=plan.map(p=>trip.receipts.find(r=>r.id===p.id)!);
   let next=(target.pages??1)+1;
   for(const source of sources){
    this.db.prepare('INSERT INTO receipt_sources(trip_id,source_id,target_id,first_page,source) VALUES(?,?,?,?,?)').run(tripId,source.id,target.id,next,JSON.stringify(source));
    next+=source.pages??1;
   }
   // The combined photos are read from scratch, so the currency read from the old scan goes with
   // everything else: left behind, it would follow a failed re-read into manual entry.
   Object.assign(target,{status:'queued',items:[],total:null,merchant:'',date:'',currency:undefined,reading:undefined,credits:undefined,error:null,pages,version:target.version+1});
   trip.receipts=trip.receipts.filter(r=>r===target||!plan.some(p=>p.id===r.id));trip.version++;
   trip.activity.unshift({id:randomUUID(),at:new Date().toISOString(),actor:actor.name,description:`combined ${plan.length} receipt photos into one receipt`});trip.activity=trip.activity.slice(0,300);
   this.saveTrip(trip,Infinity);this.changed(tripId);this.db.exec('COMMIT');return trip;
  }catch(error){this.db.exec('ROLLBACK');throw error;}
 }
 /** Per-email sign-in budget that survives new codes and spoofed client IPs: 5 codes and 10 wrong guesses per hour (see takeCode). */
 authBudget(email:string,kind:'request'|'failure',now=Date.now()):boolean{
  const hour=3600_000,limits={request:5,failure:10};
  let row=this.db.prepare('SELECT window_start,requests,failures FROM auth_throttle WHERE email=?').get(email) as {window_start:number;requests:number;failures:number}|undefined;
  if(!row||now-row.window_start>=hour){row={window_start:now,requests:0,failures:0};}
  const used=kind==='request'?row.requests:row.failures;
  if(used>=limits[kind])return false;
  if(kind==='request')row.requests++;else row.failures++;
  this.db.prepare('INSERT INTO auth_throttle(email,window_start,requests,failures) VALUES(?,?,?,?) ON CONFLICT(email) DO UPDATE SET window_start=excluded.window_start,requests=excluded.requests,failures=excluded.failures').run(email,row.window_start,row.requests,row.failures);
  return true;
 }
 authLocked(email:string,now=Date.now()){const row=this.db.prepare('SELECT window_start,failures FROM auth_throttle WHERE email=?').get(email) as {window_start:number;failures:number}|undefined;return !!row&&now-row.window_start<3600_000&&row.failures>=10;}
 /** Stores the hash of a sign-in code. It replaces the earlier code of the address, which any browser may enter, and the
  *  one of the browser that asked. A code an operator made (without a browser) replaces all of them. */
 issueCode(email:string,hash:string,expires:number,browser?:string){
  this.db.prepare('INSERT INTO codes(email,hash,expires,attempts) VALUES(?,?,?,0) ON CONFLICT(email) DO UPDATE SET hash=excluded.hash,expires=excluded.expires,attempts=0').run(email,hash,expires);
  if(browser)this.db.prepare('INSERT INTO browser_codes(email,browser,hash,expires,attempts) VALUES(?,?,?,?,0) ON CONFLICT(email,browser) DO UPDATE SET hash=excluded.hash,expires=excluded.expires,attempts=0').run(email,browser,hash,expires);
  else this.db.prepare('DELETE FROM browser_codes WHERE email=?').run(email);
 }
 /**
  * Uses up a sign-in code. Ten wrong ones in an hour lock an address, whoever entered them, so that nobody can go on
  * guessing. The browser that asked for a code has a copy of its own, which a stranger can neither replace nor use up,
  * and two tries at it even while the address is locked. An hour has at most five codes, so that allows ten more tries
  * at most. Every wrong code counts, also where there is none: the answers must not tell who has access.
  */
 takeCode(email:string,hash:string,browser?:string,now=Date.now()):'right'|'wrong'|'locked'{
  const locked=this.authLocked(email,now),supplied=Buffer.from(hash,'hex');
  const same=(row:Record<string,unknown>|undefined)=>{const expected=Buffer.from(String(row?.hash??''),'hex');return expected.length===supplied.length&&timingSafeEqual(expected,supplied);};
  const own=!!browser&&same(this.db.prepare('UPDATE browser_codes SET attempts=attempts+1 WHERE email=? AND browser=? AND expires>=? AND attempts<? RETURNING hash').get(email,browser,now,locked?2:5));
  if(own||!locked&&same(this.db.prepare('UPDATE codes SET attempts=attempts+1 WHERE email=? AND expires>=? AND attempts<5 RETURNING hash').get(email,now))){
   this.forgetCodes(email);return 'right';
  }
  if(locked)return 'locked';
  this.authBudget(email,'failure',now);return 'wrong';
 }
 private forgetCodes(email:string){for(const table of ['codes','browser_codes'])this.db.prepare(`DELETE FROM ${table} WHERE email=?`).run(email);}
 /** Organizers can revoke access; nobody removes themselves, so a trip always keeps an organizer. */
 removeMember(actor:User,tripId:string,email:string){
  this.accessChange(()=>{
   if(this.role(actor,tripId)!=='organizer')throw new AccessError();email=email.toLowerCase();
   if(email===actor.email.toLowerCase())throw new InputError('OWN_ACCESS');
   this.db.prepare('DELETE FROM memberships WHERE trip_id=? AND email=?').run(tripId,email);
   this.db.prepare('DELETE FROM trip_invitations WHERE trip_id=? AND email=?').run(tripId,email);
   this.audit(actor,tripId,email,'revoke',null);
  });
 }
 setRole(actor:User,tripId:string,email:string,role:Role){
  this.accessChange(()=>{
   if(this.role(actor,tripId)!=='organizer')throw new AccessError();email=email.toLowerCase();
   if(email===actor.email.toLowerCase()&&role!=='organizer'&&(this.db.prepare("SELECT count(*) n FROM memberships WHERE trip_id=? AND role='organizer'").get(tripId) as {n:number}).n<2)throw new InputError('LAST_ORGANIZER');
   if(!ROLES.includes(role))throw new InputError('ROLE_UNKNOWN');
   const changed=Number(this.db.prepare('UPDATE memberships SET role=? WHERE trip_id=? AND email=?').run(role,tripId,email).changes)+Number(this.db.prepare('UPDATE trip_invitations SET role=?,id=? WHERE trip_id=? AND email=? AND expires>?').run(role,randomUUID(),tripId,email,Date.now()).changes);
   if(!changed)throw new InputError('NOT_A_MEMBER');
   this.audit(actor,tripId,email,'role',role);
  });
 }
 /** Only a trip without money in it can be deleted; anything else is archived so history stays auditable. */
 deleteTrip(actor:User,tripId:string){
  if(this.role(actor,tripId)!=='organizer')throw new AccessError();
  const trip=this.getTrip(actor,tripId);
  if(trip.expenses.length||trip.payments.length)throw new InputError('TRIP_HAS_MONEY');
  this.db.exec('BEGIN IMMEDIATE');
  try{for(const table of ['memberships','invites','trip_invitations','expense_revisions','mutations','receipt_sources'])this.db.prepare(`DELETE FROM ${table} WHERE trip_id=?`).run(tripId);this.db.prepare('DELETE FROM trips WHERE id=?').run(tripId);this.db.exec('COMMIT');this.changed(tripId);}
  catch(error){this.db.exec('ROLLBACK');throw error;}
 }
 /** Adds a photo of a stay for members and organizers. Re-sending the same upload ID is a no-op. */
 addPhoto(actor:User,tripId:string,photoId:string,target:{stayId?:string;eventId?:string}):Photo{
  return this.editTrip(actor,tripId,trip=>{
   const prior=(trip.photos??[]).find(p=>p.id===photoId);if(prior)return prior;
   const id=target.stayId??target.eventId;
   if(target.stayId&&!(trip.stays??[]).some(s=>s.id===target.stayId))throw new InputError('STAY_NOT_FOUND');
   if(target.eventId&&!trip.events.some(e=>e.id===target.eventId))throw new InputError('PLAN_NOT_FOUND');
   if(!id||(target.stayId&&target.eventId))throw new InputError('PHOTO_TARGET');
   if((trip.photos??[]).filter(p=>(p.stayId??p.eventId)===id).length>=PHOTOS_PER_STAY)throw new InputError('PHOTOS_LIMIT',{max:PHOTOS_PER_STAY});
   const photo:Photo={id:photoId,...(target.stayId?{stayId:target.stayId}:{eventId:target.eventId}),authorId:actor.id,author:actor.name,at:new Date().toISOString()};
   trip.photos=[...(trip.photos??[]),photo];return photo;
  },'add photo');
 }
 /** Removes a photo; only whoever added it or an organizer may. */
 removePhoto(actor:User,tripId:string,photoId:string):Trip{
  const role=this.writeRole(actor,tripId);
  return this.editTrip(actor,tripId,trip=>{
   const photo=(trip.photos??[]).find(p=>p.id===photoId);if(!photo)throw new InputError('PHOTO_NOT_FOUND');
   if(photo.authorId!==actor.id&&role!=='organizer')throw new AccessError();
   removePhotos(trip,p=>p.id===photoId);return trip;
  },'delete photo');
 }
 /** Makes a photo the picture of the trip. Whoever may add photos may choose. */
 choosePicture(actor:User,tripId:string,photoId:string):Trip{
  return this.editTrip(actor,tripId,trip=>{
   if(!(trip.photos??[]).some(p=>p.id===photoId))throw new InputError('PHOTO_NOT_FOUND');
   trip.coverPhotoId=photoId;return trip;
  // Words that older apps can show too.
  },'save trip');
 }
 /** Attaches a document to a stay for members and organizers. Re-sending the same upload ID is a no-op. */
 addFile(actor:User,tripId:string,file:{id:string;stayId:string;name:string;mime:string;size:number}):StayFile{
  return this.editTrip(actor,tripId,trip=>{
   const prior=(trip.files??[]).find(f=>f.id===file.id);if(prior)return prior;
   if(!(trip.stays??[]).some(s=>s.id===file.stayId))throw new InputError('STAY_NOT_FOUND');
   if((trip.files??[]).filter(f=>f.stayId===file.stayId).length>=FILES_PER_STAY)throw new InputError('FILES_LIMIT',{max:FILES_PER_STAY});
   const saved:StayFile={...file,authorId:actor.id,author:actor.name,at:new Date().toISOString()};
   trip.files=[...(trip.files??[]),saved];return saved;
  },'add file');
 }
 removeFile(actor:User,tripId:string,fileId:string):Trip{
  const role=this.writeRole(actor,tripId);
  return this.editTrip(actor,tripId,trip=>{
   const file=(trip.files??[]).find(f=>f.id===fileId);if(!file)throw new InputError('FILE_NOT_FOUND');
   if(file.authorId!==actor.id&&role!=='organizer')throw new AccessError();
   trip.files=(trip.files??[]).filter(f=>f.id!==fileId);return trip;
  },'delete file');
 }
 private editTrip<T>(actor:User,tripId:string,change:(trip:Trip)=>T,description:string):T{
  this.writeRole(actor,tripId);
  this.db.exec('BEGIN IMMEDIATE');
  try{
   const row=this.db.prepare('SELECT data FROM trips WHERE id=?').get(tripId) as {data:string}|undefined;if(!row)throw new AccessError();const trip=readTrip(row.data);
   if(trip.archived)throw new InputError('TRIP_ARCHIVED');
   const snapshot=()=>JSON.stringify([trip.photos??[],trip.coverPhotoId,trip.files??[]]);const before=snapshot();const result=change(trip);
   if(snapshot()!==before){
    trip.version++;trip.activity.unshift({id:randomUUID(),at:new Date().toISOString(),actor:actor.name,description});trip.activity=trip.activity.slice(0,300);
    this.saveTrip(trip);this.changed(tripId);
   }
   this.db.exec('COMMIT');return result;
  }catch(error){this.db.exec('ROLLBACK');throw error;}
 }
 /** Personal access tokens: "sfp_" + 43 random characters, stored only as a SHA-256 hash; shown once. */
 createAccessToken(user:User,name:string){
  const count=(this.db.prepare('SELECT COUNT(*) n FROM access_tokens WHERE user_id=?').get(user.id) as {n:number}).n;
  if(count>=MAX_ACCESS_TOKENS)throw new InputError('TOKENS_LIMIT',{max:MAX_ACCESS_TOKENS});
  const token=`sfp_${randomBytes(32).toString('base64url')}`,id=randomUUID(),created=new Date().toISOString();
  this.db.prepare('INSERT INTO access_tokens(id,user_id,name,token_hash,prefix,created_at) VALUES(?,?,?,?,?,?)').run(id,user.id,name,tokenHash(token),token.slice(0,8),created);
  return {id,name,token,prefix:token.slice(0,8),createdAt:created,lastUsedAt:null};
 }
 listAccessTokens(user:User){
  return (this.db.prepare('SELECT id,name,prefix,created_at,last_used_at FROM access_tokens WHERE user_id=? ORDER BY created_at DESC').all(user.id) as {id:string;name:string;prefix:string;created_at:string;last_used_at:string|null}[]).map(r=>({id:r.id,name:r.name,prefix:r.prefix,createdAt:r.created_at,lastUsedAt:r.last_used_at}));
 }
 revokeAccessToken(user:User,id:string){if(!this.db.prepare('DELETE FROM access_tokens WHERE id=? AND user_id=?').run(id,user.id).changes)throw new InputError('TOKEN_NOT_FOUND');}
 /** The user a token belongs to (null if unknown or revoked); notes when it was last used, at most once a minute. */
 userByAccessToken(token:string):User|null{
  if(!/^sfp_[A-Za-z0-9_-]{43}$/.test(token))return null;
  const row=this.db.prepare('SELECT id,user_id,last_used_at FROM access_tokens WHERE token_hash=?').get(tokenHash(token)) as {id:string;user_id:string;last_used_at:string|null}|undefined;
  if(!row)return null;
  if(!row.last_used_at||Date.now()-Date.parse(row.last_used_at)>60_000)this.db.prepare('UPDATE access_tokens SET last_used_at=? WHERE id=?').run(new Date().toISOString(),row.id);
  return this.userById(row.user_id)??null;
 }
 prune(now=Date.now()){
  this.db.prepare('DELETE FROM sessions WHERE expires<?').run(now);
  this.db.prepare('DELETE FROM codes WHERE expires<?').run(now);
  this.db.prepare('DELETE FROM browser_codes WHERE expires<?').run(now);
  this.db.prepare('DELETE FROM magic_links WHERE expires<?').run(now);
  this.db.prepare('DELETE FROM auth_throttle WHERE window_start<?').run(now-3600_000);
  this.db.prepare('DELETE FROM invite_throttle WHERE window_start<=?').run(now-86400_000);
  this.db.prepare('DELETE FROM mutations WHERE created<? AND NOT EXISTS (SELECT 1 FROM repayment_mutations r WHERE r.id=mutations.id)').run(now-180*86400_000);
 }
 /** `joining`: the expense takes over the receipts of another one that was just voided for it. */
 private prepareExpense(actor:User,role:Role,trip:Trip,value:unknown,old?:Expense,joining=false):Expense{
  const tripId=trip.id;
  const e=expenseSchema.parse(value);
  if(old&&role!=='organizer'&&old.authorId!==actor.id)throw new AccessError();
  if(old&&old.status!=='draft'&&e.status==='draft')throw new InputError('EXPENSE_NOT_DRAFT');
  if(e.status==='void'&&!old)throw new InputError('EXPENSE_NEW_VOID');
  // One representation only: an expense in the trip's own currency carries no entry fields, so
  // revisions and change detection never see two spellings of the same amount.
  if(e.entryCurrency!==undefined&&e.entryCurrency===(trip.currency??'EUR'))throw new InputError('FOREIGN_CURRENCY_SAME');
  // A client that does not know `paid` leaves it out. That is no statement that the trip currency was
  // paid, so it keeps the recorded amount or is refused. Only null removes it.
  if(e.paid===undefined&&e.entryCurrency===undefined){
   if(old?.paid){
    if(e.total!==old.total)throw new InputError('PAID_NOT_STATED',{currency:old.paid.currency});
    e.paid=old.paid;
   }else if(!old&&trip.receipts.some(r=>e.receiptIds.includes(r.id)&&receiptReading(r)))throw new InputError('RECEIPT_CURRENCY_NOT_STATED');
  }
  // What the expense claims was handed over is checked separately from the split: re-stating it is an
  // ordinary edit that goes through the conversion rules above, but void, restore and recovering a
  // missing split must leave it exactly as it was. Both guards would otherwise pass on a rewrite,
  // because two readings can convert to the same trip-currency total.
  const {paid,...input}=e,recorded={...input,...(paid?{paid}:{})},entry=entryOf(e);
  const sameEntry=old&&sameExpenseEntry(old,e);
  // Without a trip rate no NEW reading is taken, whichever way it arrives: every write path ends here.
  // One already recorded stays as it is, so the expense can still be edited, voided and restored.
  if(entry&&!sameEntry&&tripRate(trip,entry.currency)===undefined)throw new InputError('FOREIGN_ENTRY_CLOSED',{currency:entry.currency});
  // A foreign reading may only be stored where some screen can still correct it (decision 011);
  // otherwise members see a claim about what was paid that nobody can edit or undo. Two shapes
  // qualify. A simple expense, which the expense form re-states. And a scanned receipt, whatever
  // shape its items take: voiding that expense releases the receipt back to review (see below),
  // where its currency, its rate and its amounts can all be corrected before it is posted again.
  // A hand-made expense with several ITEMS has no such screen, so it still cannot carry one;
  // several payers on a single item are fine, because that form can re-state them.
  if(entry&&!e.receiptIds.length&&(e.lines.length!==1||e.lines[0].splits.length!==1))
   throw new InputError('FOREIGN_NOT_SIMPLE');
  for(const payer of e.payers)if(!trip.families.some(f=>f.id===payer.familyId))throw new InputError('PAYER_UNKNOWN');
  if(e.status==='draft'&&e.receiptIds.length)throw new InputError('RECEIPT_EXPENSE_DRAFT');
  if(e.payers.reduce((n,p)=>n+p.amount,0)!==e.total)throw new InputError('PAYERS_MISMATCH');
  const unchanged=old&&sameExpenseSplit(old,e);
  if(old?.status==='posted'&&!old.allocations?.length&&
    (role!=='organizer'||!unchanged||!sameEntry||e.status!=='posted'||JSON.stringify(e.payers)!==JSON.stringify(old.payers)))
   throw new InputError('HISTORY_UNVERIFIED');
  if((e.status==='void'||old?.status==='void')&&(!unchanged||!sameEntry||JSON.stringify(e.payers)!==JSON.stringify(old.payers))){
   throw new InputError('STATUS_ONLY');
  }
  // Only a new split needs today's participants. Historic assignments can outlive an event edit.
  if(!unchanged)for(const line of e.lines)for(const split of line.splits){
   if(split.eventId){const event=trip.events.find(e=>e.id===split.eventId);if(!event||event.version!==split.eventVersion)throw new ConflictError('PARTICIPANTS_CHANGED');
    if(JSON.stringify(event.participants)!==JSON.stringify(split.weights))throw new InputError('WEIGHTS_MISMATCH');}
   for(const f of split.fixed)if(!trip.families.some(x=>x.id===f.familyId))throw new InputError('COVERING_FAMILY_UNKNOWN');
  }
  // An expense whose every share is zero allocates to nobody, and a posted expense with no
  // allocations can afterwards be neither voided nor edited nor deleted — it and its receipt are
  // frozen on the trip for good. Refuse it at the door rather than leave somebody stuck with it.
  // Only POSTING is refused. A draft may legitimately hold nothing yet, and it must stay possible
  // to void one or to edit the notes on an already-voided zero-share record saved by an older
  // version — refusing those left a draft that no role could clear, which is the same trap in a
  // new place.
  if(e.status==='posted'&&e.lines.every(l=>l.splits.every(s=>s.amount===0)))throw new InputError('AMOUNT_REQUIRED');
  if(e.lines.reduce((n,l)=>n+l.amount,0)!==e.total)throw new InputError('LINES_MISMATCH');
  for(const line of e.lines)if(line.splits.reduce((n,s)=>n+s.amount,0)!==line.amount)throw new InputError('ITEM_SPLIT_MISMATCH');
  if(old&&!joining&&JSON.stringify([...old.receiptIds].sort())!==JSON.stringify([...e.receiptIds].sort()))throw new InputError('RECEIPT_LINK_FIXED');
  for(const id of e.receiptIds){
   const receipt=trip.receipts.find(r=>r.id===id);
   const linkedHere=!!old&&receipt?.expenseId===e.id;
   if(!receipt||(!linkedHere&&receipt.status!=='review'))throw new InputError('RECEIPT_NOT_READY');
   if(!old&&receipt.authorId!==actor.id&&role!=='organizer')throw new AccessError();
  }
  let allocations:Expense['allocations'];
  if(unchanged){
   // Only trust the server snapshot, including when a person now belongs to a different wallet.
   allocations=old.allocations;
   if(old.status!=='draft'&&!allocations?.length){
    const row=this.db.prepare(`SELECT data FROM expense_revisions WHERE trip_id=? AND expense_id=?
     AND version<? AND json_extract(data,'$.status')<>'void' ORDER BY version DESC LIMIT 1`).get(tripId,e.id,old.version) as {data:string}|undefined;
    const prior:Expense|undefined=row&&JSON.parse(row.data);
    if(!prior||prior.id!==old.id||!sameExpenseSplit(prior,e)||
       (old.status==='posted'&&(prior.status!=='posted'||prior.version!==old.version-1)))throw new InputError('HISTORY_SPLIT');
    allocations=prior.allocations;
   }
   if(!Array.isArray(allocations)||allocations.some(a=>!Number.isSafeInteger(a.amount)||Math.abs(a.amount)>100_000_000||!trip.families.some(f=>f.id===a.familyId))||
      allocations.reduce((n,a)=>n+a.amount,0)!==e.total)throw new InputError('HISTORY_ALLOCATIONS');
  }else{
   try{allocations=allocateExpense({total:e.total,payers:e.payers,splits:e.lines.flatMap(l=>l.splits)},trip.people);}
   catch(error){throw error instanceof CodedError?new InputError(error.code,...(error.params?[error.params]:[]) as []):new InputError('SPLIT_INVALID');}
  }
  for(const id of e.receiptIds){
   const receipt=trip.receipts.find(r=>r.id===id)!;
   // A voided expense releases its receipt back to the inbox so it can be posted again correctly.
   const next=e.status==='void'?{status:'review' as const,expenseId:null}:{status:'posted' as const,expenseId:e.id};
   if(receipt.status!==next.status||receipt.expenseId!==next.expenseId){Object.assign(receipt,next);receipt.version++;}
  }
  if(old)this.recordRevision(tripId,old,actor);
  // How the split was entered is kept only while it is true. An older app or an assistant that leaves it out loses nothing.
  const entered=unchanged?old:enteredAs(e,trip);
  return withEntered({...recorded,allocations,authorId:old?.authorId??actor.id},entered);
 }
 /** Carries out an answer about two saved expenses (decision 016) and says what it did, or nothing if it was already
  *  given. The client names the expenses and writes the notes of a merge; everything else is the server's own. */
 private resolvePair(actor:User,role:Role,trip:Trip,command:Command):string|undefined{
  const {answer,id,version}=command.pair!,value=command.value as Partial<Expense>|null,find=(key:unknown)=>trip.expenses.find(e=>e.id===key);
  if(typeof value?.id!=='string'||!value.id)throw new InputError('ITEM_ID_REQUIRED');
  const kept=find(value.id),other=find(id);
  if(!kept||!other||kept===other)throw new ConflictError('DUPLICATE_CHANGED');
  const mayEdit=(e:Expense)=>role==='organizer'||e.authorId===actor.id;
  if(answer==='both'?!mayEdit(kept)&&!mayEdit(other):!mayEdit(other)||(answer==='merge'&&!mayEdit(kept)))throw new AccessError();
  const posted=kept.status==='posted'&&other.status==='posted',done=answered(trip,kept,other);
  if(posted&&done&&answer==='both')return;
  if(!posted||done||kept.version!==command.expectedVersion||other.version!==version||!similar(trip,kept,other))throw new ConflictError('DUPLICATE_CHANGED');
  if(answer==='both'){rememberBoth(trip,kept,other);return 'keep expense';}
  const store=(e:Expense,next:Expense)=>{next.version=e.version+1;trip.expenses[trip.expenses.indexOf(e)]=next;};
  store(other,this.prepareExpense(actor,role,trip,{...other,status:'void'},other));
  if(answer==='merge'){
   const receiptIds=[...new Set([...kept.receiptIds,...other.receiptIds])];
   if(receiptIds.length>MAX_EXPENSE_RECEIPTS)throw new InputError('EXPENSE_RECEIPTS_LIMIT',{max:MAX_EXPENSE_RECEIPTS});
   store(kept,this.prepareExpense(actor,role,trip,{...kept,notes:value.notes===undefined?kept.notes:value.notes,receiptIds},kept,true));
  }
  // Both described one payment, so what points to it follows. The links are private: nobody may learn that one moved,
  // not even from a count (decision 014).
  for(const stay of trip.stays??[])if(stay.expenseId===other.id){stay.expenseId=kept.id;stay.version++;}
  this.db.prepare('UPDATE OR IGNORE wise_links SET expense_id=? WHERE trip_id=? AND expense_id=?').run(kept.id,trip.id,other.id);
  return answer==='merge'?'merge expense':'void expense';
 }
 mutate(actor:User,tripId:string,raw:Command):Trip{
  const command=commandSchema.parse(raw);const role=this.writeRole(actor,tripId);
  if(['family','person','trip'].includes(command.entity)&&role!=='organizer')throw new AccessError();
  this.db.exec('BEGIN IMMEDIATE');
  try{
   const row=this.db.prepare('SELECT data FROM trips WHERE id=?').get(tripId) as {data:string}|undefined;if(!row)throw new AccessError();const trip=readTrip(row.data);
   const paymentDigest=command.entity==='payment'?tokenHash(JSON.stringify([
    command.action,command.expectedVersion,command.action==='save'?paymentSchema.parse(command.value):(command.value as Payment)?.id,
   ])):null;
   const prior=this.db.prepare('SELECT user_id,trip_id,digest FROM mutations LEFT JOIN repayment_mutations USING(id) WHERE id=?').get(command.mutationId);
   if(prior){
    if(prior.user_id!==actor.id||prior.trip_id!==tripId||prior.digest!==paymentDigest)throw new ConflictError('MUTATION_REUSED');
    this.db.exec('COMMIT');return trip;
   }
   if(trip.archived&&command.entity!=='trip')throw new InputError('TRIP_ARCHIVED');
   let description=`${command.action} ${command.entity}`;
   if(command.action==='resolve'){
    const did=this.resolvePair(actor,role,trip,command);
    if(!did){this.recordMutation(command.mutationId,tripId,actor);this.db.exec('COMMIT');return trip;}
    description=did;
   }else if(command.entity==='trip'){
    if(command.expectedVersion!==trip.version)throw new ConflictError('ITEM_CHANGED');
    const v=command.value as Partial<Trip>;
    if(v?.currency!==undefined&&v.currency!==trip.currency)throw new InputError('TRIP_CURRENCY_FIXED');
    // The ledger currency is fixed, but the rate used to convert foreign entries is not: an
    // organizer sets it for the trip and it is prefilled on each foreign expense. Clearing it
    // (null) turns foreign entry off again (prepareExpense refuses new readings); already-saved
    // expenses keep their own recorded rate.
    if(v.foreignRate!==undefined){
     if(v.foreignRate===null)delete trip.foreignRate;
     else{const parsed=rateSchema.safeParse(v.foreignRate);if(!parsed.success)throw new InputError('RATE_INVALID');trip.foreignRate=parsed.data;}
    }
    // Only the rates sent change, so a client that knows fewer currencies cannot turn the others off.
    if(v.rates!==undefined){
     if(typeof v.rates!=='object'||!v.rates)throw new InputError('RATES_INVALID');
     const rates={...trip.rates};
     for(const [currency,value] of Object.entries(v.rates)){
      if(!isExtra(currency))throw new InputError('RATES_CURRENCY',{currency:currency.slice(0,10)});
      if(value===null){delete rates[currency];continue;}
      const parsed=rateSchema.safeParse(value);if(!parsed.success)throw new InputError('RATES_VALUE',{currency});rates[currency]=parsed.data;
     }
     if(Object.keys(rates).length)trip.rates=rates;else delete trip.rates;
    }
    if(typeof v.name==='string'&&v.name.trim())trip.name=v.name.trim().slice(0,160);
    if(v.archived===true&&!trip.archived){
     // A trip is archived once it is done, and it is only done when everyone is square.
     const status=settleStatus(trip,localDay());
     if(!status.valid)throw new InputError('BALANCES_BEFORE_ARCHIVE');
     if(status.open)throw new InputError('SETTLE_FIRST',{open:status.transfers.length});
    }
    if(typeof v.archived==='boolean')trip.archived=v.archived;
    if(typeof (v as any).reminders==='boolean')trip.remindersOff=!(v as any).reminders;
    if(typeof v.theme==='string'){if(!(TRIP_THEMES as readonly string[]).includes(v.theme))throw new InputError('THEME_UNKNOWN');trip.theme=v.theme;}
    if(v.normalSplit!==undefined){if(!NORMAL_SPLITS.includes(v.normalSplit))throw new InputError('NORMAL_SPLIT_UNKNOWN');if(v.normalSplit!==normalSplit(trip))description='changed the normal split';if(v.normalSplit==='families')delete trip.normalSplit;else trip.normalSplit=v.normalSplit;}
    const start=typeof v.start==='string'?v.start:trip.start,end=typeof v.end==='string'?v.end:trip.end;
    if(start!==trip.start||end!==trip.end)checkDates(start,end);
    trip.start=start;trip.end=end;
   }else{
    const key=({family:'families',person:'people',event:'events',shopping:'shopping',gear:'gear',transport:'transport',stay:'stays',leg:'legs',expense:'expenses',payment:'payments'} as Record<string,string>)[command.entity];
    const list=((trip as any)[key]??=[]) as any[];
    const value=command.value as any;
    if(!value?.id || typeof value.id!=='string')throw new InputError('ITEM_ID_REQUIRED');
    const index=list.findIndex(item=>item.id===value.id),old=index<0?null:list[index];
    // Another family's private packing item does not exist for this user; private items can only be for your own family.
    if(command.entity==='gear'){
     const mine=familiesOf(trip,actor.email);
     if(old&&old.visibility==='family'&&!mine.has(old.familyId))throw new InputError('ITEM_NOT_FOUND');
     if(command.action==='save'&&value.visibility==='family'&&!mine.has(value.familyId))throw new InputError('PRIVATE_ITEM_FAMILY');
    }
    if((old?.version??0)!==command.expectedVersion)throw new ConflictError('ITEM_CHANGED');
    if(command.action==='delete'){
     if(!old)throw new InputError('ITEM_NOT_FOUND');
     if(command.entity==='expense')throw new InputError('VOID_NOT_DELETE');
     if(command.entity==='payment'&&role!=='organizer'&&old.authorId!==actor.id)throw new AccessError();
     if(command.entity==='family'&&(trip.people.some(p=>p.familyId===value.id)||trip.expenses.some(e=>e.allocations.some(a=>a.familyId===value.id)||e.payers.some(p=>p.familyId===value.id)||e.lines.some(l=>l.splits.some(s=>s.fixed.some(f=>f.familyId===value.id))))||trip.payments.some(p=>p.from===value.id||p.to===value.id)))throw new InputError('FAMILY_IN_USE');
     if(command.entity==='person'&&trip.expenses.some(e=>e.allocations.some(a=>a.personId===value.id)))throw new InputError('PERSON_IN_USE');
     if(command.entity==='person'&&trip.events.some(e=>e.participants.some(p=>p.id===value.id)))throw new InputError('PERSON_IN_EVENTS');
     if(command.entity==='person'&&(trip.legs??[]).some(l=>l.people.includes(value.id)))throw new InputError('PERSON_IN_TRAVEL');
     if(command.entity==='person'&&(trip.stays??[]).some(x=>x.guests?.some(g=>g.id===value.id)))throw new InputError('PERSON_IN_STAYS');
     if(command.entity==='transport'&&(trip.legs??[]).some(l=>l.transportId===value.id))throw new InputError('TRANSPORT_IN_USE');
     if(command.entity==='event'&&trip.expenses.some(e=>e.status!=='void'&&e.lines.some(l=>l.splits.some(s=>s.eventId===value.id))))throw new InputError('EVENT_HAS_EXPENSE');
     // Voided expenses do not hold a plan back; they keep their split as a general one.
     if(command.entity==='event')for(const e of trip.expenses){let changed=false;for(const l of e.lines)for(const sp of l.splits)if(sp.eventId===value.id){if(!changed)this.recordRevision(tripId,e,actor);sp.eventId=null;delete sp.eventVersion;changed=true;}if(changed){if(e.split&&e.split.eventId===value.id){e.split.eventId=null;delete e.split.eventVersion;}e.version++;}}
     list.splice(index,1);
     if(command.entity==='event')for(const item of trip.shopping)if(item.eventId===value.id){item.eventId=null;item.version++;}
     if(command.entity==='stay'||command.entity==='event')removePhotos(trip,photoOf(value.id));
     if(command.entity==='stay')trip.files=(trip.files??[]).filter(f=>f.stayId!==value.id);
     // Arrival times of a removed family or person go with them.
     if(command.entity==='family'||command.entity==='person')for(const st of trip.stays??[]){const kept=(st.schedule??[]).filter(e=>e.familyId!==value.id&&e.personId!==value.id);if(kept.length!==(st.schedule??[]).length){st.schedule=kept;st.version++;}}
     // Things a removed family was bringing go back to "not decided yet".
     if(command.entity==='family'){for(const item of trip.shopping)if(item.buyerId===value.id||item.boughtBy===value.id){if(item.buyerId===value.id)item.buyerId=null;if(item.boughtBy===value.id)item.boughtBy=null;item.version++;}for(const item of trip.gear??[])if(item.familyId===value.id){item.familyId=null;item.version++;}for(const t of trip.transport??[])if(t.familyId===value.id){t.familyId=null;t.version++;}}
     // Items that were going in a removed car or flight stay on the list without a transport.
     if(command.entity==='transport')for(const item of trip.gear??[])if(item.transportId===value.id||(item.route??[]).includes(value.id)){item.route=(item.route??[]).filter(t=>t!==value.id);item.transportId=item.route[0]??null;item.version++;}
    }else{
     let parsed:any;
     switch(command.entity){
      case 'family':parsed=familySchema.parse(value);break;
      case 'person':parsed=personSchema.parse(value);if(!trip.families.some(f=>f.id===parsed.familyId))throw new InputError('FAMILY_UNKNOWN');if(parsed.email&&trip.people.some(p=>p.id!==parsed.id&&p.email===parsed.email))throw new InputError('EMAIL_TAKEN');break;
      case 'event':parsed=eventSchema.parse(value);for(const p of parsed.participants)if(!trip.people.some(x=>x.id===p.id))throw new InputError('PARTICIPANT_UNKNOWN');break;
      case 'gear':{parsed=gearSchema.parse(value);if(parsed.familyId&&!trip.families.some(f=>f.id===parsed.familyId))throw new InputError('FAMILY_UNKNOWN');
       // The route is the source of truth; a single transportId from older clients becomes a one-leg route.
       if(!parsed.route.length&&parsed.transportId)parsed.route=[parsed.transportId];
       for(const t of parsed.route)if(!(trip.transport??[]).some(x=>x.id===t))throw new InputError('TRANSPORT_UNKNOWN');
       parsed.transportId=parsed.route[0]??null;break;}
      case 'stay':parsed=staySchema.parse(value);for(const g of parsed.guests)if(!trip.people.some(x=>x.id===g.id))throw new InputError('GUEST_UNKNOWN');for(const e of parsed.schedule){if(e.familyId&&!trip.families.some(f=>f.id===e.familyId))throw new InputError('ARRIVAL_FAMILY_UNKNOWN');if(e.personId&&!trip.people.some(p=>p.id===e.personId))throw new InputError('ARRIVAL_PERSON_UNKNOWN');}
       if(value.bookingExpense!==undefined){
        const cost=expenseSchema.parse(value.bookingExpense);
        const prior=trip.expenses.find(e=>e.id===cost.id);
        if((prior?.version??0)!==cost.version)throw new ConflictError('BOOKING_CHANGED');
        if(cost.category!=='stay'||(!prior&&cost.receiptIds.length)||cost.status==='draft'||
          (prior&&old?.expenseId!==prior.id)||
          (!prior&&old?.expenseId&&trip.expenses.some(e=>e.id===old.expenseId&&e.status==='posted'))||
          // An app from before v0.24.0 rebuilds the split from the guests, whatever it was. With a receipt it never could.
          (prior?.receiptIds.length&&cost.status==='posted'&&!sameExpenseSplit(prior,cost))||
          (cost.status==='posted'?parsed.expenseId!==cost.id:(!prior||parsed.expenseId!==null)))
         throw new InputError('BOOKING_LINK');
        const updated=this.prepareExpense(actor,role,trip,cost,prior);
        updated.version=(prior?.version??0)+1;
        if(prior)trip.expenses[trip.expenses.indexOf(prior)]=updated;
        else trip.expenses.push(updated);
       }
       if(parsed.expenseId&&!trip.expenses.some(e=>e.id===parsed.expenseId))throw new InputError('BOOKING_UNKNOWN');break;
      case 'leg':parsed=legSchema.parse(value);if(!(trip.transport??[]).some(t=>t.id===parsed.transportId))throw new InputError('VEHICLE_UNKNOWN');for(const p of parsed.people)if(!trip.people.some(x=>x.id===p))throw new InputError('TRAVELLER_UNKNOWN');break;
      case 'transport':parsed=transportSchema.parse(value);if(parsed.familyId&&!trip.families.some(f=>f.id===parsed.familyId))throw new InputError('FAMILY_UNKNOWN');break;
      case 'shopping':{parsed=shoppingSchema.parse(value);const ev=parsed.eventId?trip.events.find(e=>e.id===parsed.eventId):null;if(parsed.eventId&&!ev)throw new InputError('EVENT_UNKNOWN');if(ev?.kind==='restaurant')throw new InputError('RESTAURANT_NO_SHOPPING');if(parsed.buyerId&&!trip.families.some(f=>f.id===parsed.buyerId))throw new InputError('FAMILY_UNKNOWN');if(!parsed.done)parsed.boughtBy=null;if(parsed.boughtBy&&!trip.families.some(f=>f.id===parsed.boughtBy))throw new InputError('FAMILY_UNKNOWN');break;}
      case 'expense':parsed=this.prepareExpense(actor,role,trip,value,old);break;
      case 'payment':{
       if(!old&&!settleStatus(trip,localDay()).valid)throw new InputError('BALANCES_BEFORE_REPAYMENT');
       if(old&&role!=='organizer'&&old.authorId!==actor.id)throw new AccessError();const p=paymentSchema.parse(value);if(!trip.families.some(f=>f.id===p.from)||!trip.families.some(f=>f.id===p.to)||p.from===p.to)throw new InputError('REPAYMENT_INVALID');
       parsed={id:p.id,from:p.from,to:p.to,amount:p.amount,date:p.date,authorId:old?.authorId??actor.id,version:0};break;
      }
     }
     parsed.version=(old?.version??0)+1;
     if(index<0)list.push(parsed);else list[index]=parsed;
     // One that is no longer what the user saw is skipped: the entry is saved in any case, and the question comes back.
     for(const seen of command.notDuplicateOf??[]){
      const other=trip.expenses.find(e=>e.id===seen.id);
      if(other&&other.date===seen.date&&other.total===seen.total&&similar(trip,parsed,other))rememberBoth(trip,parsed,other);
     }
    }
   }
   trip.version++;trip.activity.unshift({id:randomUUID(),at:new Date().toISOString(),actor:actor.name,description});trip.activity=trip.activity.slice(0,300);
   // Changes to the trip itself and removing something add next to nothing. An answer about two expenses voids one or adds a line.
   const voids=command.action==='resolve'||(command.entity==='expense'&&command.action==='save'&&(command.value as Expense).status==='void');
   this.saveTrip(trip,command.action==='delete'||command.entity==='trip'?Infinity:TRIP_LIMIT+(voids?VOID_RESERVE:0));this.changed(tripId);
   this.recordMutation(command.mutationId,tripId,actor);
   if(paymentDigest)this.db.prepare('INSERT INTO repayment_mutations(id,digest) VALUES(?,?)').run(command.mutationId,paymentDigest);
   this.db.exec('COMMIT');
   if(command.entity==='expense'&&command.action==='save'&&command.expectedVersion===0)recordUsage(this.db,'expense');
   return trip;
  }catch(error){this.db.exec('ROLLBACK');throw error;}
 }
}
