import {describe,expect,it} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import config from '../playwright.config.js';
import {Store} from '../apps/server/src/store.js';
import {deviceOf} from '../apps/web/src/trace.js';
import {LANGUAGES} from '../packages/domain/src/language.js';
import {CRASH_FIELDS,CRASH_KINDS,CRASH_LIMITS,countOne,crashReport,crashSchema,DAY_FIELDS,dayReport,daySchema,DEVICES,FUNCTIONS,functionOf,isPage,isTested,monitoringPaths,PAGES,RATIOS,readCounted,START_STEPS,startStep,
 STATISTIC_KINDS,STATISTICS,STATISTICS_LIMITS,statisticsAnswerSchema,takeApart,TESTED_SIZES,WINDOW_FIELDS,type CrashInput,type DayReport} from '../packages/domain/src/monitoring.js';
import {BROWSERS,errorTrace,routeOf,ROUTES,SCREENS,SYSTEMS} from '../packages/domain/src/reports.js';

const MARK='Zebrafish Lagoon 1234.56 alice@example.invalid';
const AT='index-Ab_3-x.js:14:2033';
const ABOUT={screen:'expenses',build:'Ab_3-x',browser:'safari',system:'ios'} as const;
const CRASH:CrashInput={kind:'error',class:'TypeError',at:[AT],...ABOUT};
const WINDOW={width:390,height:660,ratio:3,device:'phone'} as const;
const RUNS={browser:'safari',system:'ios',language:'de',installed:true} as const;
const COUNTED={pages:{today:3,expenses:2},functions:{expenseAdded:2},starts:{under2s:1}};
const REPORT:DayReport={...COUNTED,...WINDOW,...RUNS};
const read=(value:unknown)=>daySchema.safeParse(value).success;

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

