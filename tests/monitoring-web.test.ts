import {readdirSync,readFileSync} from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {User} from '../packages/domain/src/model.js';
import {CRASH_KINDS,DAY_FIELDS,DEVICES,FUNCTIONS,monitoringPaths,START_STEPS} from '../packages/domain/src/monitoring.js';
import {LANGUAGES} from '../packages/domain/src/language.js';
import {bothOf} from '../apps/web/src/i18n/messages.js';
import {t} from '../apps/web/src/i18n/monitoring.js';

const MARK='Zebrafish Lagoon',KEY='splitfairy-statistics';
const page={innerWidth:393,innerHeight:659,devicePixelRatio:3,matchMedia:()=>({matches:false})};
const phone='Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
const user=(statistics?:boolean):User=>({id:'alice',name:MARK,email:'alice@example.invalid',admin:false,...(statistics===undefined?{}:{statistics})});
let kept:Map<string,string>,fetcher:ReturnType<typeof vi.fn>,browser:{userAgent:string;maxTouchPoints:number;onLine:boolean};
beforeEach(()=>{
 kept=new Map();fetcher=vi.fn(async()=>new Response(null,{status:204}));browser={userAgent:phone,maxTouchPoints:5,onLine:true};
 for(const [name,value] of Object.entries({...page,fetch:fetcher,navigator:browser,localStorage:{getItem:(k:string)=>kept.get(k)??null,setItem:(k:string,v:string)=>{kept.set(k,v);},removeItem:(k:string)=>{kept.delete(k);}}}))vi.stubGlobal(name,value);
 vi.useFakeTimers({now:new Date('2026-10-03T21:30:00'),toFake:['Date']});
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});
const load=async()=>{vi.resetModules();return {...await import('../apps/web/src/statistics.js'),...await import('../apps/web/src/counting.js'),...await import('../apps/web/src/trace.js'),api:await import('../apps/web/src/api.js')};};

const at=(time:string)=>vi.setSystemTime(new Date(time));
const stored=()=>JSON.parse(kept.get(KEY)??'null') as {owner:string;day:string;now:object;done:object[]}|null;
const sent=()=>fetcher.mock.calls.map(([,init])=>JSON.parse(init.body));
/** Alice is signed in and said yes. */
const counted=async()=>{const all=await load();all.api.bindAccount('alice');all.allowCounting('alice',true);return all;};

