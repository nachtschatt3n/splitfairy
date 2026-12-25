import {z} from 'zod';
import {crashClass} from './crash.js';
import {LANGUAGES} from './language.js';
import type {Command} from './model.js';
import {BROWSERS,buildName,oneOf,places,record,REPORT_LIMITS,SCREENS,SYSTEMS,type Screen} from './reports.js';

/** Crash reports and how the app is used (docs/architecture/decisions/018-feedback-and-monitoring.md). Neither carries an account. What
 *  they carry is decided here and nowhere else: the app, the check on the server and the test of the privacy text read these lists.
 *  Both are sent without `request` in api.ts, so that the trace in a person's feedback does not say that they were sent. */
export const CRASH_LIMITS={
 /** Bytes of a body. */
 body:1024,
 /** For each address. */
 perWindow:30,windowMinutes:15,
 /** Different crashes for each page load. */
 perLoad:5,
 /** Rows in the table, and new ones a day for the whole installation. */
 rows:500,newPerDay:100,unknownPerDay:50,days:90,
} as const;
export const CRASH_KINDS=['screen','error','promise'] as const;
export type CrashKind=typeof CRASH_KINDS[number];
const crashFields={
 class:crashClass,at:places,
 /** What was in front of the person, as in feedback. The Wise form reports the screen below it. */
 screen:oneOf(SCREENS),
 /** As `runningBuild` names it; null in development. */
 build:buildName,
 browser:oneOf(BROWSERS),system:oneOf(SYSTEMS),
};
/** `POST /api/v1/crashes`. The answer is 204, also when the crash is not stored. */
export type CrashInput={kind:CrashKind}&{[K in keyof typeof crashFields]:ReturnType<typeof crashFields[K]>};
/** The privacy text names every one. */
export const CRASH_FIELDS=['kind',...Object.keys(crashFields)] as (keyof CrashInput)[];
const readCrash=record(crashFields);
/** Without a place in the app's own files an error is not ours. The crash screen counts in any case. */
const ours=({kind,at}:CrashInput)=>kind==='screen'||at.length>0;
/** What the app sends, or null for a crash that is left out. `at` is what `positions` in trace.ts made of the stack. */
export function crashReport(kind:CrashKind,name:unknown,at:readonly string[],about:Pick<CrashInput,'screen'|'build'|'browser'|'system'>):CrashInput|null{
 const crash={kind,...readCrash({...about,class:name,at})};return ours(crash)?crash:null;
}
/** Another field or kind is refused. Any other text outside the closed lists becomes "other", and a place that is none is left out. */
export const crashSchema=z.strictObject({kind:z.enum(CRASH_KINDS),class:z.string(),at:z.array(z.string()).max(REPORT_LIMITS.positions),screen:z.string(),build:z.string().nullable(),browser:z.string(),system:z.string()})
 .transform(({kind,...rest}):CrashInput=>({kind,...readCrash(rest)})).refine(ours);
/** All crashes with the same kind, class and place. The positions, the screen, the browser and the system are those of the last one. */
export type Crash=Pick<CrashInput,'kind'|'class'>&{id:string;
 /** `path:line` in the source, or `file:line:column` in the shipped files when the source is not known; null without a place. */
 place:string|null;count:number;firstAt:string;lastAt:string;firstBuild:string|null;lastBuild:string|null}&Pick<CrashInput,'at'|'screen'|'browser'|'system'>;
/** `GET /api/v1/admin/crashes`: the last seen first, at most `REPORT_LIMITS.listed`. `total` counts all rows. */
export type CrashList={crashes:Crash[];total:number};

/** How the app is used, counted only after a yes. It is called statistics in the code, because `usage` are the totals of the
 *  installation. Whatever is counted here is named in the question; a new kind of information needs a new question. */
export const STATISTICS_LIMITS={
 body:2048,
 /** The highest count of one page, function or start time on a device and day. */
 perEntry:200,
 /** Days that an account can send in 24 hours, from all its devices. */
 perDay:10,
 /** Of a side of the window, in CSS pixels. */
 min:200,max:8000,step:10,
 /** Different windows in a week. */
 windowsPerWeek:300,days:90,
} as const;
/** Pages and open forms. Left out: what is there before anyone is signed in, the crash screen, the page only the administrator
 *  has, and "other", which would say that there was something without a name. The Wise form has none, so it is never counted. */
const NOT_COUNTED=['signIn','reports','crash','other'] as const;
export type Page=Exclude<Screen,typeof NOT_COUNTED[number]>;
export const PAGES:readonly Page[]=SCREENS.filter((screen):screen is Page=>!(NOT_COUNTED as readonly Screen[]).includes(screen));
export const isPage=(value:unknown):value is Page=>PAGES.includes(value as Page);
/** What somebody finished: saved on the device or accepted by the server, also without a connection. The links to Wise are
 *  missing on purpose, as in ROUTES, and nothing may say so: not an entry "other", and not a sum of all functions. */