describe('a day of use',()=>{
 it('has exactly the fields of the plan, and the server reads what the app sends',()=>{
  expect(DAY_FIELDS).toEqual(['pages','functions','starts','width','height','ratio','device','browser','system','language','installed']);
  const sent=dayReport(COUNTED,{...RUNS,width:393,height:659,ratio:3,device:'phone'})!;
  expect(sent).toEqual(REPORT);expect(Object.keys(sent)).toEqual(DAY_FIELDS);expect(daySchema.parse(JSON.parse(JSON.stringify(sent)))).toEqual(sent);
 });
 it('rounds the window, and is not sent for one outside the limits, or refused if it is',()=>{
  const {min,max,step}=STATISTICS_LIMITS,sent=(width:number,height:number,ratio=1)=>dayReport(COUNTED,{...RUNS,width,height,ratio,device:'tablet'});
  expect(sent(412.4,839,2.625)).toMatchObject({width:410,height:840,ratio:2.5});
  for(const [ratio,near] of [[.5,1],[1.1000000238418579,1],[1.3333,1.25],[9,4]])expect(sent(400,400,ratio)!.ratio).toBe(near);
  expect(sent(min,max)).toMatchObject({width:min,height:max});
  for(const [width,height] of [[min-step,500],[500,max+step],[0,0],[NaN,500],[500,Infinity]]){expect(sent(width,height)).toBeNull();expect(read({...REPORT,width,height})).toBe(false);}
 });
 it('refuses another field, name or shape',()=>{
  expect(read(REPORT)).toBe(true);
  for(const extra of ['account','day','time','at','trip','id','order','total'])expect(read({...REPORT,[extra]:MARK}),extra).toBe(false);
  for(const field of DAY_FIELDS){const {[field]:_,...rest}=REPORT;expect(read(rest),field).toBe(false);}
  for(const more of [{width:393},{width:'390'},{ratio:2.625},{device:'other'},{browser:MARK},{system:MARK},{language:'fr'},{installed:1}])expect(read({...REPORT,...more}),JSON.stringify(more)).toBe(false);
  for(const part of ['pages','functions','starts'])for(const value of [{[MARK]:1},{other:1},{wise:1},{constructor:1},[],[1],null,'today'])expect(read({...REPORT,[part]:value}),`${part} ${JSON.stringify(value)}`).toBe(false);
  for(const value of [null,[],MARK])expect(read(value)).toBe(false);
  // Fastify refuses this name before; if it came through, nothing of it would be left.
  expect(daySchema.parse({...REPORT,pages:JSON.parse('{"today":3,"expenses":2,"__proto__":1}')})).toEqual(REPORT);
  for(const ratio of RATIOS)for(const device of DEVICES)for(const browser of BROWSERS)for(const system of SYSTEMS)for(const language of LANGUAGES)if(!read({...REPORT,ratio,device,browser,system,language}))expect.fail([ratio,device,browser,system,language].join());
 });
 it('has whole counts from one to the limit, and at least one',()=>{
  const {perEntry}=STATISTICS_LIMITS;
  for(const [n,ok] of [[1,true],[perEntry,true],[perEntry+1,false],[0,false],[-1,false],[1.5,false],['1',false],[null,false]] as const)
   for(const more of [{pages:{today:n}},{functions:{expenseAdded:n}},{starts:{longer:n}}])expect(read({...REPORT,...more}),JSON.stringify(more)).toBe(ok);
  const nothing={pages:{},functions:{},starts:{}};expect(read({...REPORT,...nothing})).toBe(false);expect(dayReport(nothing,REPORT)).toBeNull();
  for(const more of [{pages:{plan:1}},{functions:{stayAdded:1}},{starts:{under1s:1}}])expect(dayReport({...nothing,...more},REPORT)).toEqual({...REPORT,...nothing,...more});
 });
 it('fits into the body limit at its largest',()=>{
  const all=(names:readonly string[])=>Object.fromEntries(names.map(name=>[name,STATISTICS_LIMITS.perEntry]));
  const largest={pages:all(PAGES),functions:all(FUNCTIONS),starts:all(START_STEPS),width:8000,height:8000,ratio:1.25,device:'computer',browser:'firefox',system:'android',language:'en',installed:false};
  expect(read(largest)).toBe(true);expect(Buffer.byteLength(JSON.stringify(largest))).toBeLessThan(STATISTICS_LIMITS.body*.8);
 });
 it('needs a plain yes or no as the answer',()=>{
  for(const statistics of [true,false])expect(statisticsAnswerSchema.parse({statistics})).toEqual({statistics});
  for(const value of [{},{statistics:null},{statistics:'yes'},{statistics:true,at:1}])expect(statisticsAnswerSchema.safeParse(value).success).toBe(false);
 });
});

