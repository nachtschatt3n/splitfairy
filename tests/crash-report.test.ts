import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {renderToStaticMarkup} from 'react-dom/server';
import {Store} from '../apps/server/src/store.js';
import {createApp} from '../apps/server/src/app.js';
import {CRASH_FIELDS,CRASH_LIMITS} from '../packages/domain/src/monitoring.js';

const url='/api/v1/crash';
const PRIVATE='Sample trip alice@example.invalid /trips/synthetic-id';

describe('crash endpoint',()=>{
 let app:Awaited<ReturnType<typeof createApp>>,lines:any[];
 const post=(payload:unknown,headers:Record<string,string>={},remoteAddress='192.0.2.1')=>app.inject({method:'POST',url,remoteAddress,headers:{'content-type':'application/json',...headers},payload:typeof payload==='string'?payload:JSON.stringify(payload)});
 beforeEach(async()=>{
  app=await createApp({store:new Store(new DatabaseSync(':memory:')),adminEmail:'admin@example.com',secret:'a very long integration test secret',sendMail:async()=>{},dataDir:join(tmpdir(),'splitfairy-crash-tests'),startWorker:false,logLevel:'trace'});
  // Read the finished JSON lines, so anything a child logger or a serializer adds is seen too.
  lines=[];
  const stream=Object.getOwnPropertySymbols(app.log).find(s=>s.description==='pino.stream');
  expect(stream).toBeDefined();
  (app.log as any)[stream!]={write:(line:string)=>{lines.push(JSON.parse(line));}};
 });
 afterEach(()=>app.close());

 it('accepts a signed-out report and logs exactly one line with only the error class',async()=>{
  const response=await post({error:'TypeError'},{'user-agent':PRIVATE,referer:`https://example.invalid/${PRIVATE}`});
  expect(response.statusCode).toBe(204);expect(response.body).toBe('');
  expect(lines).toEqual([{level:40,time:expect.any(Number),pid:expect.any(Number),hostname:expect.any(String),event:'client_crash',error:'TypeError',msg:'crash screen shown'}]);
 });
 it('checks the class again: anything outside the list is logged as Other',async()=>{
  for(const error of [PRIVATE,'typeerror','TypeError ','constructor','__proto__',''])expect((await post({error})).statusCode).toBe(204);
  expect(lines.map(l=>l.error)).toEqual(Array(6).fill('Other'));
  expect(JSON.stringify(lines)).not.toContain('Sample trip');
 });
 it('refuses every other field and shape without logging anything',async()=>{
  for(const body of [{error:'Error',message:'x'},{error:'Error',stack:'x'},{error:'Error',route:'x'},{error:['TypeError']},{error:null},{},[],null,'"TypeError"'])expect((await post(body)).statusCode,JSON.stringify(body)).toBe(400);
  expect((await post('TypeError',{'content-type':'text/plain'})).statusCode).toBe(400);
  expect(lines).toEqual([]);
 });
 it('refuses a body over 128 bytes',async()=>{
  const sized=(n:number)=>`{"error":"${'x'.repeat(n-12)}"}`;
  expect(sized(128)).toHaveLength(128);
  expect((await post(sized(128))).statusCode).toBe(204);
  expect((await post(sized(129))).statusCode).toBe(413);
  expect(lines).toHaveLength(1);
 });
 it('limits each address to 10 reports in 15 minutes, counting refused ones',async()=>{
  expect((await post({})).statusCode).toBe(400);
  for(let i=0;i<9;i++)expect((await post({error:'Error'})).statusCode).toBe(204);
  expect((await post({error:'Error'})).statusCode).toBe(429);
  expect(lines).toHaveLength(9);
  expect((await post({error:'Error'},{},'192.0.2.2')).statusCode).toBe(204);
 });
 it('refuses a report sent from another site',async()=>{
  expect((await post({error:'Error'},{origin:'https://evil.example',host:'splitfairy.example'})).statusCode).toBe(403);
  expect(lines).toEqual([]);
 });
});

