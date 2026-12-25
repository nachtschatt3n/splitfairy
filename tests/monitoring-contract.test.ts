import {describe,expect,it} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import config from '../playwright.config.js';
import {Store} from '../apps/server/src/store.js';
import {deviceOf} from '../apps/web/src/trace.js';
import {CRASH_FIELDS,CRASH_KINDS,CRASH_LIMITS,crashReport,crashSchema,DEVICES,isTested,monitoringPaths,RATIOS,screensAnswerSchema,SIZE_FIELDS,SIZE_LIMITS,sizeSchema,TESTED_SIZES,windowSize,type CrashInput,type SizeInput} from '../packages/domain/src/monitoring.js';
import {errorTrace,routeOf,ROUTES,SCREENS} from '../packages/domain/src/reports.js';

const MARK='Zebrafish Lagoon 1234.56 alice@example.invalid';
const AT='index-Ab_3-x.js:14:2033';
const ABOUT={screen:'expenses',build:'Ab_3-x',browser:'safari',system:'ios'} as const;
const CRASH:CrashInput={kind:'error',class:'TypeError',at:[AT],...ABOUT};
const SIZE:SizeInput={width:390,height:660,ratio:3,device:'phone'};

describe('a crash report',()=>{
 it('has exactly the fields of the plan, and the server reads what the app sends',()=>{
  expect(CRASH_FIELDS).toEqual(['kind','class','at','screen','build','browser','system']);
  for(const kind of CRASH_KINDS){
   const sent=crashReport(kind,'TypeError',[AT],ABOUT)!;
   expect(sent).toEqual({...CRASH,kind});expect(Object.keys(sent)).toEqual(CRASH_FIELDS);
   expect(crashSchema.parse(JSON.parse(JSON.stringify(sent)))).toEqual(sent);
  }
  expect(crashSchema.parse({...CRASH,build:null}).build).toBeNull();
 });
 it('leaves out an error without a place in our files, but never the crash screen',()=>{
  for(const at of [[],[MARK],['wise-Ab.js:1:2']])for(const kind of ['error','promise'] as const){
   expect(crashReport(kind,'Error',at,ABOUT)).toBeNull();expect(crashSchema.safeParse({...CRASH,kind,at}).success).toBe(false);
  }
  expect(crashReport('screen',undefined,[],ABOUT)).toEqual({...CRASH,kind:'screen',class:'Other',at:[]});
  expect(crashSchema.parse({...CRASH,kind:'screen',at:[]}).at).toEqual([]);
 });
 it('lets no text through, in any field',()=>{
  const all={class:MARK,at:[AT,MARK,`${MARK}.js:1:2`],screen:MARK,build:MARK,browser:MARK,system:MARK};
  const clean={kind:'promise',class:'Other',at:[AT],screen:'other',build:null,browser:'other',system:'other'};
  expect(crashSchema.parse({kind:'promise',...all})).toEqual(clean);expect(crashReport('promise',MARK,all.at,all as never)).toEqual(clean);
 });
 it('says nothing about Wise',()=>{
  expect(crashSchema.parse({...CRASH,at:['wise-Ab.js:1:2',AT],screen:'wise'})).toEqual({...CRASH,screen:'other'});
 });
 it('refuses another field, kind or shape',()=>{
  for(const extra of ['message','stack','account','trip','url','id'])expect(crashSchema.safeParse({...CRASH,[extra]:MARK}).success,extra).toBe(false);
  for(const field of CRASH_FIELDS){const {[field]:_,...rest}=CRASH;expect(crashSchema.safeParse(rest).success,field).toBe(false);}
  for(const value of [{...CRASH,kind:'worker'},{...CRASH,class:1},{...CRASH,at:AT},{...CRASH,at:Array(6).fill(AT)},{...CRASH,screen:null},[],null,MARK])expect(crashSchema.safeParse(value).success).toBe(false);
 });
 it('fits into the body limit at its largest',()=>{
  const longest=(list:readonly string[])=>[...list].sort((a,b)=>b.length-a.length)[0],at=`${'x'.repeat(60)}.js:1234567:1234567`;
  const crash=crashReport('promise','QuotaExceededError',Array(5).fill(at),{screen:longest(SCREENS) as 'other',build:'x'.repeat(40),browser:'samsung',system:'android'})!;
  expect(crash.at).toHaveLength(5);expect(Buffer.byteLength(JSON.stringify(crash))).toBeLessThanOrEqual(CRASH_LIMITS.body);
 });
 it('names class and places as feedback does',()=>{
  const at=['wise-Ab.js:1:2',AT,MARK,'feedback-Ab.js:3:4'],{class:name,at:kept}=crashReport('error','RangeError',at,{...ABOUT,...deviceOf('')})!;
  expect({class:name,at:kept}).toEqual(errorTrace('RangeError',at));
 });
});

