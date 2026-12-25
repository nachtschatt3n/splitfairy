import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createApp} from '../apps/server/src/app.js';
import {Store} from '../apps/server/src/store.js';
import {api,fileUrl,photoUrl} from '../apps/web/src/api.js';
import {inputCode} from '../packages/domain/src/errors.js';
import {BROWSERS,ERROR_FIELDS,errorTrace,feedbackPaths,feedbackSchema,FEEDBACK_KINDS,isScreen,loggedRoute,newReportNumber,NUMBER_ALPHABET,readTechnical,REPORT_LIMITS,REPORT_NUMBER,reportPatchSchema,
 REQUEST_FIELDS,requestTrace,routeOf,ROUTES,SCREENS,SENT_ALONG,SYSTEMS,TECHNICAL_FIELDS,type FeedbackInput,type Technical} from '../packages/domain/src/reports.js';

const MARK='Zebrafish Lagoon 1234.56 alice@example.invalid';
const EMPTY:Technical={screen:'other',screens:[],requests:[],errors:[],build:null,browser:'other',system:'other',width:null,height:null,ratio:null,installed:null};
const FULL:Technical={screen:'newExpense',screens:['trips','expenses','newExpense'],requests:[{method:'POST',route:'/api/v1/trips/:tripId/commands',status:500,ms:41,id:randomUUID()}],
 errors:[{class:'TypeError',at:['index-Ab_3-x.js:14:2033']}],build:'Ab_3-x',browser:'safari',system:'ios',width:375,height:667,ratio:2,installed:true};

describe('request patterns',()=>{
 let calls:[string,string][];
 beforeEach(()=>{
  calls=[];
  vi.stubGlobal('fetch',async(url:string,init:RequestInit={})=>{calls.push([init.method??'GET',url.replace(/^\/api\/v1/,'')]);return new Response('{}',{status:200});});
  vi.stubGlobal('FileReader',class{result='data:,AAAA';onload=()=>{};readAsDataURL(){queueMicrotask(()=>this.onload());}});
 });
 afterEach(()=>vi.unstubAllGlobals());

 it('has one for every request of api.ts, and none for the links to Wise',async()=>{
  // Every method is called, so one that is added later without a pattern fails here.
  const words:Record<string,unknown[]>={respond:['id','accept'],receiptAction:['id','receipt','retry']};
  for(const [name,call] of Object.entries(api)){
   const before=calls.length;
   await (call as (...args:unknown[])=>Promise<unknown>)(...(words[name]??['a','b','c','d']));
   expect(calls.length,name).toBe(before+1);
   const [method,path]=calls.at(-1)!,pattern=routeOf(method,path);
   if(/wise/i.test(name))expect(pattern,name).toEqual({method:null,route:'other'});
   else expect(ROUTES,`${name}: ${method} ${path}`).toContain(`${pattern.method} ${pattern.route}`);
  }
  await api.respond('id','decline');expect(routeOf(...calls.at(-1)!).route).toBe('/api/v1/invites/:id/decline');
  for(const url of [fileUrl('a','b'),photoUrl('a','b'),photoUrl('a','b',true)])expect(routeOf('GET',url.replace('/api/v1','')).route).toMatch(/^\/api\/v1\/trips\/:tripId\/(files\/:fileId|photos\/:photoId)$/);
 });
 it('uses the patterns of the server, so that a report and a log line match',async()=>{
  const app=await createApp({store:new Store(new DatabaseSync(':memory:')),adminEmail:'admin@example.com',secret:'a very long integration test secret',sendMail:async()=>{},dataDir:join(tmpdir(),'splitfairy-reports-contract'),startWorker:false});
  try{
   expect(ROUTES.filter(entry=>{const [method,url]=entry.split(' ');return !app.hasRoute({method:method as 'GET',url});})).toEqual([]);
   expect(app.hasRoute({method:'GET',url:'/api/v1/me/wise-links'})).toBe(true);
  }finally{await app.close();}
 });
 it('never keeps a part of the address',()=>{
  expect(routeOf(undefined,`/trips/${encodeURIComponent(MARK)}`)).toEqual({method:'GET',route:'/api/v1/trips/:tripId'});
  expect(routeOf('delete','/trips/t/members/alice%40example.invalid')).toEqual({method:'DELETE',route:'/api/v1/trips/:tripId/members/:email'});
  expect(routeOf('GET',`/places?q=${MARK}`)).toEqual({method:'GET',route:'/api/v1/places'});
  expect(routeOf('POST','/trips/t/receipts/merge').route).toBe('/api/v1/trips/:tripId/receipts/merge');
  expect(routeOf('POST','/trips/t/receipts/r/retry').route).toBe('/api/v1/trips/:tripId/receipts/:receiptId/:action');
  for(const [method,path] of [['GET',`/${MARK}`],['PATCH','/me'],['GET','/trips/t/'],['GET',''],['GET','/me/wise-links'],['POST','/me/wise-links'],['DELETE','/me/wise-links/x']])
   expect(routeOf(method,path),path).toEqual({method:null,route:'other'});
 });
 it('covers the paths of feedback',()=>{
  const entries=[['POST',feedbackPaths.send],['DELETE',feedbackPaths.takeBack('s')],['GET',feedbackPaths.list],['GET',feedbackPaths.picture('n')],['PATCH',feedbackPaths.report('n')],['DELETE',feedbackPaths.report('n')]].map(([m,p])=>{const r=routeOf(m,p);return `${r.method} ${r.route}`;});
  expect(entries).toEqual(ROUTES.filter(r=>r.includes('/feedback')));
 });
 it('says nothing about Wise in the log either',()=>{
  expect(loggedRoute('GET','/api/v1/trips/:tripId/settlement')).toEqual({method:'GET',route:'/api/v1/trips/:tripId/settlement'});
  for(const url of ['/api/v1/me/wise-links','/api/v1/me/wise-links/:id',undefined])expect(loggedRoute('POST',url)).toEqual({method:null,route:'other'});
 });
});

