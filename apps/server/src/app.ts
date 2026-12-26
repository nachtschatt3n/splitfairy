import {pruneUsage,recordUsage,usageTotals} from './usage.js';
import Fastify,{LogController,type FastifyInstance,type FastifyReply,type FastifyRequest} from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import {createHash,createHmac,randomBytes,randomInt,randomUUID} from 'node:crypto';
import type {ServerResponse} from 'node:http';
import {join} from 'node:path';
import {normalizePage,normalizePhoto,publishFiles,publishPages,removeUnlinked,recoverPages,retireSources,samePicture} from './receipt-files.js';
import {storageRoom} from './storage.js';
import {openRoom,uploadRoom,LARGEST} from './rooms.js';
import {checkShape} from './body-shape.js';
import {open,readFile,rm,stat} from 'node:fs/promises';
import {heavy} from './deskew.js';
import {z,ZodError} from 'zod';
import {Store,AccessError,ConflictError,InputError,visibleTrip,TRIP_LIMIT} from './store.js';
import {ROLES,CURRENCIES,PAID_CURRENCIES,TRIP_THEMES,commandSchema,type Trip,type User,type Receipt} from '../../../packages/domain/src/model.js';
import {processReceipt,claimReceipt,resetInterruptedReceipts,receiptPage,MAX_RECEIPT_PAGES} from './receipt.js';
import {inviteEmail,signInEmail} from './mail.js';
import {registerMcp} from './mcp.js';
import {sendSettleReminders} from './reminders.js';
import {crashClass} from '../../../packages/domain/src/crash.js';
import {settleStatus} from '../../../packages/domain/src/settle-status.js';
import {tripPicture} from '../../../packages/domain/src/trip-picture.js';
import {localDay} from './day.js';
import {CodedError,ERRORS,errorMessage,inputCode,type ErrorArgs,type ErrorCode} from '../../../packages/domain/src/errors.js';
import {LANGUAGES} from '../../../packages/domain/src/language.js';
import {loggedRoute} from '../../../packages/domain/src/reports.js';
import {KeyError,wiseReader,type Fetch} from './wise-fetch.js';
import {errorCode} from './backup-schedule.js';
import {WiseKeys,keyShape,tries} from './wise-keys.js';
import {listLinks,listSize,readLink,removeLink,saveLink} from './wise.js';
import {announceFeedback,pruneFeedback,registerFeedback} from './feedback.js';
import {registerMonitoring} from './monitoring.js';
import {shippedApp} from './source-lines.js';
import {rateSource} from './rates.js';

/** Sign-in, invitations and settings: the longest body their schemas allow is under 2 KB, with every character
 *  escaped. Routes that take more say so, and decide who is calling before they read it. */
const BODY_LIMIT=16_000;
/** In one spelling, because it names a file, and some disks do not tell capitals apart. */
const uploadIdSchema=z.uuid().transform(id=>id.toLowerCase()).optional();
/** The parts (see body-shape.ts) a body may have. No route needs more, but for commands: the largest expense the app
 *  can make is 500 items, each with two lists for 100 people, at five parts for each person. */