describe('a screen size',()=>{
 it('has exactly the fields of the plan, rounded',()=>{
  expect(SIZE_FIELDS).toEqual(['width','height','ratio','device']);
  expect(windowSize(393,659,3,'phone')).toEqual(SIZE);expect(sizeSchema.parse(JSON.parse(JSON.stringify(SIZE)))).toEqual(SIZE);
  expect(windowSize(412.4,839,2.625,'phone')).toEqual({width:410,height:840,ratio:2.5,device:'phone'});
  for(const [ratio,near] of [[.5,1],[1.1000000238418579,1],[1.3333,1.25],[9,4]])expect(windowSize(400,400,ratio,'computer')!.ratio).toBe(near);
 });
 it('is not sent outside the limits, and refused if it is',()=>{
  const {min,max,step}=SIZE_LIMITS;
  expect(windowSize(min,max,1,'tablet')).toMatchObject({width:min,height:max});
  for(const [width,height] of [[min-step,500],[500,max+step],[0,0],[NaN,500],[500,Infinity]]){
   expect(windowSize(width,height,1,'tablet')).toBeNull();expect(sizeSchema.safeParse({...SIZE,width,height}).success).toBe(false);
  }
 });
 it('refuses everything outside the closed lists',()=>{
  for(const value of [{...SIZE,width:393},{...SIZE,width:'390'},{...SIZE,ratio:2.625},{...SIZE,device:'other'},{...SIZE,account:MARK},{...SIZE,day:'2026-12-25'},{width:390,height:660},null])expect(sizeSchema.safeParse(value).success,JSON.stringify(value)).toBe(false);
  for(const ratio of RATIOS)for(const device of DEVICES)expect(sizeSchema.safeParse({...SIZE,ratio,device}).success).toBe(true);
 });
 it('fits into the body limit at its largest',()=>{expect(JSON.stringify({width:8000,height:8000,ratio:1.25,device:'computer'}).length).toBeLessThan(SIZE_LIMITS.body);});
 it('needs a plain yes or no as the answer',()=>{
  for(const screens of [true,false])expect(screensAnswerSchema.parse({screens})).toEqual({screens});
  for(const value of [{},{screens:null},{screens:'yes'},{screens:true,at:1}])expect(screensAnswerSchema.safeParse(value).success).toBe(false);
 });
});

describe('the tested sizes',()=>{
 it('are those of playwright.config.ts',()=>{
  const sizes=config.projects!.filter(x=>x.testDir==='tests/e2e').map(x=>x.use!.viewport!),text=(list:readonly {width:number;height:number}[])=>[...new Set(list.map(x=>`${x.width}x${x.height}`))].sort();
  expect(sizes.every(Boolean)).toBe(true);expect(sizes.length).toBeGreaterThan(5);
  expect(text(TESTED_SIZES)).toEqual(text(sizes));expect(TESTED_SIZES).toHaveLength(text(sizes).length);
 });
 it('are near to a size like them, also after rounding',()=>{
  for(const {width,height} of TESTED_SIZES)expect(isTested(windowSize(width,height,1,'computer')!)).toBe(true);
  expect(isTested({width:380,height:670})).toBe(true);
  for(const [width,height] of [[320,570],[660,390],[1920,1080],[390,1200]])expect(isTested({width,height}),`${width}x${height}`).toBe(false);
 });
});