describe('what is counted',()=>{
 it('comes from closed lists that say nothing about Wise, not even that something is missing',()=>{
  expect(PAGES).toEqual(SCREENS.filter(x=>!['signIn','reports','crash','other'].includes(x)));
  for(const [kind,names] of Object.entries(STATISTICS))expect(new Set(names).size,kind).toBe(names.length);
  for(const name of [...PAGES,...FUNCTIONS])expect(name).not.toMatch(/wise|bank|link|other|total/i);
  for(const name of ['other','signIn','wise',MARK,undefined])expect(isPage(name)).toBe(false);
  expect(isPage('today')).toBe(true);
 });
 it('is read back from the device without anything that does not belong there',()=>{
  const nothing={pages:{},functions:{},starts:{}};
  for(const value of [undefined,null,MARK,[],{pages:MARK,functions:null,starts:[1]},{pages:{today:0,plan:-1,packing:1.5,shopping:'2',people:NaN}}])expect(readCounted(value)).toEqual(nothing);
  expect(readCounted({...COUNTED,account:MARK,pages:{today:3,expenses:2,[MARK]:1,wise:1,other:1}})).toEqual(COUNTED);
  expect(readCounted({pages:{today:1e9}}).pages).toEqual({today:STATISTICS_LIMITS.perEntry});
 });
 it('goes up by one, to the limit and only for a known name, and leaves the old day alone',()=>{
  const once=countOne(readCounted(null),'pages','today');expect(once).toEqual({pages:{today:1},functions:{},starts:{}});
  expect(countOne(countOne(once,'pages','today'),'starts','under1s')).toEqual({pages:{today:2},functions:{},starts:{under1s:1}});expect(once.pages).toEqual({today:1});
  const full=readCounted({functions:{expenseAdded:STATISTICS_LIMITS.perEntry}});expect(countOne(full,'functions','expenseAdded')).toEqual(full);
  for(const name of ['other','wise','constructor','__proto__',MARK])expect(countOne(once,'pages',name as 'today')).toEqual(once);
 });
 it('has a step for every start time',()=>{
  expect(START_STEPS).toEqual(['under1s','under2s','under3s','under5s','under10s','longer']);
  for(const [ms,step] of [[0,'under1s'],[999.9,'under1s'],[1000,'under2s'],[2999,'under3s'],[3000,'under5s'],[9999,'under10s'],[10_000,'longer'],[1e9,'longer']] as const)expect(startStep(ms),`${ms}`).toBe(step);
  for(const ms of [-1,NaN,Infinity])expect(startStep(ms)).toBeNull();
 });
 it('names a change to a trip by what was there before',()=>{
  const save=(entity:string,value:object,before?:object)=>functionOf({entity,action:'save',value} as never,before),had={id:MARK};
  expect([['family',{}],['person',{}],['event',{}],['stay',{bookingExpense:{}}],['leg',{}],['transport',{}],['gear',{packed:true}],['shopping',{done:true}],['payment',{}]].map(([entity,value])=>save(entity as string,value as object)))
   .toEqual(['familyAdded','personAdded','planEntryAdded','stayAdded','legAdded','transportAdded','packingItemAdded','shoppingItemAdded','repaymentRecorded']);
  for(const entity of ['family','person','event','stay','leg','transport','gear','shopping','payment'])expect(save(entity,{},had),entity).toBeNull();
  expect(save('family',{solo:true})).toBeNull();expect(save('trip',{archived:true},had)).toBe('tripChanged');
  for(const [entity,field,name] of [['gear','packed','packingItemTicked'],['shopping','done','shoppingItemTicked']]){
   expect(save(entity,{[field]:true},{[field]:false})).toBe(name);
   for(const [next,old] of [[true,true],[false,true],[false,false]])expect(save(entity,{[field]:next},{[field]:old})).toBeNull();
  }
  expect(save('expense',{status:'posted',receiptIds:[]})).toBe('expenseAdded');expect(save('expense',{status:'posted',receiptIds:['r']})).toBe('receiptSaved');
  expect(save('expense',{status:'posted',receiptIds:['r']},had)).toBe('expenseChanged');expect(save('expense',{status:'void',receiptIds:['r']},had)).toBe('expenseVoided');
  expect(functionOf({entity:'expense',action:'resolve',value:{}},had)).toBe('duplicateAnswered');
  for(const entity of ['expense','payment','gear','stay'] as const)expect(functionOf({entity,action:'delete',value:had},had)).toBeNull();
 });
 it('is taken apart, so that only a window stays together',()=>{
  const {counts,window,...rest}=takeApart(REPORT);
  expect(window).toEqual(WINDOW);expect(Object.keys(window)).toEqual(WINDOW_FIELDS);expect(rest).toEqual({});
  expect(counts).toEqual([
   {kind:'page',name:'today',count:3},{kind:'page',name:'expenses',count:2},{kind:'function',name:'expenseAdded',count:2},{kind:'start',name:'under2s',count:1},
   {kind:'browser',name:'safari',count:1},{kind:'system',name:'ios',count:1},{kind:'language',name:'de',count:1},{kind:'installed',name:'app',count:1}]);
  expect(takeApart({...REPORT,installed:false}).counts.at(-1)).toEqual({kind:'installed',name:'tab',count:1});
  expect([...new Set(counts.map(x=>x.kind))]).toEqual(STATISTIC_KINDS);
  for(const {kind,name} of counts)expect(STATISTICS[kind] as readonly string[]).toContain(name);
 });
});