describe('how the app is used',()=>{
 it('is not counted before a yes, and what is kept has no time, name or order',async()=>{
  const {allowCounting,countFunction,countPage,sendDays,api:{bindAccount}}=await load(),use=()=>{countPage('today');countPage('newExpense');countPage('today');countFunction('expenseAdded');};
  bindAccount('alice');use();allowCounting('alice',false);use();at('2026-10-04T08:00:00');await sendDays('alice',()=>{});expect(kept.size).toBe(0);expect(fetcher).not.toHaveBeenCalled();
  allowCounting('alice',true);use();expect(stored()).toEqual({owner:'alice',day:'2026-10-04',now:{pages:{today:2,newExpense:1},functions:{expenseAdded:1},starts:{}},done:[]});
 });
 it('goes out once, when the day is over, signed in and with the fields of the code',async()=>{
  const {countFunction,countPage,sendDays,technical}=await counted();countPage('today');countFunction('photoAdded');
  await sendDays('alice',()=>{});expect(fetcher).not.toHaveBeenCalled();
  at('2026-10-04T00:05:00');countPage('plan');await sendDays('alice',()=>{});await sendDays('alice',()=>{});
  const body={pages:{today:1},functions:{photoAdded:1},starts:{},width:390,height:660,ratio:3,device:'phone',browser:'safari',system:'ios',language:'en'};
  expect(fetcher.mock.calls).toEqual([['/api/v1/statistics',{method:'POST',headers:{'Content-Type':'application/json','X-Splitfairy-Account':'alice'},body:JSON.stringify(body),credentials:'same-origin',referrerPolicy:'no-referrer',keepalive:true,signal:expect.any(AbortSignal)}]]);
  expect(Object.keys(body)).toEqual(DAY_FIELDS);expect(stored()).toMatchObject({day:'2026-10-04',now:{pages:{plan:1}},done:[]});
  // Feedback does not say that it was sent.
  expect(technical().requests).toEqual([]);
 });
 it('is not sent again when no answer came',async()=>{
  fetcher.mockRejectedValue(new TypeError('offline'));const {countPage,sendDays}=await counted();countPage('today');at('2026-10-04T08:00:00');
  await sendDays('alice',()=>{});expect(fetcher).toHaveBeenCalledTimes(1);expect(stored()!.done).toEqual([]);await sendDays('alice',()=>{});expect(fetcher).toHaveBeenCalledTimes(1);
 });
 it.each([429,503])('waits when the server says that it took nothing (%i), and is not put back for somebody else',async status=>{
  fetcher.mockResolvedValue(new Response(null,{status}));const {countPage,sendDays,api:{bindAccount}}=await counted();countPage('today');at('2026-10-04T08:00:00');countPage('plan');
  await sendDays('alice',()=>{});expect(fetcher).toHaveBeenCalledTimes(1);expect(stored()).toMatchObject({now:{pages:{plan:1}},done:[{pages:{today:1}}]});
  fetcher.mockImplementation(async()=>{bindAccount('beatrice');return new Response(null,{status});});await sendDays('alice',()=>{});expect(fetcher).toHaveBeenCalledTimes(2);expect(kept.size).toBe(0);
 });
 it.each([400,500,502])('is not sent again when it is unclear or hopeless (%i)',async status=>{
  fetcher.mockResolvedValue(new Response(null,{status}));const {countPage,sendDays}=await counted();countPage('today');at('2026-10-04T08:00:00');
  await sendDays('alice',()=>{});await sendDays('alice',()=>{});expect(fetcher).toHaveBeenCalledTimes(1);expect(stored()!.done).toEqual([]);
 });
 it('waits without a connection, each day by itself, and a day without use is none',async()=>{
  const {countPage,sendDays}=await counted();browser.onLine=false;
  for(const day of [3,4,6]){at(`2026-10-0${day}T12:00:00`);countPage(day===4?'plan':'today');await sendDays('alice',()=>{});}
  at('2026-10-07T12:00:00');await sendDays('alice',()=>{});expect(fetcher).not.toHaveBeenCalled();
  browser.onLine=true;await sendDays('alice',()=>{});expect(sent().map(day=>day.pages)).toEqual([{today:1},{plan:1},{today:1}]);
 });
 it('keeps the newest seven days of a long time without a connection',async()=>{
  const {countPage}=await counted();for(let day=1;day<=12;day++){at(`2026-11-${String(day).padStart(2,'0')}T12:00:00`);for(let n=0;n<day;n++)countPage('today');}
  expect(stored()!.done).toHaveLength(7);expect(stored()!.done[0]).toMatchObject({pages:{today:5}});
 });
 it('stays one day when the clock goes back, also from a wrong year',async()=>{
  const {countPage,sendDays}=await counted();at('2026-10-04T00:30:00');countPage('today');at('2026-10-03T21:30:00');countPage('today');await sendDays('alice',()=>{});
  expect(fetcher).toHaveBeenCalledTimes(0);expect(stored()).toMatchObject({day:'2026-10-03',now:{pages:{today:2}}});
  at('2031-01-01T12:00:00');countPage('plan');at('2026-10-03T22:00:00');countPage('plan');expect(stored()).toMatchObject({day:'2026-10-03',now:{pages:{plan:2}},done:[{pages:{today:2}}]});
 });
 it.each<[string,(all:Awaited<ReturnType<typeof counted>>)=>void]>([
  ['a no',({allowCounting})=>allowCounting('alice',false)],['signing out',({api})=>api.bindAccount('')],['another account',({api})=>api.bindAccount('beatrice')],
 ])('is deleted by %s, with the days that wait, and not counted on',async(_label,end)=>{
  const all=await counted();all.countPage('today');at('2026-10-04T08:00:00');all.countPage('today');end(all);expect(kept.size).toBe(0);
  all.countPage('today');all.countFunction('tripCreated');await all.sendDays('alice',()=>{});expect(kept.size).toBe(0);expect(fetcher).not.toHaveBeenCalled();expect(all.counting()).toBe(false);
 });
 it('goes on for the same account after a reload, before the server has said who it is',async()=>{
  (await counted()).countPage('today');const {countPage,api:{bindAccount}}=await load();countPage('today');expect(stored()!.now).toMatchObject({pages:{today:1}});
  bindAccount('alice');countPage('today');expect(stored()!.now).toMatchObject({pages:{today:2}});
 });
 it('ends in every tab with a no in one of them',async()=>{
  const one=await counted(),two=await counted();one.countPage('today');two.countPage('today');expect(stored()!.now).toMatchObject({pages:{today:2}});
  one.allowCounting('alice',false);two.countPage('today');expect(kept.size).toBe(0);
 });
 it('is sent by one tab at a time',async()=>{
  let held=false;Object.assign(browser,{locks:{request:async(_name:string,_options:object,work:(lock:object|null)=>unknown)=>{if(held)return work(null);held=true;try{return await work({});}finally{held=false;}}}});
  const one=await counted(),two=await counted();one.countPage('today');at('2026-10-04T08:00:00');
  // What the second tab sees of the storage can be old.
  const old=kept.get(KEY)!;fetcher.mockImplementation(async()=>{kept.set(KEY,old);await two.sendDays('alice',()=>{});return new Response(null,{status:500});});
  await one.sendDays('alice',()=>{});expect(fetcher).toHaveBeenCalledTimes(1);
 });
 it('asks again who this is when the yes was taken back elsewhere, and deletes everything',async()=>{
  fetcher.mockResolvedValue(new Response('{}',{status:403}));const {countPage,sendDays}=await counted(),refused=vi.fn();
  countPage('today');at('2026-10-04T08:00:00');countPage('today');await sendDays('alice',refused);expect(refused).toHaveBeenCalledTimes(1);expect(kept.size).toBe(0);
 });
 it('leaves a day alone while the window is outside the limits',async()=>{
  const {countPage,sendDays}=await counted();countPage('today');at('2026-10-04T08:00:00');vi.stubGlobal('innerWidth',120);await sendDays('alice',()=>{});expect(fetcher).not.toHaveBeenCalled();
  vi.stubGlobal('innerWidth',393);await sendDays('alice',()=>{});expect(fetcher).toHaveBeenCalledTimes(1);
 });
 it('breaks nothing without storage, with a full one, or with rubbish in it',async()=>{
  const {allowCounting,countPage,countFunction,sendDays,api:{bindAccount}}=await counted(),all=async()=>{bindAccount('alice');allowCounting('alice',true);countPage('today');countFunction('tripCreated');await sendDays('alice',()=>{});};
  for(const rubbish of ['','{','null','[]','{"owner":1}','{"owner":"alice","day":"x"}','{"owner":"alice","day":"2026-10-01","now":[],"done":{"a":1}}','{"owner":"alice","day":"2026-10-01","now":{"pages":{"signIn":3}},"done":[null,7]}']){kept.set(KEY,rubbish);await all();expect(stored()!.now,rubbish).toMatchObject({pages:{today:1}});expect(fetcher).not.toHaveBeenCalled();}
  vi.stubGlobal('localStorage',{getItem:()=>kept.get(KEY),setItem:()=>{throw new Error('full');},removeItem:()=>{}});at('2026-10-05T08:00:00');await all();expect(fetcher).not.toHaveBeenCalled();
  vi.stubGlobal('localStorage',undefined);await all();expect(fetcher).not.toHaveBeenCalled();
 });
 it('counts a change once, however often it is sent, and what has no name not at all',async()=>{
  const {countFunction,countPage}=await counted();for(let n=0;n<3;n++)countFunction('packingItemTicked','m1');countFunction('packingItemTicked','m2');countFunction(null,'m3');
  for(const page of ['signIn','reports','crash','other'] as const)countPage(page);expect(stored()!.now).toEqual({pages:{},functions:{packingItemTicked:2},starts:{}});
 });
 describe('and the time to the first page',()=>{
  let visibility:string,hide:()=>void;
  beforeEach(()=>{visibility='visible';hide=()=>{};Object.assign(browser,{language:'en-GB'});vi.stubGlobal('document',{documentElement:{},get visibilityState(){return visibility;},addEventListener:(_name:string,listener:()=>void)=>{hide=listener;}});vi.stubGlobal('window',{addEventListener:()=>{}});vi.spyOn(performance,'now').mockReturnValue(1500);});
  it('is counted once for each start',async()=>{const {countPage}=await counted();countPage('today');countPage('plan');expect(stored()!.now).toMatchObject({starts:{under2s:1},pages:{today:1,plan:1}});});
  it('is not counted when somebody had to sign in first',async()=>{const {countPage}=await counted();countPage('signIn');countPage('trips');expect(stored()!.now).toMatchObject({starts:{},pages:{trips:1}});});
  it('is not counted when the app was away meanwhile, or opened behind another one',async()=>{
   let {countPage}=await counted();hide();countPage('today');visibility='hidden';({countPage}=await counted());countPage('today');expect(stored()!.now).toMatchObject({starts:{},pages:{today:2}});
  });
 });
 it.each([
  ['an iPhone',phone,'phone',5],['a phone with Android','Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36','phone',5],
  ['a tablet with Android','Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36','tablet',5],
  ['an iPad','Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15','tablet',5],
  ['an iPad that says so','Mozilla/5.0 (iPad; CPU OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1','tablet',5],
  ['a Mac','Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15','computer',0],
  ['a laptop with a touch screen','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36','computer',10],
 ] as const)('knows %s',async(_name,agent,kind,touch)=>{const {deviceKind}=await load();expect(deviceKind(agent,touch)).toBe(kind);});
});