const PARTS=20_000,COMMAND_PARTS=600_000;
/** An upload is a handful of long strings. */
const UPLOAD_PARTS=100;
declare module 'fastify'{interface FastifyContextConfig{/** The parts a body may have. */parts?:number;/** Neither answers with a trip nor with anything else of its size. */small?:boolean}}
const sha=(input:string)=>createHash('sha256').update(input).digest('hex');
const emailSchema=z.string().trim().pipe(z.email()).transform(v=>v.toLowerCase());
const inviteSchema=z.object({email:emailSchema,role:z.enum(ROLES).default('member')});
const codeSchema=z.object({email:emailSchema,code:z.string().max(40).transform(v=>v.replace(/\D/g,'')).pipe(z.string().regex(/^\d{6}$/)),name:z.string().trim().max(80).optional()});
const ratePair=z.strictObject({from:z.enum(PAID_CURRENCIES),to:z.enum(PAID_CURRENCIES)}).refine(({from,to})=>from!==to);
/** A refusal as the app and API read it: the English text, and the code the app translates it by. */
const failed=<C extends ErrorCode>(code:C,...args:ErrorArgs<C>)=>({error:errorMessage(code,...args),code,...(args[0]?{params:args[0]}:{})});
export type Mail=(to:string,subject:string,text:string,html?:string)=>Promise<void>;
export type Config={/** Default for the admin's sign-up switch (SIGNUP_OPEN); the admin can change it in the app. */signupOpen?:boolean;/** Canonical origin for all outbound links. */publicUrl?:string;trustedProxies?:string[];/** Time zone for sending reminders in the daytime. */timeZone?:string;/** Nominatim-compatible search for restaurant addresses; empty turns lookup off. */placesUrl?:string;/** Example quotes of Wise, for the exchange rate; empty turns it off. */ratesUrl?:string;/** Encrypts the Wise keys, 32 characters or more. Without it nobody can save one. */wiseKeySecret?:string;/** Only tests replace it. */wiseFetch?:Fetch;store:Store;adminEmail:string;secret:string;sendMail:Mail;dataDir:string;/** Where backups go; `backups` in the data folder by default. */backupDir?:string;/** The folder of the build, with the app and its source maps. */dist?:string;/** The backup that is running, if any: nothing is written then that can wait. */backup?:()=>Promise<unknown>|undefined;/** Free bytes on the volume of a folder; tests set it. */freeSpace?:(path:string)=>Promise<number>;startWorker?:boolean;secureCookies?:boolean;ollamaUrl?:string;ollamaModel?:string;logLevel?:string;/** Multiplies the per-IP sign-in limits; only the browser test server raises it. */authRateLimitFactor?:number};
export function codeHash(secret:string,email:string,code:string){return createHmac('sha256',secret).update(`${email}:${code}`).digest('hex');}
export async function createApp(config:Config):Promise<FastifyInstance>{
 const secure=process.env.NODE_ENV==='production'||!!config.secureCookies;
 const raw=config.publicUrl??(secure?'':'http://localhost:3000');
 const site=URL.parse(raw);
 if(!site||!/^https?:\/\/[^/?#@\s\\]+\/?$/i.test(raw)||(secure&&site.protocol!=='https:'))throw new Error('PUBLIC_URL must be an HTTPS origin in production');
 const origin=site.origin;
 const adminEmail=emailSchema.parse(config.adminEmail);
 const app=Fastify({logger:config.logLevel?{level:config.logLevel}:false,logController:new LogController({disableRequestLogging:true}),bodyLimit:BODY_LIMIT,
  // Made here for each request. One that the client sends is ignored.
  genReqId:()=>randomUUID(),
  // Longer than the app waits for any answer. An open live update is an answer, not a request, and may last.
  requestTimeout:300_000,trustProxy:config.trustedProxies?.length?config.trustedProxies:false});
 app.server.maxConnections=1000;
 // On the raw answer, so that the live updates carry it too. The framework answers a broken address, and everything while
 // it stops, before any hook runs: those get an ID that no line has.
 const identify=(url:string|undefined,response:ServerResponse,id:string)=>{if(url?.startsWith('/api/'))response.setHeader('X-Request-Id',id);};
 app.server.prependListener('request',(request,response)=>identify(request.url,response,randomUUID()));
 app.addHook('onRequest',async(request,reply)=>identify(request.url,reply.raw,request.id));
 /** One line for each answer of 500 or more, also when nobody waits for it any more: the pattern of the route, never the address. */
 const chosen=new WeakSet<FastifyRequest>();/* answers that say a feature is switched off: no failure */
 app.addHook('onSend',async(request,reply)=>{
  if(reply.statusCode>=500&&!chosen.has(request))app.log.error({event:'request_failed',id:request.id,...loggedRoute(request.method,request.routeOptions.url),status:reply.statusCode,ms:Math.round(reply.elapsedTime)},'request answered with a server error');
 });
 const parseJson=app.getDefaultJsonParser('error','error');
 app.addContentTypeParser('application/json',{parseAs:'buffer'},(request,body:Buffer,done)=>{
  try{checkShape(body,request.routeOptions.config.parts??PARTS);}catch(error){return done(error as Error);}
  parseJson(request,body.toString(),done);
 });
 await app.register(cookie);
 await app.register(rateLimit,{global:false,keyGenerator:request=>request.ip});
 app.setErrorHandler((error,request,reply)=>{
  const status=error instanceof ZodError||error instanceof InputError?400:error instanceof ConflictError?409:error instanceof AccessError?403:(error as any).statusCode??500;
  if(error instanceof AccessError&&request.method==='GET'&&request.routeOptions.url==='/api/v1/trips/:tripId')return reply.status(403).send(failed('TRIP_ACCESS_DENIED'));
  // Server errors stay vague unless written for people (`expose`), like a sign-in email that could not be sent.
  if(status>=500&&!(error as any).expose)return reply.status(status).send(failed('INTERNAL'));
  // Errors of the framework keep their text and get one of our codes; its own codes stay inside.
  const code=error instanceof CodedError?error.code:error instanceof ZodError?inputCode(error.issues):({400:'INVALID_INPUT',404:'NOT_FOUND',413:'TOO_LARGE',415:'INVALID_INPUT',429:'RATE_LIMITED'} as Record<number,ErrorCode>)[status];
  reply.status(status).send({error:error instanceof Error?error.message:errorMessage('INVALID_INPUT'),...(code?{code}:{}),...(error instanceof CodedError&&error.params?{params:error.params}:{})});
 });
 app.addHook('onRequest',async(request,reply)=>{
  const expected=request.headers['x-splitfairy-account'];
  if(expected!==undefined){
   // A session-only endpoint may ignore a supplied bearer token. Check both identities in that case.
   const account=auth(request);
   if(expected!==account.id||(request.headers.authorization&&request.cookies.splitfairy_session&&sessionUser(request).id!==expected)){
    throw Object.assign(new CodedError('ACCOUNT_CHANGED'),{statusCode:401});
   }
  }
  if(!['POST','PUT','PATCH','DELETE'].includes(request.method))return;
  const {tripId}=request.params as {tripId?:string};
  if(tripId)config.store.writeRole(auth(request),tripId);
  const source=request.headers.origin;
  if(source){
   let ours;try{ours=secure?source===origin:new URL(source).host===request.headers.host;}catch{return reply.status(403).send(failed('ORIGIN_INVALID'));}
   // Returned, so that the framework does not go on to read the body of a refused request.
   if(!ours)return reply.status(403).send(failed('CROSS_ORIGIN_WRITE'));
  }
 });
 const person=(request:FastifyRequest)=>auth(request).id;
 // Most answers about a trip carry the whole of it, and stay in memory until they have been read.
 // Asked for after the body is in, so that nobody holds this room while waiting for the other.
 const answers=openRoom(person,{each:TRIP_LIMIT,total:1.5*TRIP_LIMIT,queue:16,least:16_000});
 app.addHook('preHandler',async(request,reply)=>{
  const {tripId,expenseId}=request.params as {tripId?:string;expenseId?:string};
  if(!tripId||request.routeOptions.config.small||reply.sent)return;
  config.store.role(auth(request),tripId);
  await answers.enter(request,reply,config.store.answerSize(tripId,expenseId));
 });
 /** Who is calling: a personal access token (Authorization: Bearer sfp_…) or the app's session cookie. */
 function auth(request:any):User{
  const header=request.headers?.authorization;
  if(typeof header==='string'&&/^Bearer\s+/i.test(header)){
   const user=config.store.userByAccessToken(header.replace(/^Bearer\s+/i,'').trim());
   if(!user)throw Object.assign(new CodedError('ACCESS_TOKEN_INVALID'),{statusCode:401});
   return user;
  }
  return sessionUser(request);
 }
 /** Only the signed-in app (never a token) may manage tokens, so a leaked token cannot mint more. */
 function sessionUser(request:any):User{
  const token=request.cookies?.splitfairy_session;
  if(!token)throw Object.assign(new CodedError('SIGN_IN_REQUIRED'),{statusCode:401});
  const row=config.store.db.prepare('SELECT user_id FROM sessions WHERE token_hash=? AND expires>?').get(sha(token),Date.now()) as {user_id:string}|undefined;
  const user=row&&config.store.userById(row.user_id);
  if(!user)throw Object.assign(new CodedError('SIGN_IN_REQUIRED'),{statusCode:401});
  return user;
 }
 app.addHook('onSend',async(request,reply,payload)=>{
  reply.header('X-Content-Type-Options','nosniff').header('Referrer-Policy','same-origin').header('X-Frame-Options','DENY').header('Permissions-Policy','camera=(self), geolocation=(), microphone=()');
  if(request.url.startsWith('/api/'))reply.header('Cache-Control',reply.getHeader('Cache-Control')??'no-store');
  else reply.header('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
  return payload;
 });
 app.get('/healthz',async()=>({ok:true}));
 app.get('/readyz',async()=>{config.store.db.prepare('SELECT 1').get();return {ok:true};});
 // Address lookup for restaurants, via OpenStreetMap Nominatim (one request per search, as its usage policy asks).
 app.get('/api/v1/places',{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async(request,reply)=>{
  auth(request);const q=z.string().trim().min(3).max(200).parse((request.query as {q?:string}).q);
  if(!config.placesUrl){chosen.add(request);reply.status(503);return failed('ADDRESS_LOOKUP_OFF');}
  const url=new URL(config.placesUrl);url.searchParams.set('q',q);url.searchParams.set('format','jsonv2');url.searchParams.set('limit','5');url.searchParams.set('addressdetails','0');
  try{
   const response=await fetch(url,{headers:{'User-Agent':'Splitfairy (self-hosted trip planner)','Accept-Language':'en'},signal:AbortSignal.timeout(8000)});
   if(!response.ok)throw new Error(String(response.status));
   const rows=z.array(z.object({name:z.string().optional().default(''),display_name:z.string(),lat:z.string().optional(),lon:z.string().optional()}).loose()).parse(await response.json());
   // Nominatim repeats the place's name at the start of the address; keep the address itself.
   return rows.slice(0,5).map(r=>{const name=r.name||r.display_name.split(',')[0];const address=r.display_name.startsWith(`${name}, `)?r.display_name.slice(name.length+2):r.display_name;return {name,address};});
  }catch{reply.status(502);return failed('ADDRESS_LOOKUP_FAILED');}
 });
 /** Today's exchange rate, offered beside a typed one. Nothing about the trip or the person goes out. */
 const rateOf=config.ratesUrl?rateSource(config.ratesUrl):undefined;
 app.get('/api/v1/rates',{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async(request,reply)=>{
  auth(request);const {from,to}=ratePair.parse(request.query);
  if(!rateOf){chosen.add(request);reply.status(503);return failed('RATE_LOOKUP_OFF');}
  try{return await rateOf(from,to);}catch{reply.status(502);return failed('RATE_LOOKUP_FAILED');}
 });
 app.get('/api/v1/me/tokens',async request=>config.store.listAccessTokens(sessionUser(request)));
 app.post('/api/v1/me/tokens',{config:{rateLimit:{max:20,timeWindow:'1 hour'}}},async(request,reply)=>{
  const user=sessionUser(request),{name}=z.object({name:z.string().trim().min(1).max(80)}).parse(request.body);
  reply.status(201);return config.store.createAccessToken(user,name);
 });
 app.delete('/api/v1/me/tokens/:id',async request=>{config.store.revokeAccessToken(sessionUser(request),(request.params as {id:string}).id);return {ok:true};});
 // Links to one's own Wise transactions: browser session only, and never under /trips, whose data every member shares.
 app.get('/api/v1/me/wise-links',async(request,reply)=>{const user=sessionUser(request);await answers.enter(request,reply,listSize(config.store,user));return listLinks(config.store,user);});
 app.post('/api/v1/me/wise-links',{bodyLimit:2048,config:{parts:UPLOAD_PARTS}},async(request,reply)=>{
  const user=sessionUser(request),link=readLink(request.body);
  // Checking the expense reads the whole trip, so this takes the same share of memory as an answer with the trip.
  config.store.role(user,link.tripId);await answers.enter(request,reply,config.store.answerSize(link.tripId));
  const saved=saveLink(config.store,user,link);reply.status(201);return saved;
 });
 app.delete('/api/v1/me/wise-links/:id',async request=>{removeLink(config.store,sessionUser(request),(request.params as {id:string}).id);return {ok:true};});
 /*
  * Fetching one's own transactions with a key of one's own (decision 020). For now only the administrator of this
  * installation may: a sign-in link from the administrator would otherwise open other people's bank data.
  */
 let keys:WiseKeys|undefined;
 app.addHook('onClose',async()=>keys?.close());
 const wise=wiseReader(config.wiseFetch),mayCheck=tries(10),mayFetch=tries(10),removals=new Map<string,number>(),fetching=new Set<string>(),mayUseKey=(user:User)=>!!keys&&user.email.toLowerCase()===adminEmail;
 const keyUser=(request:FastifyRequest)=>{const user=sessionUser(request);if(!keys||!mayUseKey(user))throw new KeyError('KEY_OFF');return {user,keys};};
 const keyState=(user:User)=>mayUseKey(user)?{available:true,savedOn:keys!.savedOn(user.id)}:{available:false,savedOn:null};
 app.get('/api/v1/me/wise-key',async request=>keyState(sessionUser(request)));
 app.put('/api/v1/me/wise-key',{bodyLimit:5120},async request=>{
  const {user,keys}=keyUser(request),body=z.strictObject({key:z.string(),readOnly:z.boolean()}).safeParse(request.body);
  if(!body.success||!keyShape.test(body.data.key))throw new KeyError('KEY_SHAPE');
  if(!body.data.readOnly)throw new KeyError('KEY_READ_ONLY');
  mayCheck(user.id);
  // The old key stays until the new one has worked. A key removed meanwhile, perhaps on another device, stays removed.
  const removed=removals.get(user.id),profile=await wise.check(body.data.key);
  sessionUser(request);if(removals.get(user.id)!==removed)throw new KeyError('KEY_MISSING');
  keys.save(user.id,{key:body.data.key,profile},localDay(config.timeZone));return keyState(user);
 });
 app.delete('/api/v1/me/wise-key',async request=>{const {user,keys}=keyUser(request);keys.remove(user.id);removals.set(user.id,(removals.get(user.id)??0)+1);return keyState(user);});
 app.post('/api/v1/me/wise-rows',{bodyLimit:2048},async request=>{
  const {user,keys}=keyUser(request),{tripId}=z.strictObject({tripId:z.string().min(1).max(100)}).parse(request.body);
  // Only the two days are read, not the trip, which could be large.
  const trip=config.store.tripDays(user,tripId),day=(iso:string,days:number)=>new Date(Date.parse(iso)+days*86_400_000).toISOString().slice(0,10);
  const from=day(trip.start,-14),to=day(trip.end,14);
  const {key,profile}=keys.open(user.id);
  if(fetching.has(user.id))throw new KeyError('KEY_BUSY',{minutes:1});
  mayFetch(user.id);fetching.add(user.id);
  try{return await wise.rows(key,profile,from,to);}finally{fetching.delete(user.id);}
 });
 const signupOpen=()=>{const v=config.store.setting('signup_open');return v===null?!!config.signupOpen:v==='true';};
 // Public: the sign-in screen says whether new people can sign up.
 app.get('/api/v1/config',async()=>({signupOpen:signupOpen()}));
 // Public: the crash screen also appears before sign-in. Only a known error class is logged, never who or where
 // (docs/security/privacy.md); app.log, not request.log, so the line carries no request ID either.
 app.post('/api/v1/crash',{bodyLimit:128,config:{rateLimit:{max:10,timeWindow:'15 minutes'}}},async(request,reply)=>{
  const {error}=z.strictObject({error:z.string()}).parse(request.body);
  app.log.warn({event:'client_crash',error:crashClass(error)},'crash screen shown');
  return reply.status(204).send();
 });
 app.get('/api/v1/admin/usage',async request=>{
  if(!sessionUser(request).admin)throw new AccessError();
  return usageTotals(config.store.db);
 });
 app.get('/api/v1/admin/settings',async request=>{if(!sessionUser(request).admin)throw new AccessError();return {signupOpen:signupOpen()};});
 app.put('/api/v1/admin/settings',async request=>{
  if(!sessionUser(request).admin)throw new AccessError();
  const body=z.object({signupOpen:z.boolean()}).parse(request.body);config.store.setSetting('signup_open',String(body.signupOpen));return {signupOpen:signupOpen()};
 });
 app.get('/api/v1/me',async(request)=>{try{return auth(request);}catch{return null;}});
 /** Tells apart the browsers that asked for a code (see Store.takeCode). A random value for an hour, not a session. */
 const browserOf=(request:FastifyRequest)=>{const value=request.cookies.splitfairy_browser;return value?sha(value):undefined;};
 /** Sign-in emails on their way. A stop waits for them, as it does for requests. */
 const signInMails=new Set<Promise<void>>();
 app.addHook('onClose',async()=>{await Promise.all(signInMails);});
 app.post('/api/v1/auth/request',{config:{rateLimit:{max:5*(config.authRateLimitFactor??1),timeWindow:'15 minutes'}}},async(request,reply)=>{
  const {email}=z.object({email:emailSchema}).parse(request.body);
  const browser=request.cookies.splitfairy_browser?.match(/^[\w-]{43}$/)?.[0]??randomBytes(32).toString('base64url');
  reply.setCookie('splitfairy_browser',browser,{httpOnly:true,sameSite:'strict',secure,path:'/api/v1/auth',maxAge:3600});
  // Same response whether or not the address may sign in, whether or not the budget is spent, and without waiting for
  // the mail server: how long it takes, or that it fails, would tell a stranger that the address has access.
  if(config.store.canLogin(email,adminEmail,signupOpen())&&config.store.authBudget(email,'request')){
   const code=String(randomInt(0,1_000_000)).padStart(6,'0');
   // 30 minutes: some mail providers deliver slowly; attempts per code and per hour stay limited.
   config.store.issueCode(email,codeHash(config.secret,email,code),Date.now()+30*60_000,sha(browser));
   const mail=signInEmail(code,config.store.userByEmail(email)?.language);
   const sending:Promise<void>=config.sendMail(email,mail.subject,mail.text,mail.html)
    .catch(()=>app.log.error('sign-in email failed')).finally(()=>signInMails.delete(sending));
   signInMails.add(sending);
  }
  return {ok:true};
 });
 /** Signs someone in: creates the account on first sign-in (named after the address until they choose), then a 30-day session. */
 function startSession(email:string,reply:any,name?:string){
  let user=config.store.userByEmail(email);const isNew=!user;
  if(!user){const local=email.split('@')[0].replace(/[._-]+/g,' ').trim();user={id:randomUUID(),email,name:name||local.replace(/\b\w/g,c=>c.toUpperCase())||'Traveller',admin:email===adminEmail};config.store.registerUser(user);}
  const token=randomBytes(32).toString('base64url');
  config.store.db.prepare('INSERT INTO sessions(token_hash,user_id,expires) VALUES(?,?,?)').run(sha(token),user.id,Date.now()+30*86400_000);
  reply.setCookie('splitfairy_session',token,{httpOnly:true,sameSite:'strict',secure,path:'/',maxAge:30*86400});
  return {...user,isNew};
 }
 app.post('/api/v1/auth/verify',{config:{rateLimit:{max:10*(config.authRateLimitFactor??1),timeWindow:'15 minutes'}}},async(request,reply)=>{
  const input=codeSchema.parse(request.body);
  const result=config.store.takeCode(input.email,codeHash(config.secret,input.email,input.code),browserOf(request));
  if(result!=='right'){reply.status(401);return failed(result==='locked'?'SIGN_IN_LOCKED':'SIGN_IN_CODE_INVALID');}
  if(!config.store.canLogin(input.email,adminEmail,signupOpen())){reply.status(401);return failed('SIGN_IN_NOT_ALLOWED');}
  return startSession(input.email,reply,input.name);
 });
 // Admin sign-in links: "/login#<token>". The token sits after the "#", so link previews in chat apps never
 // send it to the server; the page asks first and only a POST uses the link up. One link per address, single use.
 const MAGIC_TTL={'1h':3_600_000,'24h':86_400_000,'7d':7*86_400_000} as const;
 app.post('/api/v1/admin/magic-links',{config:{rateLimit:{max:30,timeWindow:'1 hour'}}},async(request,reply)=>{
  const admin=sessionUser(request);if(!admin.admin)throw new AccessError();
  const body=z.object({email:emailSchema,valid:z.enum(['1h','24h','7d']).default('24h')}).parse(request.body);
  if(!config.store.canLogin(body.email,adminEmail,signupOpen()))throw new InputError('SIGN_IN_LINK_ADDRESS');
  const token=randomBytes(32).toString('base64url'),expires=Date.now()+MAGIC_TTL[body.valid];
  config.store.db.prepare('INSERT INTO magic_links(email,token_hash,expires,created_by) VALUES(?,?,?,?) ON CONFLICT(email) DO UPDATE SET token_hash=excluded.token_hash,expires=excluded.expires,created_by=excluded.created_by').run(body.email,sha(token),expires,admin.id);
  reply.status(201);return {url:`${origin.replace(/\/$/,'')}/login#${token}`,email:body.email,expires:new Date(expires).toISOString()};
 });
 const magicRow=(token:string)=>config.store.db.prepare('SELECT email,expires FROM magic_links WHERE token_hash=?').get(sha(token)) as {email:string;expires:number}|undefined;
 const magicToken=z.object({token:z.string().regex(/^[A-Za-z0-9_-]{43}$/)});
 // Who the link is for, without using it up (the page shows "Continue as …").
 app.post('/api/v1/auth/magic/peek',{config:{rateLimit:{max:30*(config.authRateLimitFactor??1),timeWindow:'15 minutes'}}},async(request,reply)=>{
  const {token}=magicToken.parse(request.body),row=magicRow(token);
  if(!row||row.expires<Date.now()){reply.status(401);return failed('SIGN_IN_LINK_USED');}
  return {email:row.email};
 });
 app.post('/api/v1/auth/magic',{config:{rateLimit:{max:30*(config.authRateLimitFactor??1),timeWindow:'15 minutes'}}},async(request,reply)=>{
  const {token}=magicToken.parse(request.body),row=magicRow(token);
  if(!row||row.expires<Date.now()){reply.status(401);return failed('SIGN_IN_LINK_USED');}
  config.store.db.prepare('DELETE FROM magic_links WHERE email=?').run(row.email);
  // Access may have changed since the link was made.
  if(!config.store.canLogin(row.email,adminEmail,signupOpen())){reply.status(401);return failed('SIGN_IN_NOT_ALLOWED');}
  return startSession(row.email,reply);
 });
 app.put('/api/v1/me',async(request)=>{const user=auth(request),{name,language}=z.object({name:z.string().trim().min(1).max(80),language:z.enum(LANGUAGES).nullish()}).parse(request.body);config.store.renameUser(user.id,name);if(language!==undefined)config.store.setLanguage(user.id,language);return config.store.userById(user.id);});
 app.post('/api/v1/auth/logout',async(request,reply)=>{const token=request.cookies.splitfairy_session;if(token)config.store.db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(token));reply.clearCookie('splitfairy_session',{path:'/'});return {ok:true};});
 app.get('/api/v1/trips',async(request)=>Array.from(config.store.tripsOf(auth(request)),t=>{const status=settleStatus(t,localDay(config.timeZone));return {id:t.id,currency:t.currency,name:t.name,start:t.start,end:t.end,archived:t.archived,theme:t.theme??'classic',cover:tripPicture(t)?.id??null,settle:{valid:status.valid,open:status.open,overdueDays:status.overdueDays}};}));
 app.post('/api/v1/trips',async(request,reply)=>{const body=z.object({name:z.string().trim().min(1).max(160),start:z.iso.date(),end:z.iso.date(),theme:z.enum(TRIP_THEMES).default('classic'),currency:z.enum(CURRENCIES).default('EUR')}).parse(request.body);const trip=config.store.createTrip(auth(request),body.name,body.start,body.end,body.theme,signupOpen(),body.currency);reply.status(201);return trip;});
 // Live updates while the app is open: a tiny event whenever the trip changes; the app then fetches it.
 // Everybody may have the app open many times, but not take all the connections there are.
 const live=openRoom(person,{each:20,total:800,queue:0,limited:false});
 const streams=new Set<ServerResponse>();let ending=false;
 // They never end by themselves, so a stop would wait for every open app. The app connects again if a server is back soon, and asks every 15 seconds in any case.
 app.addHook('preClose',async()=>{ending=true;for(const stream of streams)stream.end();});
 app.get('/api/v1/trips/:tripId/events',{config:{small:true}},async(request,reply)=>{
  const user=auth(request),id=(request.params as any).tripId;config.store.role(user,id);
  await live.enter(request,reply,1);
  reply.hijack();
  reply.raw.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache, no-transform','connection':'keep-alive','x-accel-buffering':'no'});
  reply.raw.write('retry: 3000\n\n');
  const send=(line:string)=>{
   try{config.store.role(auth(request),id);}
   catch{reply.raw.end();return;}
   reply.raw.write(line);
  };
  const off=config.store.onTripChange(tripId=>{if(tripId===id)send(`data: ${JSON.stringify({trip:id})}\n\n`);});
  const ping=setInterval(()=>send(': ping\n\n'),25_000);
  streams.add(reply.raw);if(ending)reply.raw.end();
  reply.raw.on('close',()=>{off();clearInterval(ping);streams.delete(reply.raw);});
 });
 app.get('/api/v1/invites',async request=>config.store.invitations(auth(request)));
 for(const action of ['accept','decline'] as const){
  app.post(`/api/v1/invites/:id/${action}`,async request=>{
   config.store.respondToInvite(auth(request),(request.params as {id:string}).id,action);
   return {ok:true};
  });
 }
 app.get('/api/v1/trips/:tripId',async(request)=>{const user=auth(request),id=(request.params as any).tripId;return {trip:visibleTrip(config.store.getTrip(user,id),user),role:config.store.role(user,id),members:config.store.members(user,id)};});
 app.post('/api/v1/trips/:tripId/invites',async(request)=>{const user=auth(request),id=(request.params as any).tripId,body=inviteSchema.parse(request.body);config.store.addMember(user,id,body.email,body.role);const mail=inviteEmail({inviter:user.name,tripName:config.store.getTrip(user,id).name,url:origin,language:config.store.userByEmail(body.email)?.language});
  try{await config.sendMail(body.email,mail.subject,mail.text,mail.html);}catch(error){config.store.inviteNotSent(user.id,id,body.email);throw error;}
  return {ok:true};});
 const hasSpace=storageRoom(config.dataDir,config.backupDir??join(config.dataDir,'backups'),config.freeSpace);
 /** Before the body is read. Everything but uploads goes on, so that a full disk does not stop the trip. */
 const checkSpace=async(request:FastifyRequest)=>{
  if(await hasSpace(Number(request.headers['content-length']??LARGEST)))return;
  app.log.error({event:'storage_low'},'upload refused: too little free space');
  throw Object.assign(new CodedError('STORAGE_FULL'),{statusCode:507,expose:true});
 };
 const room=uploadRoom(person),upload={bodyLimit:LARGEST,onRequest:[room.enter,checkSpace],config:{parts:UPLOAD_PARTS,small:true}};
 const shipped=shippedApp(config.dist,()=>app.log.warn('source map not usable'));
 registerFeedback(app,{store:config.store,sessionUser,room,hasSpace,shipped});
 registerMonitoring(app,{store:config.store,sessionUser,shipped,backup:config.backup,timer:config.startWorker!==false});
 // A receipt of 500 items, each with its own split between 100 people, takes about 7 MB.
 app.post('/api/v1/trips/:tripId/commands',{bodyLimit:LARGEST,onRequest:room.enterLarge,config:{parts:COMMAND_PARTS}},room.hold(async(request)=>{
  const user=auth(request),id=(request.params as any).tripId,command=commandSchema.parse(request.body);
  const trip=config.store.mutate(user,id,command);
  if((command.entity==='stay'||command.entity==='event')&&command.action==='delete')await pruneStored(id);
  return {trip:visibleTrip(trip,user),role:config.store.role(user,id),members:config.store.members(user,id)};
 }));
 app.get('/api/v1/trips/:tripId/expenses/:expenseId/revisions',async request=>{
  const {tripId,expenseId}=request.params as {tripId:string;expenseId:string};
  return config.store.expenseRevisions(auth(request),tripId,expenseId);
 });
 app.get('/api/v1/trips/:tripId/settlement',async(request)=>{
  const trip=config.store.getTrip(auth(request),(request.params as any).tripId);
  const status=settleStatus(trip,localDay(config.timeZone));
  if(!status.valid)throw new InputError('BALANCES_REVIEW');
  return {currency:trip.currency,balances:status.balances,transfers:status.transfers,optimal:status.optimal};
 });
 app.post('/api/v1/trips/:tripId/receipts',upload,room.hold(async(request,reply)=>{
  const user=auth(request),tripId=(request.params as any).tripId;if(config.store.getTrip(user,tripId).archived)throw new InputError('TRIP_ARCHIVED');
  // `more`: further photos of the same long receipt, top to bottom.
  const {image,more,uploadId}=z.object({image:z.string().max(15_000_000),more:z.array(z.string().max(15_000_000)).max(MAX_RECEIPT_PAGES-1).default([]),uploadId:uploadIdSchema}).parse(request.body);
  const images=[image,...more],id=uploadId??randomUUID();
  // Each photo is let go when it has been read, not only when all of them have.
  request.body=undefined;const take=(i:number)=>{const photo=images[i];images[i]='';return photo;};
  return publishPages(config.dataDir,tripId,id,1,images.map((_,i)=>()=>normalizePage(take(i))),()=>{
   config.store.writeRole(auth(request),tripId);
   const trip=config.store.getTrip(user,tripId);if(trip.archived)throw new InputError('TRIP_ARCHIVED');
   if(trip.receipts.some(r=>r.id===id)||config.store.db.prepare('SELECT 1 FROM receipt_sources WHERE trip_id=? AND source_id=?').get(tripId,id))throw new ConflictError('UPLOAD_REUSED');
   const receipt:Receipt={id,status:'queued',items:[],total:null,merchant:'',date:'',error:null,version:1,authorId:user.id,...(images.length>1?{pages:images.length}:{})};
   trip.receipts.push(receipt);trip.version++;
   config.store.saveTrip(trip);
   recordUsage(config.store.db,'receipt');
   config.store.notifyChange(tripId);reply.status(201);return receipt;
  },async staged=>{
   const prior=config.store.getTrip(user,tripId).receipts.find(r=>r.id===id);if(!prior)return;
   if(prior.authorId!==user.id||(prior.pages??1)!==staged.length)throw new ConflictError('UPLOAD_REUSED');
   for(const [i,page] of staged.entries())await heavy(async()=>{const saved=receiptPage(config.dataDir,tripId,id,i+1);
    // An earlier version may have written the same pixels as another file.
    if(!(await readFile(page)).equals(await readFile(saved))&&!await samePicture(page,saved))throw new ConflictError('UPLOAD_REUSED');});
   config.store.writeRole(auth(request),tripId);
   return prior;
  });
 }));
 /** Sends a stored file piece by piece, so that a slow reader does not keep all of it in memory. */
 const sendStored=async(request:FastifyRequest,reply:FastifyReply,path:string)=>{
  const file=await open(path);
  try{
   const {size}=await file.stat();config.store.role(auth(request),(request.params as {tripId:string}).tripId);
   return reply.header('Content-Length',size).header('Cache-Control','no-store').send(file.createReadStream());
  }catch(error){await file.close();throw error;}
 };
 const photoFolder=(tripId:string)=>join(config.dataDir,'photos',tripId);
 /** Removes the stored photos and documents that are no longer on the trip, after something was deleted. */
 const pruneStored=async(tripId:string)=>{
  const kept=()=>{const row=config.store.db.prepare('SELECT data FROM trips WHERE id=?').get(tripId),trip:Partial<Trip>=row?JSON.parse(String(row.data)):{};return new Set([...trip.photos??[],...trip.files??[]].map(entry=>entry.id));};
  for(const folder of [photoFolder(tripId),fileFolder(tripId)])await removeUnlinked(folder,kept);
 };
 app.post('/api/v1/trips/:tripId/photos',upload,room.hold(async(request,reply)=>{
  const user=auth(request),tripId=(request.params as any).tripId;
  // A photo belongs to a stay or to a plan (for example the dish of a dinner).
  const body=z.object({image:z.string().max(15_000_000),stayId:z.string().min(1).max(80).optional(),eventId:z.string().min(1).max(80).optional(),uploadId:uploadIdSchema}).refine(b=>!!b.stayId!==!!b.eventId,{message:ERRORS.PHOTO_TARGET}).parse(request.body);
  const trip=config.store.getTrip(user,tripId);if(trip.archived)throw new InputError('TRIP_ARCHIVED');
  if(body.stayId&&!(trip.stays??[]).some(s=>s.id===body.stayId))throw new InputError('STAY_NOT_FOUND');
  if(body.eventId&&!trip.events.some(e=>e.id===body.eventId))throw new InputError('PLAN_NOT_FOUND');
  if(body.uploadId){const prior=(trip.photos??[]).find(p=>p.id.toLowerCase()===body.uploadId);if(prior)return prior;}
  const {image,thumb}=await heavy(()=>normalizePhoto(body.image));
  const id=body.uploadId??randomUUID();
  return publishFiles(config.dataDir,tripId,photoFolder(tripId),{[`${id}.jpg`]:image,[`${id}-thumb.jpg`]:thumb},place=>{
   // The same upload may have been sent twice at once.
   if(!config.store.getTrip(user,tripId).photos?.some(p=>p.id.toLowerCase()===id))place();
   const photo=config.store.addPhoto(user,tripId,id,{stayId:body.stayId,eventId:body.eventId});reply.status(201);return photo;
  });
 }));
 app.get('/api/v1/trips/:tripId/photos/:photoId',{config:{small:true}},async(request,reply)=>{
  const user=auth(request),{tripId,photoId}=request.params as {tripId:string;photoId:string},trip=config.store.getTrip(user,tripId);
  if(!(trip.photos??[]).some(p=>p.id===photoId))throw new AccessError();
  const size=(request.query as {size?:string}).size==='thumb'?'-thumb':'';
  return sendStored(request,reply.header('Content-Type','image/jpeg'),join(photoFolder(tripId),`${photoId}${size}.jpg`));
 });
 app.delete('/api/v1/trips/:tripId/photos/:photoId',async(request)=>{
  const user=auth(request),{tripId,photoId}=request.params as {tripId:string;photoId:string};
  const trip=config.store.removePhoto(user,tripId,photoId);await pruneStored(tripId);
  return {trip:visibleTrip(trip,user),role:config.store.role(user,tripId)};
 });
 app.put('/api/v1/trips/:tripId/picture',async(request)=>{
  const user=auth(request),{tripId}=request.params as {tripId:string},{photoId}=z.object({photoId:z.string().min(1).max(100)}).parse(request.body);
  return {trip:visibleTrip(config.store.choosePicture(user,tripId,photoId),user),role:config.store.role(user,tripId)};
 });
 // Documents on a stay (booking confirmations and the like). The type comes from the file's content, never its name.
 const fileFolder=(tripId:string)=>join(config.dataDir,'files',tripId);
 /** Half an emoji cannot be written into a header. Names stored by v0.24.0 and earlier may end in one. */
 const whole=(name:string)=>name.replace(/\p{Surrogate}/gu,'\ufffd');
 const sniff=(data:Buffer):string|null=>{
  if(data.subarray(0,5).toString('latin1')==='%PDF-')return 'application/pdf';
  if(data.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])))return 'image/png';
  if(data[0]===0xff&&data[1]===0xd8&&data[2]===0xff)return 'image/jpeg';
  if(data.subarray(0,4).toString('latin1')==='RIFF'&&data.subarray(8,12).toString('latin1')==='WEBP')return 'image/webp';
  if(!data.includes(0)){try{new TextDecoder('utf-8',{fatal:true}).decode(data);return 'text/plain; charset=utf-8';}catch{/* not text */}}
  return null;
 };
 app.post('/api/v1/trips/:tripId/files',upload,room.hold(async(request,reply)=>{
  const user=auth(request),tripId=(request.params as any).tripId;
  const body=z.object({stayId:z.string().min(1).max(80),name:z.string().min(1).max(200),data:z.string().max(14_000_000),uploadId:uploadIdSchema}).parse(request.body);
  const trip=config.store.getTrip(user,tripId);if(trip.archived)throw new InputError('TRIP_ARCHIVED');
  if(!(trip.stays??[]).some(s=>s.id===body.stayId))throw new InputError('STAY_NOT_FOUND');
  // As for photos: sent again after a lost answer, it is the same file.
  if(body.uploadId){const prior=(trip.files??[]).find(f=>f.id.toLowerCase()===body.uploadId);if(prior)return prior;}
  const data=Buffer.from(body.data,'base64');if(!data.length||data.length>10_000_000)throw new InputError('FILE_TOO_LARGE');
  const mime=sniff(data);if(!mime)throw new InputError('FILE_TYPE');
  const name=Array.from(whole(body.name).replace(/^.*[\\/]/,'').replace(/[\u0000-\u001f\u007f"]/g,'').trim()).slice(0,120).join('')||'file';
  const id=body.uploadId??randomUUID();
  return publishFiles(config.dataDir,tripId,fileFolder(tripId),{[id]:data},place=>{
   // The same upload may have been sent twice at once.
   if(!config.store.getTrip(user,tripId).files?.some(f=>f.id.toLowerCase()===id))place();
   const file=config.store.addFile(user,tripId,{id,stayId:body.stayId,name,mime,size:data.length});reply.status(201);return file;
  });
 }));
 app.get('/api/v1/trips/:tripId/files/:fileId',{config:{small:true}},async(request,reply)=>{
  const user=auth(request),{tripId,fileId}=request.params as {tripId:string;fileId:string};
  const file=(config.store.getTrip(user,tripId).files??[]).find(f=>f.id===fileId);if(!file)throw new AccessError();
  // Always a download, never rendered inside the app's origin.
  reply.header('Content-Type',file.mime).header('Content-Disposition',`attachment; filename="${file.name.replace(/[^\x20-\x7e]/g,'_')}"; filename*=UTF-8''${encodeURIComponent(whole(file.name))}`);
  return sendStored(request,reply,join(fileFolder(tripId),file.id));
 });
 app.delete('/api/v1/trips/:tripId/files/:fileId',async(request)=>{
  const user=auth(request),{tripId,fileId}=request.params as {tripId:string;fileId:string};
  const trip=config.store.removeFile(user,tripId,fileId);await pruneStored(tripId);
  return {trip:visibleTrip(trip,user),role:config.store.role(user,tripId)};
 });
 app.delete('/api/v1/trips/:tripId',async(request)=>{
  const user=auth(request),id=(request.params as any).tripId;config.store.deleteTrip(user,id);
  await rm(join(config.dataDir,'receipts',id),{recursive:true,force:true});await rm(join(config.dataDir,'photos',id),{recursive:true,force:true});await rm(join(config.dataDir,'files',id),{recursive:true,force:true});return {ok:true};
 });
 const memberParams=(request:any)=>({user:auth(request),id:request.params.tripId as string,email:emailSchema.parse(request.params.email)});
 app.delete('/api/v1/trips/:tripId/members/:email',async(request)=>{const {user,id,email}=memberParams(request);config.store.removeMember(user,id,email);return {members:config.store.members(user,id)};});
 app.put('/api/v1/trips/:tripId/members/:email',async(request)=>{const {user,id,email}=memberParams(request);config.store.setRole(user,id,email,z.object({role:z.enum(ROLES)}).parse(request.body).role);return {members:config.store.members(user,id)};});
 // Photos uploaded as separate receipts that belong to one long receipt: their photos become pages of the first, read again together.
 app.post('/api/v1/trips/:tripId/receipts/merge',async(request)=>{
  const user=auth(request),tripId=(request.params as any).tripId;
  const {ids}=z.object({ids:z.array(z.uuid()).min(2).max(MAX_RECEIPT_PAGES)}).parse(request.body);
  const plan=config.store.receiptsToMerge(user,tripId,ids);
  await retireSources(config.store,config.dataDir,tripId);
  const total=plan.reduce((n,r)=>n+r.pages,0);if(total>MAX_RECEIPT_PAGES)throw new InputError('RECEIPT_PAGES_LIMIT',{max:MAX_RECEIPT_PAGES});
  const copies:(()=>Promise<Buffer>)[]=[];
  for(const source of plan){
   for(let p=1;p<=source.pages;p++){
    const page=receiptPage(config.dataDir,tripId,source.id,p);
    if(!(await stat(page)).size)throw new InputError('RECEIPT_PAGE_MISSING');
    if(source!==plan[0])copies.push(()=>readFile(page).catch(()=>{throw new ConflictError('RECEIPT_PAGES_CHANGED');}));
   }
  }
  const trip=await publishPages(config.dataDir,tripId,plan[0].id,plan[0].pages+1,copies,()=>{
   config.store.writeRole(auth(request),tripId);
   return config.store.mergeReceipts(user,tripId,plan,total);
  });
  await retireSources(config.store,config.dataDir,tripId).catch(()=>app.log.warn('Receipt cleanup pending'));
  config.store.role(auth(request),tripId);
  return {trip:visibleTrip(trip,user),role:config.store.role(user,tripId)};
 });
 app.post('/api/v1/trips/:tripId/receipts/:receiptId/:action',async(request)=>{
  const user=auth(request),{tripId,receiptId,action}=request.params as {tripId:string;receiptId:string;action:string};
  if(action!=='retry'&&action!=='manual'&&action!=='dismiss')throw Object.assign(new CodedError('NOT_FOUND'),{statusCode:404});
  return {trip:visibleTrip(config.store.updateReceipt(user,tripId,receiptId,action),user),role:config.store.role(user,tripId)};
 });
 app.get('/api/v1/trips/:tripId/receipts/:receiptId/image',{config:{small:true}},async(request,reply)=>{
  const user=auth(request),{tripId,receiptId}=request.params as any,trip=config.store.getTrip(user,tripId);
  const receipt=trip.receipts.find(r=>r.id===receiptId);if(!receipt)throw new AccessError();
  const page=Math.trunc(Number((request.query as any)?.page??1));if(!(page>=1&&page<=(receipt.pages??1)))throw new InputError('RECEIPT_PAGE_UNKNOWN');
  return sendStored(request,reply.header('Content-Type','image/jpeg'),receiptPage(config.dataDir,tripId,receiptId,page));
 });
 await recoverPages(config.store,config.dataDir);
 config.store.reconcileAdmin(adminEmail);
 const administrator=config.store.userByEmail(adminEmail);
 keys=WiseKeys.start(config.dataDir,config.wiseKeySecret,administrator?[administrator.id]:[],error=>app.log.warn({reason:errorCode(error)},'an optional file cannot be used, and its feature is off'));
 const expireUsage=()=>{
  try{pruneUsage(config.store.db);}
  catch{app.log.warn('usage counter cleanup failed');}
 };
 expireUsage();
 const expireFeedback=()=>{try{pruneFeedback(config.store);}catch{app.log.warn('feedback cleanup failed');}};
 expireFeedback();
 if(config.startWorker!==false){resetInterruptedReceipts(config.store);let working=false;const timer=setInterval(async()=>{if(working)return;working=true;try{const job=claimReceipt(config.store);if(job)await processReceipt(config.store,config.dataDir,config.ollamaUrl,config.ollamaModel??'gemma4:26b-mlx',job);}catch(error){app.log.error('receipt processing failed');}finally{working=false;}},5000);timer.unref();app.addHook('onClose',async()=>clearInterval(timer));}
 registerMcp(app,origin,openRoom(person,{each:2_000_000,total:16_000_000,queue:16,least:500_000}).enter);
 // Every hour: weekly settle-up reminders after a trip ended (sent in the daytime, once a week per family), and a mail about new feedback.
 if(config.startWorker!==false){
  const remind=()=>sendSettleReminders(config.store,config.sendMail,origin,{timeZone:config.timeZone}).then(sent=>{for(const s of sent)app.log.info({recipients:s.to.length},'settle reminder sent');}).catch(error=>app.log.error('settle reminders failed'));
  const announce=()=>announceFeedback(config.store,config.sendMail,origin,adminEmail).then(count=>{if(count)app.log.info({count},'feedback mail sent');}).catch(()=>app.log.error('feedback mail failed'));
  const first=setTimeout(()=>{void remind();void announce();},60_000),hourly=setInterval(()=>{expireUsage();expireFeedback();void remind();void announce();},3_600_000);first.unref();hourly.unref();
  app.addHook('onClose',async()=>{clearTimeout(first);clearInterval(hourly);});
 }
 return app;
}
