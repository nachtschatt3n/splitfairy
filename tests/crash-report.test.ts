import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {renderToStaticMarkup} from 'react-dom/server';
import {Store} from '../apps/server/src/store.js';
import {createApp} from '../apps/server/src/app.js';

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
 let fetcher:ReturnType<typeof vi.fn>;
 // A new page load each time: one report per load is module state.
 const load=async()=>{vi.resetModules();return {...await import('../apps/web/src/crash.js'),...await import('../apps/web/src/recovery.js')};};
 beforeEach(()=>{fetcher=vi.fn(async()=>new Response(null,{status:204}));vi.stubGlobal('fetch',fetcher);vi.spyOn(console,'error').mockImplementation(()=>{});});
 afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
 const body=()=>JSON.parse(fetcher.mock.calls[0][1].body);

 it('sends the class alone, without cookies or the page address',async()=>{
  const {reportCrash}=await load();
  reportCrash(new TypeError(PRIVATE));
  expect(fetcher.mock.calls).toEqual([[url,{method:'POST',headers:{'Content-Type':'application/json'},body:'{"error":"TypeError"}',credentials:'omit',referrerPolicy:'no-referrer',keepalive:true}]]);
 });
 it.each([
  ['a custom name',Object.assign(new Error(PRIVATE),{name:PRIVATE})],['a string',PRIVATE],['null',null],['undefined',undefined],['a non-string name',{name:{toString:():string=>'TypeError'}}],
  ['a name that throws',{get name(){throw new Error(PRIVATE);}}],
 ])('reports %s as Other',async(_label,thrown)=>{
  const {reportCrash}=await load();
  expect(()=>reportCrash(thrown)).not.toThrow();
  expect(body()).toEqual({error:'Other'});
 });
 it('keeps the class of a browser exception',async()=>{
  const {reportCrash}=await load();
  reportCrash(new DOMException(PRIVATE,'QuotaExceededError'));
  expect(body()).toEqual({error:'QuotaExceededError'});
 });
 it('sends once per page load, also when the first report failed',async()=>{
  fetcher.mockRejectedValue(new TypeError('offline'));
  const {reportCrash}=await load();
  reportCrash(new Error('a'));await new Promise(r=>setTimeout(r));reportCrash(new RangeError('b'));
  expect(fetcher).toHaveBeenCalledTimes(1);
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