describe('the question',()=>{
 it('is asked until it is answered, and never offline or signed out',async()=>{
  const {StatisticsCard}=await load(),html=(props:object)=>renderToStaticMarkup(createElement(StatisticsCard,{user:user(),offline:false,onAnswer:async()=>{},...props}));
  expect(html({})).toContain(t.question);expect(html({})).toContain(t.what);expect(html({})).toContain(t.who);
  // Nothing about one answer makes it look better than the other.
  const [yes,no]=[...html({}).matchAll(/<button ([^>]*)>(.*?)<\/button>/g)];expect([yes[2],no[2]]).toEqual([t.yes,t.no]);expect(yes[1]).toBe(no[1]);
  for(const props of [{user:user(true)},{user:user(false)},{user:null},{user:undefined},{offline:true}])expect(html(props)).toBe('');
 });
 it('can be changed on the account page, which says what counts now',async()=>{
  const {StatisticsSetting}=await load(),html=(statistics?:boolean)=>renderToStaticMarkup(createElement(StatisticsSetting,{user:user(statistics),onAnswer:async()=>{}}));
  const pressed=(statistics?:boolean)=>[...html(statistics).matchAll(/aria-pressed="(\w+)"/g)].map(([,on])=>on);
  expect(pressed()).toEqual(['false','false']);expect(pressed(true)).toEqual(['true','false']);expect(pressed(false)).toEqual(['false','true']);
  expect(html()).toContain(t.now.open);expect(html(true)).toContain(t.now.yes);expect(html(false)).toContain(t.now.no);
 });
});

