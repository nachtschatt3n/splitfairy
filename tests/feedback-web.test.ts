import {readFileSync,readdirSync} from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {Store} from '../apps/server/src/store.js';
import {FeedbackForm} from '../apps/web/src/feedback.js';
import {parseRoute,routePath} from '../apps/web/src/routes.js';
import {issueText,TechnicalList} from '../apps/web/src/reports-admin.js';
import {bothOf} from '../apps/web/src/i18n/messages.js';
import {t} from '../apps/web/src/i18n/feedback.js';
import {CRASH_FIELDS,CRASH_LIMITS,DAY_FIELDS,RATIOS,STATISTICS_LIMITS} from '../packages/domain/src/monitoring.js';
import {ERROR_FIELDS,FEEDBACK_KINDS,feedbackSchema,readTechnical,REPORT_LIMITS,REPORTS_PATH,REQUEST_FIELDS,SCREENS,SENT_ALONG,type Report,type Technical} from '../packages/domain/src/reports.js';

const MARK='Zebrafish Lagoon 1234.56 alice@example.invalid',ORIGIN='https://trips.example';
const page={innerWidth:375,innerHeight:667,devicePixelRatio:2,matchMedia:()=>({matches:false}),location:{origin:ORIGIN}};
/** A new page load each time: the trace lives in its module. */
const load=async()=>{vi.resetModules();return {...await import('../apps/web/src/trace.js'),api:await import('../apps/web/src/api.js')};};
const later=()=>new Promise(done=>setTimeout(done));
beforeEach(()=>{for(const [name,value] of Object.entries(page))vi.stubGlobal(name,value);vi.stubGlobal('document',undefined);});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});