describe('crash reporting in the browser',()=>{
 const ORIGIN='https://trips.example',address='/api/v1/crashes';
 const about={screen:'other',build:null,browser:'other',system:'other'};
 let fetcher:ReturnType<typeof vi.fn>,heard:Record<string,(event:unknown)=>void>;
 // A new page load each time: what was sent already is module state.
 const load=async()=>{vi.resetModules();return {...await import('../apps/web/src/trace.js'),...await import('../apps/web/src/crash.js'),...await import('../apps/web/src/recovery.js')};};
 /** An error with a stack as a browser writes it, and private text wherever there is room for it. */
 const at=(error:object,...places:string[])=>Object.assign(error,{stack:[`Error: ${PRIVATE}`,...places.map(place=>`    at save (${ORIGIN}/assets/${place})`),`    at other (https://elsewhere.example/x.js:1:2)`].join('\n')});
 beforeEach(()=>{
  heard={};fetcher=vi.fn(async()=>new Response(null,{status:204}));vi.stubGlobal('fetch',fetcher);vi.stubGlobal('location',{origin:ORIGIN});vi.stubGlobal('navigator',{userAgent:'',maxTouchPoints:0,language:'en'});
  vi.stubGlobal('window',{addEventListener:(name:string,listener:(event:unknown)=>void)=>{heard[name]=listener;}});vi.spyOn(console,'error').mockImplementation(()=>{});
 });
 afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
 const sent=()=>fetcher.mock.calls.map(([,init])=>JSON.parse(init.body));
 const flush=()=>new Promise(r=>setTimeout(r));

 it('sends exactly the fields of the plan, without cookies or the page address',async()=>{
  const {reportCrash}=await load();
  reportCrash('error',at(new TypeError(PRIVATE),'index-Ab.js:14:2033','feedback-Cd.js:3:4'));
  const body={kind:'error',class:'TypeError',at:['index-Ab.js:14:2033','feedback-Cd.js:3:4'],...about};
  expect(fetcher.mock.calls).toEqual([[address,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),credentials:'omit',referrerPolicy:'no-referrer',keepalive:true,signal:expect.any(AbortSignal)}]]);
  expect(Object.keys(body)).toEqual(CRASH_FIELDS);
 });
 it.each([
  ['a custom name',Object.assign(new Error(PRIVATE),{name:PRIVATE})],['a string',PRIVATE],['null',null],['undefined',undefined],['a non-string name',{name:{toString:():string=>'TypeError'}}],
  ['a name that throws',{get name(){throw new Error(PRIVATE);}}],['a stack that throws',{get stack(){throw new Error(PRIVATE);}}],
 ])('reports %s on the crash screen as Other',async(_label,thrown)=>{
  const {reportCrash}=await load();
  expect(()=>reportCrash('screen',thrown)).not.toThrow();
  expect(sent()).toEqual([{kind:'screen',class:'Other',at:[],...about}]);
 });
 it('keeps the class of a browser exception',async()=>{
  const {reportCrash}=await load();
  reportCrash('screen',new DOMException(PRIVATE,'QuotaExceededError'));
  expect(sent()).toMatchObject([{class:'QuotaExceededError'}]);
 });
 it('leaves out an error without a place in our files, and everything about Wise',async()=>{
  const {reportCrash}=await load();
  for(const kind of ['error','promise'] as const){reportCrash(kind,new Error(PRIVATE));reportCrash(kind,PRIVATE);reportCrash(kind,at(new Error(PRIVATE),'wise-Ab.js:1:2'));}
  expect(fetcher).not.toHaveBeenCalled();
  reportCrash('error',at(new Error(PRIVATE),'wise-Ab.js:1:2','index-Ab.js:1:2'));expect(sent()).toMatchObject([{at:['index-Ab.js:1:2']}]);
 });
 it('sends the same crash once per page load, also when the first report failed, and five at most',async()=>{
  fetcher.mockRejectedValue(new TypeError('offline'));
  const {reportCrash}=await load();
  const crash=(line:number,from=9)=>at(new Error(PRIVATE),`index-Ab.js:${line}:2`,`index-Ab.js:${from}:9`);
  reportCrash('error',crash(1));await flush();reportCrash('error',crash(1));reportCrash('error',crash(1,8));
  expect(fetcher).toHaveBeenCalledTimes(1);
  // Another kind, class or place is another crash.
  reportCrash('promise',crash(1));reportCrash('error',at(new RangeError(PRIVATE),'index-Ab.js:1:2'));reportCrash('error',crash(2));
  for(let line=3;line<20;line++)reportCrash('error',crash(line));
  expect(fetcher).toHaveBeenCalledTimes(CRASH_LIMITS.perLoad);
 });
 it('hears errors and refused promises that nobody handled, but no refusal with words for people',async()=>{
  vi.stubGlobal('document',{querySelector:()=>({src:`${ORIGIN}/assets/index-Ab_1.js`}),documentElement:{}});vi.resetModules();
  const {refusals}=await import('../apps/web/src/crash-watch.js'),{technical}=await import('../apps/web/src/trace.js'),{ApiError}=await import('../apps/web/src/api.js');
  // Before the rest is loaded, too.
  heard.error({error:at(new RangeError(PRIVATE),'index-Ab.js:1:2')});
  refusals(error=>error instanceof ApiError);
  heard.unhandledrejection({reason:at(new TypeError(PRIVATE),'index-Ab.js:3:4')});
  for(const error of [at(new ApiError(PRIVATE,409),'index-Ab.js:5:6'),undefined,null,PRIVATE]){heard.error({error});heard.unhandledrejection({reason:error});}
  expect(sent()).toEqual([{kind:'error',class:'RangeError',at:['index-Ab.js:1:2'],...about,build:'Ab_1'},{kind:'promise',class:'TypeError',at:['index-Ab.js:3:4'],...about,build:'Ab_1'}]);
  // Feedback has the account beside it, so it must not say that a crash was sent.
  vi.stubGlobal('innerWidth',375);vi.stubGlobal('innerHeight',667);vi.stubGlobal('devicePixelRatio',2);vi.stubGlobal('matchMedia',()=>({matches:false}));
  expect(technical().requests).toEqual([]);expect(JSON.stringify(fetcher.mock.calls)).not.toContain('Sample trip');
 });
 it('is the first thing the app loads, and brings nothing with it that could fail',()=>{
  const imports=(file:string)=>[...readFileSync(`apps/web/src/${file}`,'utf8').matchAll(/^import (?!type).*?from '(.+)';$/gm)].map(([,from])=>from);
  expect(imports('main.tsx')[0]).toBe('./crash-watch.js');
  expect(imports('crash-watch.ts')).toEqual(['./build.js','./crash.js','./trace.js']);expect(imports('build.ts')).toEqual([]);
  for(const file of ['crash.ts','trace.ts'])for(const from of imports(file))expect(from).toMatch(/^(\.\/trace\.js|.*\/packages\/domain\/src\/(reports|monitoring)\.js)$/);
 });
 it('names the screen that crashed',async()=>{
  const {ErrorBoundary,drawing,showPage}=await load();
  showPage('today');await flush();drawing('plan');new ErrorBoundary({children:null}).componentDidCatch(new Error(PRIVATE));
  expect(sent()).toMatchObject([{kind:'screen',screen:'plan'}]);
 });
 it.each<[string,()=>unknown]>([
  ['answers',async()=>new Response(null,{status:204})],['is refused',async()=>new Response('no',{status:429})],
  ['rejects',()=>Promise.reject(new TypeError('offline'))],['throws',()=>{throw new Error('blocked');}],['never answers',()=>new Promise(()=>{})],
 ])('the crash screen is the same when the report %s',async(_label,send)=>{
  const unhandled=vi.fn();process.on('unhandledRejection',unhandled);
  try{
   // A plain function: vi.fn() handles a returned rejection itself and would hide a missing catch.
   let sent=0;vi.stubGlobal('fetch',()=>{sent++;return send();});
   const {ErrorBoundary}=await load(),boundary=new ErrorBoundary({children:'content'}),error=new Error('render failed');
   expect(boundary.componentDidCatch(error)).toBeUndefined();
   expect(console.error).toHaveBeenCalledExactlyOnceWith(error);
   expect(sent).toBe(1);
   boundary.state=ErrorBoundary.getDerivedStateFromError();
   const html=renderToStaticMarkup(boundary.render() as any);
   expect(html).toContain('Something went wrong.');expect(html).toContain('Reload Splitfairy');expect(html).toContain('Your unsynced changes stay on this device.');
   await new Promise(r=>setTimeout(r));
   expect(unhandled).not.toHaveBeenCalled();
  }finally{process.off('unhandledRejection',unhandled);}
 });
});
