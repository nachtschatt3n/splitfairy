import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {User} from '../packages/domain/src/model.js';
import {CRASH_KINDS,DEVICES,monitoringPaths,SIZE_FIELDS} from '../packages/domain/src/monitoring.js';
import {bothOf} from '../apps/web/src/i18n/messages.js';
import {t} from '../apps/web/src/i18n/monitoring.js';

const MARK='Zebrafish Lagoon',DAY='splitfairy-screens-day';
const page={innerWidth:393,innerHeight:659,devicePixelRatio:3};
const phone='Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
const user=(screens?:boolean):User=>({id:'alice',name:MARK,email:'alice@example.invalid',admin:false,...(screens===undefined?{}:{screens})});
let kept:Map<string,string>,fetcher:ReturnType<typeof vi.fn>,browser:{userAgent:string;maxTouchPoints:number;onLine:boolean};
beforeEach(()=>{
 kept=new Map();fetcher=vi.fn(async()=>new Response(null,{status:204}));browser={userAgent:phone,maxTouchPoints:5,onLine:true};
 for(const [name,value] of Object.entries({...page,fetch:fetcher,navigator:browser,localStorage:{getItem:(k:string)=>kept.get(k)??null,setItem:(k:string,v:string)=>{kept.set(k,v);},removeItem:(k:string)=>{kept.delete(k);}}}))vi.stubGlobal(name,value);
 vi.useFakeTimers({now:new Date('2026-10-03T21:30:00'),toFake:['Date']});
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});
const load=async()=>{vi.resetModules();return {...await import('../apps/web/src/screens.js'),...await import('../apps/web/src/trace.js'),api:await import('../apps/web/src/api.js')};};

describe('a count of the screen size',()=>{
 it('has only the rounded window, its density and the kind of device, and goes out signed in',async()=>{
  const {countScreen,technical}=await load(),refused=vi.fn();await countScreen('alice',refused);
  const body={width:390,height:660,ratio:3,device:'phone'};
  expect(fetcher.mock.calls).toEqual([['/api/v1/screens',{method:'POST',headers:{'Content-Type':'application/json','X-Splitfairy-Account':'alice'},body:JSON.stringify(body),credentials:'same-origin',referrerPolicy:'no-referrer',keepalive:true,signal:expect.any(AbortSignal)}]]);
  expect(Object.keys(body)).toEqual(SIZE_FIELDS);expect(refused).not.toHaveBeenCalled();
  // Nothing but the day stays, and feedback does not say that it was sent.
  expect([...kept]).toEqual([[DAY,'2026-10-03']]);
  vi.stubGlobal('matchMedia',()=>({matches:false}));expect(technical().requests).toEqual([]);
 });
 it('is made once a day on this device, whoever signs in, also when no answer came',async()=>{
  fetcher.mockRejectedValue(new TypeError('offline'));
  const {countScreen}=await load();await countScreen('alice',()=>{});await countScreen('alice',()=>{});await countScreen('beatrice',()=>{});expect(fetcher).toHaveBeenCalledTimes(1);
  vi.setSystemTime(new Date('2026-10-04T00:05:00'));await countScreen('alice',()=>{});expect(fetcher).toHaveBeenCalledTimes(2);expect(kept.get(DAY)).toBe('2026-10-04');
 });
 it('asks again who this is when the yes was taken back elsewhere, and keeps no day for it',async()=>{
  fetcher.mockResolvedValue(new Response('{}',{status:403}));
  const {countScreen}=await load(),refused=vi.fn();await countScreen('alice',refused);expect(refused).toHaveBeenCalledTimes(1);expect(kept.size).toBe(0);
 });
 it.each<[string,()=>void]>([
  ['without a connection',()=>{browser.onLine=false;}],['for a window outside the limits',()=>{vi.stubGlobal('innerWidth',120);}],
  ['without storage',()=>{vi.stubGlobal('localStorage',{getItem:()=>null,setItem:()=>{throw new Error('full');}});}],
 ])('is not made %s',async(_label,change)=>{change();const {countScreen}=await load();await countScreen('alice',()=>{});expect(fetcher).not.toHaveBeenCalled();expect(kept.size).toBe(0);});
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
  const {ScreensCard}=await load(),html=(props:object)=>renderToStaticMarkup(createElement(ScreensCard,{user:user(),offline:false,onAnswer:async()=>{},...props}));
  expect(html({})).toContain(t.question);
  // Nothing about one answer makes it look better than the other.
  const [yes,no]=[...html({}).matchAll(/<button ([^>]*)>(.*?)<\/button>/g)];expect([yes[2],no[2]]).toEqual([t.yes,t.no]);expect(yes[1]).toBe(no[1]);
  for(const props of [{user:user(true)},{user:user(false)},{user:null},{user:undefined},{offline:true}])expect(html(props)).toBe('');
 });
 it('can be changed on the account page, which says what counts now',async()=>{
  const {ScreensSetting}=await load(),html=(screens?:boolean)=>renderToStaticMarkup(createElement(ScreensSetting,{user:user(screens),onAnswer:async()=>{}}));
  const pressed=(screens?:boolean)=>[...html(screens).matchAll(/aria-pressed="(\w+)"/g)].map(([,on])=>on);
  expect(pressed()).toEqual(['false','false']);expect(pressed(true)).toEqual(['true','false']);expect(pressed(false)).toEqual(['false','true']);
  expect(html()).toContain(t.now.open);expect(html(true)).toContain(t.now.yes);expect(html(false)).toContain(t.now.no);
 });
});

it('names every kind and device in both languages',()=>{
 for(const words of Object.values(bothOf<typeof t>(t)!)){expect(Object.keys(words.admin.crashes.kinds)).toEqual([...CRASH_KINDS]);expect(Object.keys(words.admin.sizes.devices)).toEqual([...DEVICES]);}
});
it('sends the account with every other request of both parts',async()=>{
 fetcher.mockImplementation(async()=>new Response('{}'));const {api:{api,bindAccount}}=await load();bindAccount('alice');
 await api.answerScreens(false);await api.crashes();await api.deleteCrash('a/b');await api.screenSizes();
 expect(fetcher.mock.calls.map(([url,init])=>[init.method,url,init.headers['X-Splitfairy-Account'],init.body])).toEqual([
  ['PUT',`/api/v1${monitoringPaths.answer}`,'alice','{"screens":false}'],[undefined,'/api/v1/admin/crashes','alice',undefined],['DELETE','/api/v1/admin/crashes/a%2Fb','alice',undefined],[undefined,'/api/v1/admin/screens','alice',undefined]]);
});