describe('the trace in the browser',()=>{
 it('names the running bundle it was told, and brings no React into the offline queue',async()=>{
  vi.stubGlobal('window',{addEventListener:()=>{}});const {technical,watchErrors}=await load();
  expect(technical().build).toBeNull();watchErrors(()=>false,'Ab_1-c');expect(technical().build).toBe('Ab_1-c');
  for(const file of ['trace','crash','api'])expect(readFileSync(`apps/web/src/${file}.ts`,'utf8')).not.toMatch(/^import(?! type).*(react|update|common)/m);
 });
 it('keeps the last requests with their pattern, and the ID only of a failed one',async()=>{
  const {technical,api:{api}}=await load(),id='0f8fad5b-d9cb-469f-a165-70867728950e';
  const answer=(status:number)=>new Response('{"error":"x"}',{status,headers:{'X-Request-Id':id}});
  const fetcher=vi.fn<()=>Promise<Response>>().mockResolvedValueOnce(answer(200)).mockResolvedValueOnce(answer(404)).mockResolvedValueOnce(answer(503)).mockRejectedValueOnce(new TypeError(MARK)).mockResolvedValueOnce(answer(201));
  vi.stubGlobal('fetch',fetcher);
  for(const call of [()=>api.trip(MARK),()=>api.deleteTrip('t'),()=>api.trips(),()=>api.me(),()=>api.linkWise({} as never)])await call().catch(()=>{});
  const {requests}=technical();
  expect(requests.map(({ms,...r})=>r)).toEqual([
   {method:'GET',route:'/api/v1/trips/:tripId',status:200,id:null},{method:'DELETE',route:'/api/v1/trips/:tripId',status:404,id:null},
   {method:'GET',route:'/api/v1/trips',status:503,id},{method:'GET',route:'/api/v1/me',status:null,id:null},{method:null,route:'other',status:200,id:null}]);
  for(const {ms} of requests)expect(ms).toBeGreaterThanOrEqual(0);
  fetcher.mockImplementation(async()=>answer(200));for(let i=0;i<15;i++)await api.me();
  expect(technical().requests).toHaveLength(REPORT_LIMITS.requests);
 });
 it('takes only the class of an error and places in our own files',async()=>{
  const {noteError,positions,technical}=await load();
  const error=Object.assign(new TypeError(MARK),{stack:`TypeError: ${MARK} ${ORIGIN}/assets/${MARK}\n    at save (${ORIGIN}/assets/index-Ab_1.js:14:2033)\n    at ${ORIGIN}/assets/feedback-Cd.js:3:4\n    at x (https://elsewhere.example/assets/x.js:1:2)`});
  noteError(error);noteError(null);noteError({get name(){throw new Error(MARK);},get stack(){throw new Error(MARK);}});
  expect(technical().errors).toEqual([{class:'TypeError',at:['index-Ab_1.js:14:2033','feedback-Cd.js:3:4']},{class:'Other',at:[]},{class:'Other',at:[]}]);
  // Firefox and Safari write a stack another way.
  expect(positions(`save@${ORIGIN}/assets/index-Ab.js:1:22\n@${ORIGIN}/assets/index-Ab.js:3:4\n${MARK}`,ORIGIN)).toEqual(['index-Ab.js:1:22','index-Ab.js:3:4']);
  expect(positions(`${MARK} ${ORIGIN}/assets/index-Ab.js:1:2`,ORIGIN)).toEqual([]);
 });
 it('names the form on top, and the page again when it closes',async()=>{
  const {enterScreen,showPage,technical}=await load();
  showPage('trips');await later();showPage('expenses');await later();
  const close=enterScreen('add');await later();
  // One form replaces the other: the page between them was never seen.
  close();const closeNext=enterScreen('newExpense');await later();
  expect(technical()).toMatchObject({screen:'newExpense',screens:['trips','expenses','add','newExpense']});
  closeNext();await later();expect(technical()).toMatchObject({screen:'expenses',screens:['trips','expenses','add','newExpense','expenses']});
 });
 it('names what crashed, also when it was never shown',async()=>{
  const {drawing,noteCrash,showPage,technical}=await load();
  showPage('today');await later();drawing('plan');noteCrash(new RangeError(MARK));showPage('trips');await later();
  expect(technical()).toMatchObject({screen:'plan',screens:['today','plan','crash'],errors:[{class:'RangeError'}]});
 });
 it('names an open form that crashes, although the crash closes it first',async()=>{
  const {enterScreen,noteCrash,showPage,technical}=await load();
  showPage('trips');const closeBelow=enterScreen('add'),close=enterScreen('newExpense');await later();
  closeBelow();close();noteCrash(new RangeError(MARK));await later();
  expect(technical()).toMatchObject({screen:'newExpense',screens:['newExpense','crash'],errors:[{class:'RangeError'}]});
 });
 it('forgets everything when somebody else signs in, and keeps what was typed when a session ends',async()=>{
  const {feedbackDraft,keepDraft,noteError,showPage,technical,api:{bindAccount}}=await load();
  bindAccount('alice');showPage('today');await later();noteError(new Error());keepDraft({submission:'s',kind:'idea',text:MARK});
  bindAccount('');bindAccount('alice');expect(feedbackDraft()?.text).toBe(MARK);expect(technical().screens).toEqual(['today']);
  bindAccount('');bindAccount('beatrice');expect(feedbackDraft()).toBeNull();expect(technical()).toMatchObject({screens:[],requests:[],errors:[]});
 });
 it('closes the open form, and opens none prepared for somebody else, when the account changes',async()=>{
  const picture=vi.fn<()=>Promise<Blob|null>>().mockResolvedValue(null);vi.doMock('../apps/web/src/picture.js',()=>({takePicture:picture}));
  const {askedFeedback,openFeedback,api:{bindAccount}}=await load();
  try{
   bindAccount('alice');await openFeedback();expect(askedFeedback()?.owner).toBe('alice');
   bindAccount('');bindAccount('beatrice');expect(askedFeedback()).toBeNull();
   let ready=(_:null)=>{};picture.mockReturnValueOnce(new Promise(done=>{ready=done;}));
   const opening=openFeedback();await vi.waitFor(()=>expect(picture).toHaveBeenCalledTimes(2));
   bindAccount('');bindAccount('alice');ready(null);await opening;expect(askedFeedback()).toBeNull();
  }finally{vi.doUnmock('../apps/web/src/picture.js');}
 });
 it.each<[string,string,string,string,number?]>([
  ['an iPhone','Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1','safari','ios'],
  ['an app on its home screen','Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148','safari','ios'],
  ['Chrome on it','Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0 Mobile/15E148 Safari/604.1','chrome','ios'],
  ['an iPad','Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15','safari','ios',5],
  ['a Mac','Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15','safari','macos'],
  ['a Galaxy','Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0 Mobile Safari/537.36','samsung','android'],
  ['Edge','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36 Edg/143.0','edge','windows'],
  ['Firefox','Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0','firefox','linux'],
  ['something else',MARK,'other','other'],
 ])('knows the family of %s',async(_name,agent,browser,system,touch)=>{const {deviceOf}=await load();expect(deviceOf(agent,touch)).toEqual({browser,system});});
});