describe('the trace',()=>{
 it('keeps the ID only of an answer that has a line in the log',()=>{
  const id=randomUUID();
  expect(requestTrace('GET','/trips/t',500,12.6,id)).toEqual({method:'GET',route:'/api/v1/trips/:tripId',status:500,ms:13,id});
  for(const status of [200,404,499,null])expect(requestTrace('GET','/trips/t',status,1,id)).toMatchObject({status,id:null});
  expect(requestTrace('GET','/trips/t',500,1,MARK).id).toBeNull();
 });
 it('does not tell a saved link to Wise from a read one',()=>{
  expect(requestTrace('POST','/me/wise-links',201,5)).toEqual(requestTrace('GET','/me/wise-links',200,5));
  expect(requestTrace('POST','/me/wise-links',409,5)).toEqual({method:null,route:'other',status:400,ms:5,id:null});
 });
 it('takes an error class and positions, and no message',()=>{
  expect(errorTrace('TypeError',['index-Ab.js:1:2',`at ${MARK}`,'https://example.invalid/assets/index-Ab.js:1:2','wise-Ab.js:1:2','feedback-Ab.js:3:4'])).toEqual({class:'TypeError',at:['index-Ab.js:1:2','feedback-Ab.js:3:4']});
  expect(errorTrace(MARK,[])).toEqual({class:'Other',at:[]});
 });
});