describe('the tested sizes',()=>{
 it('are those of playwright.config.ts',()=>{
  const sizes=config.projects!.filter(x=>x.testDir==='tests/e2e').map(x=>x.use!.viewport!),text=(list:readonly {width:number;height:number}[])=>[...new Set(list.map(x=>`${x.width}x${x.height}`))].sort();
  expect(sizes.every(Boolean)).toBe(true);expect(sizes.length).toBeGreaterThan(5);
  expect(text(TESTED_SIZES)).toEqual(text(sizes));expect(TESTED_SIZES).toHaveLength(text(sizes).length);
 });
 it('are near to a size like them, also after rounding',()=>{
  for(const {width,height} of TESTED_SIZES)expect(isTested(dayReport(COUNTED,{...RUNS,width,height,ratio:1,device:'computer'})!)).toBe(true);
  expect(isTested({width:380,height:670})).toBe(true);
  for(const [width,height] of [[320,570],[660,390],[1920,1080],[390,1200]])expect(isTested({width,height}),`${width}x${height}`).toBe(false);
 });
});

describe('the routes',()=>{
 it('have a pattern where the trace of feedback may name them',()=>{
  const named=[['PUT',monitoringPaths.answer],['GET',monitoringPaths.crashes],['DELETE',monitoringPaths.crash('a/b')],['GET',monitoringPaths.statistics]].map(([method,path])=>{const x=routeOf(method,path);return `${x.method} ${x.route}`;});
  expect(named).toEqual(ROUTES.filter(x=>/crashes|statistics/.test(x)));
 });
 it('do not tell from somebody\'s feedback that they sent a crash or a day of use',()=>{
  for(const path of [monitoringPaths.sendCrash,monitoringPaths.sendDay])expect(routeOf('POST',path)).toEqual({method:null,route:'other'});
 });
});

