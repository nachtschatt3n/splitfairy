import type {FastifyInstance,FastifyReply,FastifyRequest} from 'fastify';
import {CodedError} from '../../../packages/domain/src/errors.js';
import type {User} from '../../../packages/domain/src/model.js';
import {feedbackSchema,newReportNumber,readTechnical,REPORT_LIMITS,reportPatchSchema,REPORTS_PATH,type FeedbackAnswer,type FeedbackInput,type PictureResult,type Report,type ReportList} from '../../../packages/domain/src/reports.js';
import {feedbackEmail} from './mail.js';
import {normalizeReportPicture} from './receipt-files.js';
import type {uploadRoom} from './rooms.js';
import type {ShippedApp} from './source-lines.js';
import {AccessError,InputError,LimitError,type Store} from './store.js';

// Feedback of people with an account (docs/architecture/decisions/018-feedback-and-monitoring.md). Only the administrator
// reads it, and only in the browser: no route here takes an access token, and there is no tool for assistants.
const HOUR=3_600_000,DAY=24*HOUR;
/** Reports that are sent again or taken back do not count against `perHour`, but each one takes work. */
const TRIES_PER_HOUR=60;
const unknown=()=>Object.assign(new CodedError('REPORT_NOT_FOUND'),{statusCode:404});
const numberOf=(store:Store,user:User,submission:string)=>(store.db.prepare('SELECT number FROM feedback WHERE user_id=? AND submission=?').get(user.id,submission) as {number:string}|undefined)?.number;
/** The number a submission has already, or null for a new one that may still be sent this hour. */
function admitted(store:Store,user:User,submission:string){
 const prior=numberOf(store,user,submission);if(prior)return prior;
 const {n}=store.db.prepare('SELECT count(*) n FROM feedback WHERE user_id=? AND created>?').get(user.id,Date.now()-HOUR) as {n:number};
 if(n>=REPORT_LIMITS.perHour)throw new LimitError('FEEDBACK_LIMIT');
 return null;
}
/** Stores a report. Sent again after a lost answer it stays one report, with the text and the picture of the last time. With other words it is new to the administrator. */
function save(store:Store,user:User,{submission,kind,text,technical}:FeedbackInput,picture:Buffer|null):{number:string;kept:boolean}{
 const {db}=store;db.exec('BEGIN IMMEDIATE');
 try{
  let number=admitted(store,user,submission);
  if(!number)do number=newReportNumber();while(db.prepare('SELECT 1 FROM feedback WHERE number=?').get(number));
  db.prepare(`INSERT INTO feedback(number,user_id,submission,kind,text,technical,created) VALUES(?,?,?,?,?,?,?)
   ON CONFLICT(user_id,submission) DO UPDATE SET kind=excluded.kind,text=excluded.text,technical=excluded.technical,
    done=CASE WHEN text=excluded.text AND kind=excluded.kind THEN done END,announced=announced AND text=excluded.text AND kind=excluded.kind`).run(number,user.id,submission,kind,text,JSON.stringify(technical),Date.now());
  db.prepare('DELETE FROM feedback_pictures WHERE number=?').run(number);
  const {bytes,mine}=db.prepare('SELECT coalesce(sum(length(data)),0) bytes,coalesce(sum(user_id=?),0) mine FROM feedback_pictures JOIN feedback USING(number)').get(user.id) as {bytes:number;mine:number};
  const kept=!!picture&&mine<REPORT_LIMITS.picturesEach&&bytes+picture.length<=REPORT_LIMITS.picturesBytes;
  if(kept)db.prepare('INSERT INTO feedback_pictures(number,data) VALUES(?,?)').run(number,picture);
  db.exec('COMMIT');return {number,kept};
 }catch(error){db.exec('ROLLBACK');throw error;}
}

const COLUMNS=`f.number,kind,text,technical,created,done,name,email,EXISTS(SELECT 1 FROM feedback_pictures p WHERE p.number=f.number) picture`;
type Row={number:string;kind:Report['kind'];text:string;technical:string;created:number;done:number|null;name:string|null;email:string|null;picture:number};
const read=({number,kind,text,technical,created,done,name,email,picture}:Row):Report=>({number,kind,text,technical:readTechnical(JSON.parse(technical)),picture:!!picture,
 createdAt:new Date(created).toISOString(),doneAt:done===null?null:new Date(done).toISOString(),sender:email===null?null:{name:name??'',email}});
function listReports({db}:Store):ReportList{
 const rows=db.prepare(`SELECT ${COLUMNS} FROM feedback f LEFT JOIN users u ON u.id=f.user_id ORDER BY done IS NOT NULL,created DESC,f.number LIMIT ?`).all(REPORT_LIMITS.listed) as Row[];
 const {total,open}=db.prepare('SELECT count(*) total,count(*)-count(done) open FROM feedback').get() as {total:number;open:number};
 return {reports:rows.map(read),open,total};
}