describe('the requests of feedback',()=>{
 it('are made for the person who wrote it, whoever is signed in by then',async()=>{
  const {api:{api,bindAccount}}=await load(),fetcher=vi.fn(async(_url:string,_init?:RequestInit)=>new Response('{}'));vi.stubGlobal('fetch',fetcher);
  bindAccount('beatrice');await api.sendFeedback({submission:'s',kind:'idea',text:'x',technical:readTechnical(null)},'alice');await api.takeBackFeedback('s','alice');await api.reports();await api.finishReport('n',true);await api.deleteReport('n');
  expect(fetcher.mock.calls.map(([,init])=>(init!.headers as Record<string,string>)['X-Splitfairy-Account'])).toEqual(['alice','alice','beatrice','beatrice','beatrice']);
 });
});

const technical:Technical=readTechnical({screen:'newExpense',screens:['expenses','newExpense'],requests:[{method:'GET',route:'/api/v1/trips',status:500,ms:12,id:'0f8fad5b-d9cb-469f-a165-70867728950e'},{method:null,route:'other',status:null,ms:3,id:null}],errors:[{class:'TypeError',at:['index-Ab.js:1:2']}],build:'Ab',browser:'safari',system:'ios',width:375,height:667,ratio:2,installed:true});
describe('what is shown and copied',()=>{
 it('lists every field that is sent, by name and as it is, in both languages',()=>{
  const words=bothOf<typeof t>(t)!;
  for(const language of ['en','de'] as const){
   expect(Object.keys(words[language].fields)).toEqual([...SENT_ALONG]);expect(Object.keys(words[language].screens).sort()).toEqual([...SCREENS].sort());
   expect(new Set(Object.values(words[language].fields)).size).toBe(SENT_ALONG.length);expect(Object.keys(words[language].kinds)).toEqual([...FEEDBACK_KINDS]);
  }
  const html=renderToStaticMarkup(createElement(TechnicalList,{technical}));
  for(const name of SENT_ALONG.filter(name=>name!=='account'))expect(html).toContain(`<dt>${t.fields[name]}</dt>`);
  for(const value of ['New expense','GET /api/v1/trips','500','0f8fad5b-d9cb-469f-a165-70867728950e','no answer','TypeError index-Ab.js:1:2','Ab','iPhone or iPad','375','667','An app on the home screen'])expect(html).toContain(value);
  // Nothing known is said, not left out.
  expect(renderToStaticMarkup(createElement(TechnicalList,{technical:readTechnical(null)})).match(/<dd>/g)).toHaveLength(SENT_ALONG.length-1);
 });
 it('copies neither the sender nor the words nor the picture',()=>{
  const report:Report={number:'SF-3479ACEF',kind:'problem',text:MARK,technical,picture:true,createdAt:'2026-10-03T18:30:00.000Z',doneAt:null,sender:{name:'Zebrafish',email:'alice@example.invalid'}};
  const text=issueText({...report,technical:Object.assign({},technical,{[MARK]:MARK})});
  expect(text).not.toMatch(/Zebrafish|alice|1234|2026-10-03|picture/);
  expect(JSON.parse(text.replace(/^```json|```\n$/g,''))).toEqual({number:'SF-3479ACEF',kind:'problem',...technical});
 });
});