describe('the tables',()=>{
 const columns=(db:DatabaseSync,table:string)=>(db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all() as {name:string}[]).map(x=>x.name);
 const rows=(db:DatabaseSync,table:string)=>(db.prepare(`SELECT count(*) n FROM ${table}`).get() as {n:number}).n;
 const crash=(db:DatabaseSync,id:string,place:string)=>db.prepare(`INSERT INTO client_crashes(id,kind,class,place,positions,known,count,first,last,screen,browser,system) VALUES(?,'error','Error',?,'[]',1,1,1,1,'today','other','other')`).run(id,place);
 const size=(db:DatabaseSync,week:string)=>db.prepare("INSERT INTO window_counts(week,width,height,ratio,device,count) VALUES(?,390,660,1.25,'phone',1)").run(week);
 const counted=(db:DatabaseSync,week:string,kind:string,name:string)=>db.prepare('INSERT INTO statistic_counts(week,kind,name,count) VALUES(?,?,?,1)').run(week,kind,name);
 const user={id:'u',email:'u@example.com',name:'U',admin:false};
 it('have no account beside a crash or a count, and no time beside a count',()=>{
  const db=new DatabaseSync(':memory:');new Store(db);
  expect(columns(db,'client_crashes')).toEqual(['id','kind','class','place','positions','known','count','first','last','first_build','last_build','screen','browser','system']);
  expect(columns(db,'statistic_counts')).toEqual(['week','kind','name','count']);expect(columns(db,'window_counts')).toEqual(['week',...WINDOW_FIELDS,'count']);expect(columns(db,'statistic_answers')).toEqual(['user_id','yes']);
 });
 it('add up a week, keep no order in which counts came in, and take no window more than the limit',()=>{
  const db=new DatabaseSync(':memory:'),store=new Store(db),week='2026-12-21',{counts,window}=takeApart(REPORT);
  const inOrder=(table:string,columns:string)=>(db.prepare(`SELECT ${columns} x FROM ${table} ORDER BY rowid`).all() as {x:string|number}[]).map(({x})=>x);
  for(let i=0;i<2;i++){for(const {kind,name,count} of counts)store.countStatistic(week,kind,name,count);store.countWindow(week,window,1);}
  store.countStatistic('2026-12-28','page','today',1);
  expect(db.prepare("SELECT week,count FROM statistic_counts WHERE kind='page' AND name='today' ORDER BY week").all()).toEqual([{week,count:6},{week:'2026-12-28',count:1}]);
  expect(rows(db,'statistic_counts')).toBe(counts.length+1);expect(db.prepare('SELECT * FROM window_counts').all()).toEqual([{week,...WINDOW,count:2}]);
  for(let i=1;i<=STATISTICS_LIMITS.windowsPerWeek;i++)store.countWindow(week,{...WINDOW,width:1000+10*i},1);
  expect(rows(db,'window_counts')).toBe(STATISTICS_LIMITS.windowsPerWeek);store.countWindow(week,window,1);store.countWindow('2026-12-28',{...WINDOW,width:8000},1);
  expect(db.prepare('SELECT count FROM window_counts WHERE week=? AND width=390').get(week)).toEqual({count:3});expect(rows(db,'window_counts')).toBe(STATISTICS_LIMITS.windowsPerWeek+1);
  const widths=inOrder('window_counts','width') as number[];expect(widths).not.toEqual([...widths].sort((a,b)=>a-b));
  for(const name of PAGES)store.countStatistic('2027-01-04','page',name,1);
  const names=inOrder('statistic_counts',"CASE week WHEN '2027-01-04' THEN name END").filter(Boolean);expect(names).toHaveLength(PAGES.length);expect(names).not.toEqual(PAGES);
 });
 it('keep one row for equal crashes, and one for a window or a name in a week',()=>{
  const db=new DatabaseSync(':memory:');new Store(db);
  crash(db,'a',AT);crash(db,'b','');expect(()=>crash(db,'c',AT)).toThrow(/UNIQUE/);expect(()=>crash(db,'d','')).toThrow(/UNIQUE/);
  size(db,'2026-12-21');size(db,'2026-12-28');expect(()=>size(db,'2026-12-21')).toThrow(/UNIQUE/);
  counted(db,'2026-12-21','page','expense');counted(db,'2026-12-21','page','today');counted(db,'2026-12-28','page','today');expect(()=>counted(db,'2026-12-21','page','today')).toThrow(/UNIQUE/);
 });
 it('tell the answer with the account, which takes it along when it goes',()=>{
  const db=new DatabaseSync(':memory:'),store=new Store(db);store.registerUser(user);store.registerUser({...user,id:'v',email:'v@example.com'});
  expect(store.userById('u')).toEqual(user);
  for(const statistics of [true,false]){store.setStatistics('u',statistics);expect(new Store(db).userByEmail(user.email)).toEqual({...user,statistics});}
  store.setStatistics('v',true);expect(()=>store.setStatistics('nobody',true)).toThrow(/FOREIGN KEY/);
  // Signing in again keeps it.
  store.addUser({...user,name:'New'});expect(store.userById('u')).toEqual({...user,name:'New',statistics:false});
  db.exec("DELETE FROM users WHERE id='u'");expect(db.prepare('SELECT user_id FROM statistic_answers').all()).toEqual([{user_id:'v'}]);
  crash(db,'a',AT);size(db,'2026-12-21');counted(db,'2026-12-21','page','today');store.resetForTests();
  for(const table of ['client_crashes','statistic_counts','window_counts','statistic_answers'])expect(rows(db,table),table).toBe(0);
 });
});
