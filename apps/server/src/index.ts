import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,existsSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import nodemailer from 'nodemailer';
import sharp from 'sharp';
import {readFile} from 'node:fs/promises';
import {LOGO_CID} from './mail.js';
import fastifyStatic from '@fastify/static';
import {backupDue,backupWatch,errorCode,failedReceipts,startBackup} from './backup-schedule.js';
import {Store,adminChanges} from './store.js';
import {createApp} from './app.js';
import {ERRORS} from '../../../packages/domain/src/errors.js';
if(!process.env.AUTH_SECRET || process.env.AUTH_SECRET.length<32 || !process.env.ADMIN_EMAIL)throw new Error('AUTH_SECRET (32+ characters) and ADMIN_EMAIL are required');
if(process.env.WISE_KEY_SECRET&&(process.env.WISE_KEY_SECRET.length<32||process.env.WISE_KEY_SECRET===process.env.AUTH_SECRET))throw new Error('WISE_KEY_SECRET needs 32+ characters and must differ from AUTH_SECRET');
const dataDir=resolve(process.env.DATA_DIR??'data');
if(process.argv.includes('--preview-admin')){
 const source=new DatabaseSync(join(dataDir,'splitfairy.sqlite'),{readOnly:true});
 const changes=adminChanges(source,process.env.ADMIN_EMAIL);
 console.log(JSON.stringify({promotions:changes.filter(row=>row.promote).length,demotions:changes.filter(row=>!row.promote).length,existingAccount:!!source.prepare('SELECT 1 FROM users WHERE email=?').get(process.env.ADMIN_EMAIL.trim().toLowerCase())}));
 source.close();process.exit(0);
}
const production=process.env.NODE_ENV==='production';
if(production&&(!process.env.SMTP_HOST?.trim()||process.env.MAIL_CAPTURE_DIR))throw new Error('Production requires SMTP_HOST and forbids MAIL_CAPTURE_DIR');
mkdirSync(dataDir,{recursive:true});
const db=new DatabaseSync(join(dataDir,'splitfairy.sqlite'));
const store=new Store(db);
store.prune();
const smtpHost=process.env.SMTP_HOST;
// The app icon, rendered once for emails; mails still go out without it if rendering fails.
const logo=await (async()=>{for(const file of ['dist/web/icon.svg','public/icon.svg']){try{return await sharp(await readFile(resolve(file)),{density:300}).resize(88,88).png().toBuffer();}catch{}}return null;})();
const mailCaptureDir=!smtpHost&&process.env.MAIL_CAPTURE_DIR?resolve(process.env.MAIL_CAPTURE_DIR):null;
const transport=smtpHost?nodemailer.createTransport({host:smtpHost,port:Number(process.env.SMTP_PORT??587),secure:process.env.SMTP_SECURE==='true',auth:process.env.SMTP_USER?{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD}:undefined}):null;
const backupDir=resolve(process.env.BACKUP_DIR??join(dataDir,'backups'));
let job:ReturnType<typeof startBackup>|undefined;
const app=await createApp({store,dataDir,backupDir,dist:resolve('dist'),backup:()=>job?.done,adminEmail:process.env.ADMIN_EMAIL,secret:process.env.AUTH_SECRET,secureCookies:production,trustedProxies:process.env.TRUSTED_PROXIES?.split(',').map(ip=>ip.trim()).filter(Boolean),ollamaUrl:process.env.OLLAMA_URL,publicUrl:process.env.PUBLIC_URL||(production?undefined:'http://localhost:'+(process.env.PORT??3000)),signupOpen:process.env.SIGNUP_OPEN==='true',timeZone:process.env.REMINDER_TZ??'Europe/Berlin',placesUrl:process.env.PLACES_URL??'https://nominatim.openstreetmap.org/search',wiseKeySecret:process.env.WISE_KEY_SECRET||undefined,ratesUrl:process.env.RATES_URL??'https://api.wise.com/2026Q4/quotes',ollamaModel:process.env.OLLAMA_MODEL,logLevel:process.env.LOG_LEVEL??'info',authRateLimitFactor:production?1:Math.max(1,Number(process.env.AUTH_RATE_LIMIT_FACTOR??1)||1),sendMail:async(to,subject,text,html)=>{
 // Tests and local development without SMTP can capture mail as files; production always has SMTP_HOST.
 if(!transport&&mailCaptureDir){mkdirSync(mailCaptureDir,{recursive:true});writeFileSync(join(mailCaptureDir,`${Date.now()}-${Math.random().toString(36).slice(2)}.json`),JSON.stringify({to,subject,text,html,at:new Date().toISOString()}));return;}
 if(!transport)throw new Error('SMTP is not configured');
 try{await transport.sendMail({from:process.env.SMTP_FROM,to,subject,text,...(html?{html,attachments:logo?[{filename:'splitfairy.png',content:logo,cid:LOGO_CID,contentType:'image/png'}]:[]}:{})});}
 catch(error){app.log.warn({event:'mail_failed',reason:errorCode(error)},'email not accepted by SMTP server');throw error;}
 app.log.info('email handed to SMTP server');}});