describe('the technical part',()=>{
 it('stays as it is when it is right',()=>{expect(readTechnical(FULL)).toEqual(FULL);expect(readTechnical(JSON.parse(JSON.stringify(FULL)))).toEqual(FULL);});
 it('has one list of fields',()=>{
  expect(TECHNICAL_FIELDS).toEqual(Object.keys(FULL));expect(SENT_ALONG).toEqual(['account',...TECHNICAL_FIELDS]);
  expect(REQUEST_FIELDS).toEqual(Object.keys(FULL.requests[0]));expect(ERROR_FIELDS).toEqual(Object.keys(FULL.errors[0]));
 });
 it.each<[string,unknown]>([['nothing',undefined],['null',null],['a text',MARK],['a number',1],['a list',[MARK]],['an empty object',{}],
  ['wrong types',{screen:1,screens:'today',requests:{length:3},errors:MARK,build:{},browser:['safari'],system:null,width:'375',height:NaN,ratio:Infinity,installed:'yes'}],
  ['broken entries',{screens:[MARK,null,{}],requests:[null,MARK,[]],errors:[1,MARK,[]]}]])('makes an empty one of %s',(_name,value)=>{expect(readTechnical(value)).toEqual(EMPTY);});
 it('drops only what is broken',()=>{expect(readTechnical({...FULL,width:-1,screens:['today',MARK,'plan']})).toEqual({...FULL,width:null,screens:['today','plan']});});
 it('keeps the newest entries and the first positions',()=>{
  const long=<T,>(entry:T)=>Array<T>(5000).fill(entry);
  const read=readTechnical({...FULL,screens:[...long('today'),'plan'],requests:[...long(FULL.requests[0]),{...FULL.requests[0],ms:7}],errors:[...long(FULL.errors[0]),{class:'RangeError',at:Array.from({length:99},(_,i)=>`index-Ab.js:${i}:1`)}]});
  expect(read.screens).toHaveLength(REPORT_LIMITS.screens);expect(read.screens.at(-1)).toBe('plan');
  expect(read.requests).toHaveLength(REPORT_LIMITS.requests);expect(read.requests.at(-1)!.ms).toBe(7);
  expect(read.errors).toHaveLength(REPORT_LIMITS.errors);expect(read.errors.at(-1)).toEqual({class:'RangeError',at:[0,1,2,3,4].map(i=>`index-Ab.js:${i}:1`)});
  expect(JSON.stringify(read).length).toBeLessThan(5000);
 });
 it('lets no text through, in any field',()=>{
  const read=readTechnical({...Object.fromEntries(TECHNICAL_FIELDS.map(name=>[name,MARK])),[MARK]:MARK,message:MARK,
   screens:[MARK],requests:[{method:MARK,route:`/api/v1/trips/${MARK}`,status:500,ms:1,id:MARK,url:MARK}],errors:[{class:MARK,message:MARK,at:[MARK,`${MARK}.js:1:2`]}]});
  expect(JSON.stringify(read)).not.toMatch(/Zebrafish|1234|alice/);
  expect(read.requests).toEqual([{method:null,route:'other',status:500,ms:1,id:null}]);expect(read.errors).toEqual([{class:'Other',at:[]}]);
 });
 it('lets no request to Wise through when the app sends one',()=>{
  const read=readTechnical({...FULL,requests:[{method:'POST',route:'/api/v1/me/wise-links',status:201,ms:1,id:null}]});
  expect(read.requests).toEqual([{method:null,route:'other',status:200,ms:1,id:null}]);
 });
 it('knows its screens, browsers and systems',()=>{
  for(const list of [SCREENS,BROWSERS,SYSTEMS]){expect(new Set(list).size).toBe(list.length);expect(list).toContain('other');}
  expect(SCREENS.join()).not.toMatch(/wise/i);
  expect(isScreen('newExpense')).toBe(true);for(const no of ['toString',MARK,null,1])expect(isScreen(no)).toBe(false);
 });
});