export const FUNCTIONS=[
 'tripCreated','tripChanged','invitationAccepted','personInvited','familyAdded','personAdded',
 'planEntryAdded','stayAdded','legAdded','photoAdded','fileAdded',
 'transportAdded','packingItemAdded','packingItemTicked','shoppingItemAdded','shoppingItemTicked',
 /** `receiptScanned`: photos were sent. `receiptSaved`: an expense was made from them, and it is not in `expenseAdded`. */
 'receiptScanned','receiptsCombined','receiptSaved','expenseAdded','expenseChanged','expenseVoided','duplicateAnswered',
 'repaymentRecorded','statementExported','statementPrinted',
 /** Two people had changed the same thing, and somebody chose. */
 'conflictAnswered',
] as const;
export type AppFunction=typeof FUNCTIONS[number];
const ADDED:Partial<Record<Command['entity'],AppFunction>>={family:'familyAdded',person:'personAdded',event:'planEntryAdded',stay:'stayAdded',leg:'legAdded',
 transport:'transportAdded',gear:'packingItemAdded',shopping:'shoppingItemAdded',payment:'repaymentRecorded'};
/** The function a change to a trip is counted as, or null for one that is not counted. `before` is what was there, if anything. */
export function functionOf({entity,action,value}:Pick<Command,'entity'|'action'|'value'>,before?:object):AppFunction|null{
 const next=(value??{}) as Record<string,unknown>,old=before as Record<string,unknown>|undefined,ticked=(field:string)=>next[field]===true&&old?.[field]!==true;
 if(action==='resolve')return 'duplicateAnswered';
 if(action!=='save')return null;
 if(entity==='trip')return 'tripChanged';
 if(entity==='expense')return old?next.status==='void'?'expenseVoided':'expenseChanged':Array.isArray(next.receiptIds)&&next.receiptIds.length?'receiptSaved':'expenseAdded';
 // Somebody who travels alone gets a wallet along with the person.
 if(!old)return entity==='family'&&next.solo===true?null:ADDED[entity]??null;
 return entity==='gear'&&ticked('packed')?'packingItemTicked':entity==='shopping'&&ticked('done')?'shoppingItemTicked':null;
}
/** From opening the app to its first page, in milliseconds: below the number, and the last one for everything slower. */
const STARTS={under1s:1000,under2s:2000,under3s:3000,under5s:5000,under10s:10_000,longer:Infinity} as const;
export type StartStep=keyof typeof STARTS;
export const START_STEPS=Object.keys(STARTS) as StartStep[];
export const startStep=(ms:number):StartStep|null=>Number.isFinite(ms)&&ms>=0?START_STEPS.find(step=>ms<STARTS[step])!:null;

export const DEVICES=['phone','tablet','computer'] as const;
export type DeviceKind=typeof DEVICES[number];
/** Zoom in a browser makes any number, so the nearest of these is counted. */
export const RATIOS=[1,1.25,1.5,1.75,2,2.5,3,3.5,4] as const;
const side=z.number().min(STATISTICS_LIMITS.min).max(STATISTICS_LIMITS.max).multipleOf(STATISTICS_LIMITS.step);
const windowFields={width:side,height:side,ratio:z.literal(RATIOS),device:z.enum(DEVICES)};
const times=z.number().int().min(1).max(STATISTICS_LIMITS.perEntry);
/** `POST /api/v1/statistics`, signed in: one finished day of one device. The answer is 204, or 403 `STATISTICS_NOT_ALLOWED`
 *  without a yes. It names no day: the server counts it in the week in which it comes in. Any field or name outside the lists is refused. */
export const daySchema=z.strictObject({
 pages:z.partialRecord(z.enum(PAGES),times),functions:z.partialRecord(z.enum(FUNCTIONS),times),starts:z.partialRecord(z.enum(START_STEPS),times),
 ...windowFields,
 browser:z.enum(BROWSERS),system:z.enum(SYSTEMS),
 /** The one the app is shown in, not those of the device. */
 language:z.enum(LANGUAGES),
 /** As an app, or in a tab of the browser. */
 installed:z.boolean(),
}).refine(({pages,functions,starts})=>[pages,functions,starts].some(counts=>Object.keys(counts).length));
export type DayReport=z.infer<typeof daySchema>;
/** The privacy text names every one. */
export const DAY_FIELDS=Object.keys(daySchema.shape) as (keyof DayReport)[];
export type AppWindow=Pick<DayReport,keyof typeof windowFields>;
export const WINDOW_FIELDS=Object.keys(windowFields) as (keyof AppWindow)[];