/** Removes reports after their time, each with its picture. */
export const pruneFeedback=({db}:Store,now=Date.now())=>{db.prepare('DELETE FROM feedback WHERE created<?').run(now-REPORT_LIMITS.days*DAY);};
/** One mail for all reports that are new since the last one: how many, and where. It says nothing of what is in them.
 *  Called once an hour. When the mail cannot be sent, the next hour tries again. */
export async function announceFeedback(store:Store,send:(to:string,subject:string,text:string,html?:string)=>Promise<void>,origin:string,adminEmail:string){
 const numbers=(store.db.prepare('SELECT number FROM feedback WHERE announced=0 AND done IS NULL').all() as {number:string}[]).map(row=>row.number);
 if(!numbers.length)return 0;
 const mail=feedbackEmail({count:numbers.length,url:origin+REPORTS_PATH,language:store.userByEmail(adminEmail)?.language});
 await send(adminEmail,mail.subject,mail.text,mail.html);
 // Exactly these: more may have come in while the mail was on its way.
 store.db.prepare('UPDATE feedback SET announced=1 WHERE number IN (SELECT value FROM json_each(?))').run(JSON.stringify(numbers));
 return numbers.length;
}

/** The code for Wise is in the main file of the app, so only the source tells that a place is in it (decision 014). */
async function withoutWise(shipped:ShippedApp,technical:FeedbackInput['technical']):Promise<FeedbackInput['technical']>{
 const lines=await shipped.lines(technical.errors.flatMap(error=>error.at));
 return {...technical,errors:technical.errors.flatMap(error=>{const at=error.at.filter(position=>lines.get(position)!==null);return at.length||!error.at.length?[{...error,at}]:[];})};
}

export function registerFeedback(app:FastifyInstance,{store,sessionUser,room,hasSpace,shipped}:{store:Store;shipped:ShippedApp;/** Throws for anyone without a browser session. */sessionUser:(request:FastifyRequest)=>User;room:ReturnType<typeof uploadRoom>;hasSpace:(size:number)=>Promise<boolean>}){
 const administrator=(request:FastifyRequest)=>{if(!sessionUser(request).admin)throw new AccessError();};
 const numberIn=(request:FastifyRequest)=>(request.params as {id:string}).id;
 // The sender is known before the body is read.
 const known=async(request:FastifyRequest)=>{sessionUser(request);};
 app.post('/api/v1/feedback',{bodyLimit:REPORT_LIMITS.body,onRequest:[known,room.enterLarge],config:{rateLimit:{max:TRIES_PER_HOUR,timeWindow:'1 hour',keyGenerator:request=>sessionUser(request).id}}},room.hold(async(request:FastifyRequest,reply:FastifyReply):Promise<FeedbackAnswer>=>{
  const {picture:sent,...report}=feedbackSchema.parse(request.body);request.body=undefined;
  admitted(store,sessionUser(request),report.submission);
  report.technical=await withoutWise(shipped,report.technical);
  // Whatever is wrong with the picture, the report is taken.
  let picture:Buffer|null=null,result:PictureResult='none';
  if(sent){
   picture=await normalizeReportPicture(sent).catch(error=>{if(error instanceof InputError)return null;throw error;});result='refused';
   if(picture&&!await hasSpace(picture.length)){app.log.error({event:'storage_low'},'picture refused: too little free space');picture=null;result='full';}
  }
  // The session may have ended meanwhile.
  const {number,kept}=save(store,sessionUser(request),report,picture);
  reply.status(201);return {number,picture:kept?'kept':picture?'full':result};
 }));
 app.delete('/api/v1/feedback/:submission',async request=>{
  const user=sessionUser(request),number=numberOf(store,user,(request.params as {submission:string}).submission.toLowerCase());
  if(!number)throw unknown();
  store.db.prepare('DELETE FROM feedback WHERE number=?').run(number);return {ok:true};
 });
 app.get('/api/v1/admin/feedback',async request=>{administrator(request);return listReports(store);});
 app.get('/api/v1/admin/feedback/:id/picture',async(request,reply)=>{
  administrator(request);
  const row=store.db.prepare('SELECT data FROM feedback_pictures WHERE number=?').get(numberIn(request)) as {data:Uint8Array}|undefined;
  if(!row)throw unknown();
  return reply.header('Content-Type','image/jpeg').send(Buffer.from(row.data));
 });
 app.patch('/api/v1/admin/feedback/:id',async request=>{
  administrator(request);
  const {done}=reportPatchSchema.parse(request.body),number=numberIn(request);
  // Done twice, the first time counts.
  store.db.prepare('UPDATE feedback SET done=CASE WHEN ? THEN coalesce(done,?) END WHERE number=?').run(Number(done),Date.now(),number);
  const row=store.db.prepare(`SELECT ${COLUMNS} FROM feedback f LEFT JOIN users u ON u.id=f.user_id WHERE f.number=?`).get(number) as Row|undefined;
  if(!row)throw unknown();
  return read(row);
 });
 app.delete('/api/v1/admin/feedback/:id',async request=>{
  administrator(request);
  if(!store.db.prepare('DELETE FROM feedback WHERE number=?').run(numberIn(request)).changes)throw unknown();
  return {ok:true};
 });
}