describe('a report',()=>{
 const input:FeedbackInput={submission:randomUUID(),kind:'problem',text:'The total is missing.',technical:FULL};
 const code=(value:unknown)=>{const read=feedbackSchema.safeParse(value);return read.success?null:inputCode(read.error.issues);};
 it('is read with and without a picture',()=>{
  expect(feedbackSchema.parse(input)).toEqual(input);expect(feedbackSchema.parse({...input,picture:null}).picture).toBeNull();expect(feedbackSchema.parse({...input,picture:'AAAA'}).picture).toBe('AAAA');
  expect(feedbackSchema.parse({...input,submission:input.submission.toUpperCase(),text:`  ${input.text}\n`})).toEqual(input);
 });
 it('is never refused because of its technical part',()=>{
  const {technical,...bare}=input;
  for(const value of [bare,{...bare,technical:null},{...bare,technical:MARK},{...bare,technical:{screens:Array(9999).fill(MARK)}}])expect(feedbackSchema.parse(value).technical).toEqual(EMPTY);
 });
 it('is refused with words when the text is missing or too long',()=>{
  const max=REPORT_LIMITS.text;
  expect(code({...input,text:'x'.repeat(max)})).toBeNull();
  expect(code({...input,text:'x'.repeat(max+1)})).toBe('FEEDBACK_TOO_LONG');expect(code({...input,text:' \n '})).toBe('FEEDBACK_EMPTY');
  expect(feedbackSchema.safeParse({...input,text:'x'.repeat(max+1)}).error!.issues[0].message).toContain(max.toLocaleString('en'));
  for(const value of [{...input,kind:'praise'},{...input,submission:'1'},{...input,trip:'t'},{},null])expect(code(value)).toBe('INVALID_INPUT');
 });
 it('fits into the body limit with the largest picture',()=>{
  const picture=Buffer.alloc(REPORT_LIMITS.pictureBytes).toString('base64');
  expect(Buffer.byteLength(JSON.stringify({...input,text:'\u0001'.repeat(REPORT_LIMITS.text),picture}))+5000).toBeLessThan(REPORT_LIMITS.body);
 });
 it('takes nothing but done in a change',()=>{
  expect(reportPatchSchema.parse({done:true})).toEqual({done:true});
  for(const value of [{},{done:1},{done:true,text:'x'}])expect(reportPatchSchema.safeParse(value).success).toBe(false);
 });
 it('gets a number that can be read out',()=>{
  expect(NUMBER_ALPHABET).not.toMatch(/[0OQD1IL2Z5S6G8BUV]/);expect(new Set(NUMBER_ALPHABET).size).toBe(NUMBER_ALPHABET.length);
  const numbers=Array.from({length:2000},newReportNumber);
  for(const number of numbers)expect(number).toMatch(REPORT_NUMBER);
  expect(new Set(numbers).size).toBe(2000);expect(new Set(numbers.join('').replaceAll('SF-',''))).toEqual(new Set(NUMBER_ALPHABET));
  for(const no of ['SF-3479ACE','SF-3479ACEFH','sf-3479acef','SF-0479ACEF','SF-3479ACEF\n'])expect(no).not.toMatch(REPORT_NUMBER);
 });
});

describe('the tables',()=>{
 const add=(db:DatabaseSync,number:string,user='u',submission='s')=>db.prepare('INSERT INTO feedback(number,user_id,submission,kind,text,technical,created) VALUES(?,?,?,?,?,?,?)').run(number,user,submission,FEEDBACK_KINDS[0],'x','{}',1);
 const count=(db:DatabaseSync)=>['feedback','feedback_pictures'].map(table=>(db.prepare(`SELECT count(*) n FROM ${table}`).get() as {n:number}).n);
 it('keep one report for each submission of an account, and the picture goes with its report',()=>{
  const db=new DatabaseSync(':memory:'),store=new Store(db);
  add(db,'A');expect(()=>add(db,'B')).toThrow(/UNIQUE/);expect(()=>add(db,'A','v')).toThrow(/UNIQUE/);add(db,'B','v');
  expect(db.prepare("SELECT done,announced FROM feedback WHERE number='A'").get()).toEqual({done:null,announced:0});
  const picture=db.prepare('INSERT INTO feedback_pictures(number,data) VALUES(?,?)');
  picture.run('A',Buffer.from('a'));picture.run('B',Buffer.from('b'));expect(()=>picture.run('C',Buffer.from('c'))).toThrow(/FOREIGN KEY/);
  db.exec("DELETE FROM feedback WHERE number='A'");expect(count(db)).toEqual([1,1]);
  store.resetForTests();expect(count(db)).toEqual([0,0]);
 });
});