/** What a device counts during a day. */
export type Counted=Pick<DayReport,'pages'|'functions'|'starts'>;
const countsOf=<T extends string>(names:readonly T[])=>(value:unknown):Partial<Record<T,number>>=>Object.fromEntries(names.flatMap(name=>{
 const n=value&&typeof value==='object'&&Object.hasOwn(value,name)?(value as Record<string,unknown>)[name]:0;
 return Number.isInteger(n)&&(n as number)>0?[[name,Math.min(n as number,STATISTICS_LIMITS.perEntry)]]:[];
})) as Partial<Record<T,number>>;
/** Reads what the device kept. Whatever is broken or outside the lists is left out, and nothing at all is an empty day. */
export const readCounted:(value:unknown)=>Counted=record({pages:countsOf(PAGES),functions:countsOf(FUNCTIONS),starts:countsOf(START_STEPS)});
/** The day with one more in `part`. A name outside the list changes nothing. */
export const countOne=<K extends keyof Counted>(counted:Counted,part:K,name:keyof Counted[K]):Counted=>{
 const had=counted[part] as Partial<Record<PropertyKey,number>>;return readCounted({...counted,[part]:{...had,[name]:(had[name]??0)+1}});
};
/** What the app sends for a finished day, or null when nothing was counted or the window is outside the limits. */
export function dayReport(counted:Counted,about:{width:number;height:number;ratio:number}&Pick<DayReport,'device'|'browser'|'system'|'language'|'installed'>):DayReport|null{
 const round=(value:number)=>Math.round(value/STATISTICS_LIMITS.step)*STATISTICS_LIMITS.step,{width,height,ratio,device,browser,system,language,installed}=about;
 const near=RATIOS.reduce((best,x)=>Math.abs(x-ratio)<Math.abs(best-ratio)?x:best);
 return daySchema.safeParse({...readCounted(counted),width:round(width),height:round(height),ratio:near,device,browser,system,language,installed}).data??null;
}

/** Everything but the window, each kind counted by itself. `page`, `function` and `start` count how often, the others days of use. */
export const STATISTICS={page:PAGES,function:FUNCTIONS,start:START_STEPS,browser:BROWSERS,system:SYSTEMS,language:LANGUAGES,installed:['app','tab']} as const;
export type StatisticKind=keyof typeof STATISTICS;
export type StatisticName<K extends StatisticKind=StatisticKind>=typeof STATISTICS[K][number];
export const STATISTIC_KINDS=Object.keys(STATISTICS) as StatisticKind[];
export type Statistic<K extends StatisticKind=StatisticKind>={name:StatisticName<K>;count:number};
/** Takes a day apart, so that nothing stored says what belongs together: rows of `statistic_counts`, and one of `window_counts`. */
export function takeApart({pages,functions,starts,width,height,ratio,device,browser,system,language,installed}:DayReport):{counts:{kind:StatisticKind;name:StatisticName;count:number}[];window:AppWindow}{
 const parts:Record<StatisticKind,object>={page:pages,function:functions,start:starts,browser:{[browser]:1},system:{[system]:1},language:{[language]:1},installed:{[installed?'app':'tab']:1}};
 return {counts:STATISTIC_KINDS.flatMap(kind=>Object.entries(parts[kind]).map(([name,count])=>({kind,name:name as StatisticName,count:count as number}))),window:{width,height,ratio,device}};
}
/** One window over all weeks that are kept (`week` in the tables is the Monday in UTC, as YYYY-MM-DD). `days` are days of use, not people or devices. */
export type WindowCount=AppWindow&{days:number};
/** `GET /api/v1/admin/statistics`, over the weeks that are kept. In `counts` the most used come first, equal ones in the order of
 *  STATISTICS, and what was never counted is missing. The windows: the most used first, at most `REPORT_LIMITS.listed`; `windowsTotal`
 *  counts all combinations. There is no sum over pages or functions on purpose (see FUNCTIONS). */
export type StatisticsList={counts:{[K in StatisticKind]:Statistic<K>[]};windows:WindowCount[];windowsTotal:number};
/** `PUT /api/v1/me/statistics`, the answer to the question. It returns the changed `User`, and every other answer with a `User`
 *  carries `statistics` too, so the app needs no request of its own to know whether it was answered. */
export const statisticsAnswerSchema=z.strictObject({statistics:z.boolean()});
export type StatisticsAnswer=z.infer<typeof statisticsAnswerSchema>;

/** The windows of the projects in playwright.config.ts that run tests/e2e. A test compares them. */
export const TESTED_SIZES:readonly {width:number;height:number}[]=[
 {width:393,height:659},{width:412,height:839},{width:734,height:343},{width:834,height:1194},{width:1194,height:834},
 {width:1024,height:768},{width:1280,height:800},{width:1366,height:900},{width:1440,height:900},
];
/** Whether a tested window is near: the width decides the layout, so it may differ by a tenth, and the height by a fifth. */
export const isTested=({width,height}:{width:number;height:number})=>TESTED_SIZES.some(x=>Math.abs(x.width-width)<=x.width*.1&&Math.abs(x.height-height)<=x.height*.2);

/** The addresses without `/api/v1`. */
export const monitoringPaths={
 sendCrash:'/crashes',sendDay:'/statistics',answer:'/me/statistics',
 crashes:'/admin/crashes',crash:(id:string)=>`/admin/crashes/${encodeURIComponent(id)}`,statistics:'/admin/statistics',
};