const publicDir=resolve('dist/web');
if(existsSync(publicDir)){await app.register(fastifyStatic,{root:publicDir,prefix:'/'});app.setNotFoundHandler((request,reply)=>{if(request.url.startsWith('/api/'))return reply.status(404).send({error:ERRORS.NOT_FOUND,code:'NOT_FOUND'});return reply.sendFile('index.html');});}
await app.listen({host:'0.0.0.0',port:Number(process.env.PORT??3000)});
app.log.info({dataDir,model:process.env.OLLAMA_MODEL},'Splitfairy started');
const checkpoint=join(dataDir,'.last-backup-day');
let lastBackupDate=await readFile(checkpoint,'utf8').catch(()=>''),retryAfter=0;
// Event names are an interface for alert rules: docs/operations/monitoring.md. None of these problems may reach readiness.
const watchBackups=backupWatch(dataDir,backupDir,app.log);
let newFailures:ReturnType<typeof failedReceipts>|undefined,watching=false,watchBroken=false;
async function watch(){
 if(watching)return;watching=true;
 try{
  await watchBackups(Date.now());
  // The first look only learns which receipts had failed before this start.
  const count=newFailures?newFailures():(newFailures=failedReceipts(db),0);
  if(count)app.log.warn({event:'receipt_failed',count},'receipt reading failed');
  watchBroken=false;
 }catch(error){
  if(!watchBroken&&!stopping)app.log.error({event:'monitoring_failed',reason:errorCode(error)},'monitoring check failed');
  watchBroken=true;
 }finally{watching=false;}
}
let stopping=false;
void watch();
const backupTimer=setInterval(async()=>{
 void watch();
 const day=backupDue(new Date(),lastBackupDate);
 if(!day||job||Date.now()<retryAfter)return;
 try{
  store.prune();
  job=startBackup();
  await job.done;
  lastBackupDate=day;
  try{writeFileSync(checkpoint,day);}catch(err){app.log.error({event:'backup_state_failed',reason:errorCode(err)},'backup checkpoint failed');}
  app.log.info({event:'backup_succeeded',day},'daily backup completed');
 }catch(err){
  retryAfter=Date.now()+600_000;
  if(stopping)app.log.info({event:'backup_interrupted'},'backup stopped by shutdown');
  else app.log.error({event:'backup_failed',reason:errorCode(err)},'backup failed');
 }finally{job=undefined;}
},60_000);
backupTimer.unref();
async function shutdown(signal:string){
 if(stopping)return;stopping=true;
 app.log.info({signal},'shutting down');
 clearInterval(backupTimer);
 const deadline=setTimeout(()=>process.exit(1),15_000);
 // A connection on which nothing was ever asked is not idle for Node, and would hold up the stop until the deadline.
 setTimeout(()=>app.server.closeAllConnections(),10_000).unref();
 try{
  job?.stop();
  await Promise.all([app.close(),job?.done.catch(()=>{})]);
  db.close();
  process.exit(0);
 }catch(err){
  app.log.error({err},'shutdown failed');
  process.exit(1);
 }finally{clearTimeout(deadline);}
}
process.on('SIGTERM',()=>void shutdown('SIGTERM'));
process.on('SIGINT',()=>void shutdown('SIGINT'));