describe('the privacy text',()=>{
 const text=readFileSync('docs/security/privacy.md','utf8').split('\n## Feedback\n')[1].split('\n## ')[0];
 const rows=text.split('\n').filter(line=>/^\| [^|]+ \| `/.test(line)).map(line=>line.split('|').slice(1,-1).map(cell=>cell.trim()));
 const names=(value:string)=>[...value.matchAll(/`(\w+)`/g)].map(([,name])=>name);
 it('and the list in the form name exactly the fields of the code',()=>{
  const fields=bothOf<typeof t>(t)!.en.fields;
  expect(rows.map(([label,field])=>[label,field])).toEqual(SENT_ALONG.map(name=>[fields[name],`\`${name}\``]));
  const about=(field:string)=>rows.find(row=>row[1]===`\`${field}\``)![2];
  expect(names(about('requests'))).toEqual(REQUEST_FIELDS);expect(names(about('errors'))).toEqual(ERROR_FIELDS);
  for(const [label,field,what] of rows)if(!['requests','errors'].includes(names(field)[0]))expect(names(what),label).toEqual([]);
  vi.stubGlobal('document',{activeElement:null});
  const html=renderToStaticMarkup(createElement(FeedbackForm,{asked:{submission:'s',owner:'o',technical,picture:null}}));
  expect([...html.matchAll(/<dt>(.*?)<\/dt>/g)].map(([,label])=>label)).toEqual(rows.map(([label])=>label));
  // What the person chose, and nothing else beside the technical part.
  const written=text.split('\n').find(line=>line.startsWith('A report holds'))!;
  expect([...names(written),'technical'].sort()).toEqual(Object.keys(feedbackSchema.shape).sort());
 });
 it('gives the numbers of the code',()=>{
  const {days,screens,requests,errors,positions}=REPORT_LIMITS;
  for(const part of [`after ${days} days`,`The last ${screens} of these names`,`The last ${requests} requests`,`The last ${errors} errors`,`up to ${positions} positions`])expect(text).toContain(part);
 });
 const part=(title:string)=>readFileSync('docs/security/privacy.md','utf8').split(`\n## ${title}\n`)[1].split('\n## ')[0];
 const fieldsIn=(text:string)=>[...text.matchAll(/^\| `(\w+)` \| \S/gm)].map(([,name])=>name);
 it('names exactly the fields of a crash and of a day of use, and the numbers of the code',()=>{
  const crashes=part('Crash reports'),use=part('How the app is used');
  expect(fieldsIn(crashes)).toEqual(CRASH_FIELDS);expect(fieldsIn(use)).toEqual(DAY_FIELDS);
  for(const words of [`at most ${CRASH_LIMITS.perLoad} for each page load`,`Up to ${REPORT_LIMITS.positions} positions`,`at most ${CRASH_LIMITS.perWindow} reports in ${CRASH_LIMITS.windowMinutes} minutes`,`deleted ${CRASH_LIMITS.days} days after it last happened`])expect(crashes).toContain(words);
  for(const words of [`rounded to ${STATISTICS_LIMITS.step} pixels`,`the nearest of ${RATIOS.length} usual values`,`at most ${STATISTICS_LIMITS.perDay}`,`at most ${STATISTICS_LIMITS.perEntry}`,`deleted after ${STATISTICS_LIMITS.days} days`])expect(use).toContain(words);
  // What the device keeps, by the name in the code.
  expect(use).toContain(`\`${/^const KEY='([\w-]+)';$/m.exec(readFileSync('apps/web/src/counting.ts','utf8'))![1]}\``);
 });
 it('says what the server stores',()=>{
  const db=new DatabaseSync(':memory:');new Store(db);
  const columns=(table:string)=>(db.prepare(`PRAGMA table_info(${table})`).all() as {name:string}[]).map(column=>column.name);
  // A new column has to be in the text first.
  expect(columns('feedback')).toEqual(['number','user_id','submission','kind','text','technical','created','done','announced']);expect(columns('feedback_pictures')).toEqual(['number','data']);
  db.close();
 });
});

describe('addresses',()=>{
 it('opens the overview where the mail points to',()=>{
  expect(parseRoute(REPORTS_PATH)).toEqual({tripId:null,tab:'today',day:null,account:true,reports:true});expect(routePath(parseRoute(REPORTS_PATH)!)).toBe(REPORTS_PATH);
  expect(parseRoute('/account')?.reports).toBeUndefined();expect(parseRoute('/account/other')).toBeNull();expect(parseRoute(`${REPORTS_PATH}/x`)).toBeNull();
 });
});

describe('every dialog',()=>{
 it('has a name for a report, and only Wise and the feedback form have none',()=>{
  const root='apps/web/src/',found:string[]=[];
  for(const file of readdirSync(root).filter(f=>f.endsWith('.tsx')))for(const [,props] of readFileSync(root+file,'utf8').matchAll(/<Sheet (.*?)onClose=/gs)){
   if(/feedback=\{false\}/.test(props))continue;
   const named=/screen="(\w+)"/.exec(props)?.[1];
   if(file==='wise.tsx')expect(props).toContain('screen={null}');
   else{expect(SCREENS,`${file}: ${props}`).toContain(named);found.push(named!);}
  }
  expect(new Set(found).size).toBe(found.length);
 });
});