describe('the routes',()=>{
 it('have a pattern where the trace of feedback may name them',()=>{
  const named=[['PUT',monitoringPaths.answer],['GET',monitoringPaths.crashes],['DELETE',monitoringPaths.crash('a/b')],['GET',monitoringPaths.sizes]].map(([method,path])=>{const x=routeOf(method,path);return `${x.method} ${x.route}`;});
  expect(named).toEqual(ROUTES.filter(x=>/crashes|screens/.test(x)));
 });
 it('do not tell from somebody\'s feedback that they sent a crash or a size',()=>{
  for(const path of [monitoringPaths.sendCrash,monitoringPaths.sendSize])expect(routeOf('POST',path)).toEqual({method:null,route:'other'});
 });
});

describe('the tables',()=>{
 const columns=(db:DatabaseSync,table:string)=>(db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all() as {name:string}[]).map(x=>x.name);
 const rows=(db:DatabaseSync,table:string)=>(db.prepare(`SELECT count(*) n FROM ${table}`).get() as {n:number}).n;
 const crash=(db:DatabaseSync,id:string,place:string)=>db.prepare(`INSERT INTO client_crashes(id,kind,class,place,positions,known,count,first,last,screen,browser,system) VALUES(?,'error','Error',?,'[]',1,1,1,1,'today','other','other')`).run(id,place);
 const size=(db:DatabaseSync,week:string)=>db.prepare("INSERT INTO screen_counts(week,width,height,ratio,device,count) VALUES(?,390,660,1.25,'phone',1)").run(week);
 const user={id:'u',email:'u@example.com',name:'U',admin:false};
 it('have no account beside a crash or a size, and no time beside a size',()=>{
  const db=new DatabaseSync(':memory:');new Store(db);
  expect(columns(db,'client_crashes')).toEqual(['id','kind','class','place','positions','known','count','first','last','first_build','last_build','screen','browser','system']);
  expect(columns(db,'screen_counts')).toEqual(['week',...SIZE_FIELDS,'count']);expect(columns(db,'screen_answers')).toEqual(['user_id','yes']);
 });
 it('keep one row for equal crashes, and one for a size in a week',()=>{
  const db=new DatabaseSync(':memory:');new Store(db);
  crash(db,'a',AT);crash(db,'b','');expect(()=>crash(db,'c',AT)).toThrow(/UNIQUE/);expect(()=>crash(db,'d','')).toThrow(/UNIQUE/);
  size(db,'2026-12-21');size(db,'2026-12-28');expect(()=>size(db,'2026-12-21')).toThrow(/UNIQUE/);
 });
 it('tell the answer with the account, which takes it along when it goes',()=>{
  const db=new DatabaseSync(':memory:'),store=new Store(db);store.registerUser(user);store.registerUser({...user,id:'v',email:'v@example.com'});
  expect(store.userById('u')).toEqual(user);
  for(const screens of [true,false]){store.setScreens('u',screens);expect(new Store(db).userByEmail(user.email)).toEqual({...user,screens});}
  store.setScreens('v',true);expect(()=>store.setScreens('nobody',true)).toThrow(/FOREIGN KEY/);
  // Signing in again keeps it.
  store.addUser({...user,name:'New'});expect(store.userById('u')).toEqual({...user,name:'New',screens:false});
  db.exec("DELETE FROM users WHERE id='u'");expect(db.prepare('SELECT user_id FROM screen_answers').all()).toEqual([{user_id:'v'}]);
  crash(db,'a',AT);size(db,'2026-12-21');store.resetForTests();
  for(const table of ['client_crashes','screen_counts','screen_answers'])expect(rows(db,table),table).toBe(0);
 });
});