it('names everything that is counted in both languages',()=>{
 for(const {admin:{crashes,statistics}} of Object.values(bothOf<typeof t>(t)!)){
  expect(Object.keys(crashes.kinds)).toEqual([...CRASH_KINDS]);expect(Object.keys(statistics.device)).toEqual([...DEVICES]);expect(Object.keys(statistics.function)).toEqual([...FUNCTIONS]);
  expect(Object.keys(statistics.start)).toEqual(START_STEPS);expect(Object.keys(statistics.language).sort()).toEqual([...LANGUAGES].sort());
  for(const names of [statistics.function,statistics.start])expect(new Set(Object.values(names)).size).toBe(Object.keys(names).length);
 }
});
it('uses the words of the plan',()=>{
 // The operator reads them there.
 const said=(line:string)=>line.replace(/^ *> ?/,'').replaceAll('**','').trim(),quoted=readFileSync('docs/releases/v1.3.0/plan.md','utf8').split('\n').filter(line=>/^ *>/.test(line)).map(said).filter(Boolean);
 expect(quoted).toEqual(Object.values(bothOf<typeof t>(t)!).flatMap(words=>[`${words.question} ${words.what}`,words.who,`${words.yes} · ${words.no}`]));
});
it('says nothing about Wise: its code never counts',()=>{
 const root='apps/web/src/';expect(readdirSync(root).filter(file=>/wise/.test(file)).length).toBeGreaterThan(1);
 for(const file of readdirSync(root).filter(file=>/wise/.test(file)))expect(readFileSync(root+file,'utf8'),file).not.toMatch(/counting\.js|count(Page|Function)/);
});
it('counts every function somewhere',()=>{
 const code=readdirSync('apps/web/src').filter(file=>/\.tsx?$/.test(file)).map(file=>readFileSync(`apps/web/src/${file}`,'utf8')).join('\n'),contract=readFileSync('packages/domain/src/monitoring.ts','utf8').split('const ADDED')[1];
 for(const name of FUNCTIONS)expect(code.includes(`countFunction('${name}')`)||contract.includes(`'${name}'`),name).toBe(true);
});
it('sends the account with every other request of both parts',async()=>{
 fetcher.mockImplementation(async()=>new Response('{}'));const {api:{api,bindAccount}}=await load();bindAccount('alice');
 await api.answerStatistics(false);await api.crashes();await api.deleteCrash('a/b');await api.statistics();
 expect(fetcher.mock.calls.map(([url,init])=>[init.method,url,init.headers['X-Splitfairy-Account'],init.body])).toEqual([
  ['PUT',`/api/v1${monitoringPaths.answer}`,'alice','{"statistics":false}'],[undefined,'/api/v1/admin/crashes','alice',undefined],['DELETE','/api/v1/admin/crashes/a%2Fb','alice',undefined],[undefined,'/api/v1/admin/statistics','alice',undefined]]);
});
