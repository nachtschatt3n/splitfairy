import {z} from 'zod';
import {crashClass} from './crash.js';
import {BROWSERS,buildName,oneOf,places,record,REPORT_LIMITS,SCREENS,SYSTEMS} from './reports.js';

/** Crash reports and screen sizes (docs/architecture/decisions/018-feedback-and-monitoring.md). Neither carries an account. What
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

export const SIZE_LIMITS={
 body:256,
 /** Of a side, in CSS pixels. */
 min:200,max:8000,step:10,
 /** Different combinations in a week. */
 perWeek:300,days:90,
 /** For each account, on all its devices. */
 perDay:30,
} as const;
export const DEVICES=['phone','tablet','computer'] as const;
export type DeviceKind=typeof DEVICES[number];
/** Zoom in a browser makes any number, so the nearest of these is counted. */
export const RATIOS=[1,1.25,1.5,1.75,2,2.5,3,3.5,4] as const;
const side=z.number().min(SIZE_LIMITS.min).max(SIZE_LIMITS.max).multipleOf(SIZE_LIMITS.step);
/** `POST /api/v1/screens`, signed in. The answer is 204, or 403 `SCREENS_NOT_ALLOWED` without a yes. */
export const sizeSchema=z.strictObject({width:side,height:side,ratio:z.literal(RATIOS),device:z.enum(DEVICES)});
export type SizeInput=z.infer<typeof sizeSchema>;
/** The privacy text names every one. */
export const SIZE_FIELDS=Object.keys(sizeSchema.shape) as (keyof SizeInput)[];
/** What the app sends for a window, or null for one outside the limits. */
export function windowSize(width:number,height:number,ratio:number,device:DeviceKind):SizeInput|null{
 const round=(value:number)=>Math.round(value/SIZE_LIMITS.step)*SIZE_LIMITS.step;
 const near=RATIOS.reduce((best,x)=>Math.abs(x-ratio)<Math.abs(best-ratio)?x:best);
 return sizeSchema.safeParse({width:round(width),height:round(height),ratio:near,device}).data??null;
}
/** One combination over all weeks that are kept (`week` in the table is the Monday in UTC, as YYYY-MM-DD). `days` are days of use, not people or devices. */
export type SizeCount=SizeInput&{days:number};
/** `GET /api/v1/admin/screens`: the most used first, at most `REPORT_LIMITS.listed`. `total` counts all combinations. */
export type SizeList={sizes:SizeCount[];total:number};
/** `PUT /api/v1/me/screens`, the answer to the question. It returns the changed `User`, and every other answer with a `User`
 *  carries `screens` too, so the app needs no request of its own to know whether it was answered. */
export const screensAnswerSchema=z.strictObject({screens:z.boolean()});
export type ScreensAnswer=z.infer<typeof screensAnswerSchema>;

/** The windows of the projects in playwright.config.ts that run tests/e2e. A test compares them. */
export const TESTED_SIZES:readonly {width:number;height:number}[]=[
 {width:393,height:659},{width:412,height:839},{width:734,height:343},{width:834,height:1194},{width:1194,height:834},
 {width:1024,height:768},{width:1280,height:800},{width:1366,height:900},{width:1440,height:900},
];
/** Whether a tested window is near: the width decides the layout, so it may differ by a tenth, and the height by a fifth. */
export const isTested=({width,height}:{width:number;height:number})=>TESTED_SIZES.some(x=>Math.abs(x.width-width)<=x.width*.1&&Math.abs(x.height-height)<=x.height*.2);

/** The addresses without `/api/v1`. */
export const monitoringPaths={
 sendCrash:'/crashes',sendSize:'/screens',answer:'/me/screens',
 crashes:'/admin/crashes',crash:(id:string)=>`/admin/crashes/${encodeURIComponent(id)}`,sizes:'/admin/screens',
};
