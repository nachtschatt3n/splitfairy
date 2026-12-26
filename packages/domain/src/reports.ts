import {z} from 'zod';
import {crashClass} from './crash.js';
import {ERRORS} from './errors.js';

/** Feedback from people with an account (docs/architecture/decisions/018-feedback-and-monitoring.md). What a report carries is
 *  decided here and nowhere else: the form, the check on the server and the test of the privacy text all read these lists. */
export const REPORT_LIMITS={
 /** Characters, as `maxlength` counts them. */
 text:2000,
 /** For each account. */
 perHour:10,
 days:180,
 /** The newest are kept. */
 screens:10,requests:10,errors:5,positions:5,
 /** The JPEG itself, before base64, and its long side in pixels. */
 pictureBytes:300_000,pictureSide:1280,pictureWaitMs:4000,
 /** All stored pictures together, and how many for each account. */
 picturesBytes:20_000_000,picturesEach:20,
 /** The body of a whole report: the picture in base64, the text and the technical part. */
 body:450_000,
 /** Reports in one answer of the overview. */
 listed:200,
} as const;
/** Where the administrator reads reports. The mail links to it. */
export const REPORTS_PATH='/account/reports';
export const FEEDBACK_KINDS=['problem','idea'] as const;
export type FeedbackKind=typeof FEEDBACK_KINDS[number];

/** What a person has in front of them: a section, a page or an open form. Never a title. The Wise form has no name of its
 *  own: it reports the screen below it. */
export const SCREENS=['signIn','trips','account','reports','crash',
 'today','plan','packing','shopping','expenses','balances','people',
 'add','newTrip','tripSettings','invite','person','family','name','event','stay','leg','photo','transport','packingItem','shoppingItem',
 'newExpense','expense','duplicate','repayment','scan','receipt','other'] as const;
export type Screen=typeof SCREENS[number];
export const isScreen=(value:unknown):value is Screen=>SCREENS.includes(value as Screen);

/** Every request of the app, by the pattern the server knows it by. The links to Wise are missing on purpose: nobody may tell
 *  from a report or a log line that somebody has them (decision 014). Crash reports and statistics are missing too: beside
 *  an account they would tell whose they are (monitoring.ts). The app sends those without `request` in api.ts. */
export const ROUTES=[
 'GET /api/v1/me','PUT /api/v1/me','GET /api/v1/config',
 'PUT /api/v1/me/statistics',
 'GET /api/v1/me/tokens','POST /api/v1/me/tokens','DELETE /api/v1/me/tokens/:id',
 'POST /api/v1/auth/request','POST /api/v1/auth/verify','POST /api/v1/auth/magic/peek','POST /api/v1/auth/magic','POST /api/v1/auth/logout',
 'POST /api/v1/admin/magic-links','GET /api/v1/admin/usage','GET /api/v1/admin/settings','PUT /api/v1/admin/settings',
 'GET /api/v1/invites','POST /api/v1/invites/:id/accept','POST /api/v1/invites/:id/decline',
 'GET /api/v1/trips','POST /api/v1/trips','GET /api/v1/trips/:tripId','DELETE /api/v1/trips/:tripId',
 'POST /api/v1/trips/:tripId/commands','GET /api/v1/trips/:tripId/expenses/:expenseId/revisions','PUT /api/v1/trips/:tripId/picture',
 'POST /api/v1/trips/:tripId/invites','PUT /api/v1/trips/:tripId/members/:email','DELETE /api/v1/trips/:tripId/members/:email',
 'POST /api/v1/trips/:tripId/receipts','POST /api/v1/trips/:tripId/receipts/merge','POST /api/v1/trips/:tripId/receipts/:receiptId/:action',
 'POST /api/v1/trips/:tripId/photos','GET /api/v1/trips/:tripId/photos/:photoId','DELETE /api/v1/trips/:tripId/photos/:photoId',
 'POST /api/v1/trips/:tripId/files','GET /api/v1/trips/:tripId/files/:fileId','DELETE /api/v1/trips/:tripId/files/:fileId',
 'GET /api/v1/places',
 'GET /api/v1/rates',
 'POST /api/v1/feedback','DELETE /api/v1/feedback/:submission',
 'GET /api/v1/admin/feedback','GET /api/v1/admin/feedback/:id/picture','PATCH /api/v1/admin/feedback/:id','DELETE /api/v1/admin/feedback/:id',
 'GET /api/v1/admin/crashes','DELETE /api/v1/admin/crashes/:id','GET /api/v1/admin/statistics',
] as const;
export type RoutePattern={method:string|null;route:string};
const OTHER:RoutePattern={method:null,route:'other'};
const known=new Set<string>(ROUTES);
const matchers=ROUTES.map(entry=>{const [method,route]=entry.split(' ');return {method,route,match:new RegExp(`^${route.replace(/:\w+/g,'[^/]+')}$`)};});
/** The pattern of a request of the app. `path` is what `request` in api.ts gets, without `/api/v1`; a query is ignored. */
export function routeOf(method:string|undefined,path:string):RoutePattern{
 const address=`/api/v1${path.split(/[?#]/)[0]}`,verb=(method??'GET').toUpperCase();
 const found=matchers.find(x=>x.method===verb&&x.match.test(address));
 return found?{method:found.method,route:found.route}:OTHER;
}
/** What the log may say about a request: `url` is the pattern of the server (`request.routeOptions.url`), never the address. */
export const loggedRoute=(method:string,url:string|undefined):RoutePattern=>!url||/wise/i.test(url)?OTHER:{method,route:url};

type Read<T>=(value:unknown)=>T;
/** Reads exactly these fields. Whatever is missing or broken gets the empty value of its field, and everything else is left out. */
export const record=<F extends Record<string,Read<unknown>>>(fields:F)=>(value:unknown):{[K in keyof F]:ReturnType<F[K]>}=>{
 const from=value&&typeof value==='object'?value as Record<string,unknown>:{};
 return Object.fromEntries(Object.entries(fields).map(([name,read])=>[name,read(Object.hasOwn(from,name)?from[name]:undefined)])) as {[K in keyof F]:ReturnType<F[K]>};
};
/** The newest `max` entries; one that `read` cannot use is left out. */
const newest=<T>(max:number,read:Read<T|null>):Read<T[]>=>value=>Array.isArray(value)?value.slice(-max).map(read).filter((x):x is Awaited<T>&T=>x!==null):[];
export const matching=(pattern:RegExp):Read<string|null>=>value=>typeof value==='string'&&pattern.test(value)?value:null;
export const oneOf=<T extends string>(values:readonly T[]):Read<T|'other'>=>value=>values.includes(value as T)?value as T:'other';
const within=(min:number,max:number,places=0):Read<number|null>=>value=>typeof value==='number'&&value>=min&&value<=max?Number(value.toFixed(places)):null;
const isObject=(value:unknown)=>!!value&&typeof value==='object'&&!Array.isArray(value);

export const buildName=matching(/^[\w-]{1,40}$/);
export const BROWSERS=['chrome','edge','firefox','safari','samsung','other'] as const;
export const SYSTEMS=['android','ios','linux','macos','windows','other'] as const;
const text:Read<string|null>=value=>typeof value==='string'?value:null;
const requestFields={
 method:text,route:text,
 /** null: no answer. */
 status:within(100,599),ms:within(0,3_600_000),
 /** `X-Request-Id`, only for an answer of 500 or more: no other request has a line in the log. */
 id:matching(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/),
};
/** `file:line:column` in the app's own bundle, the place of the error first. */
export function places(value:unknown):string[]{return Array.isArray(value)?newest(REPORT_LIMITS.positions,position)(value.slice(0,REPORT_LIMITS.positions)):[];}
const errorFields={
 class:crashClass,
 at:places,
};
const file=matching(/^[\w-]{1,60}\.js:\d{1,7}:\d{1,7}$/);
function position(value:unknown){const at=file(value);return at&&!/^wise/i.test(at)?at:null;}
export type RequestTrace={method:string|null;route:string;status:number|null;ms:number|null;id:string|null};
export type ErrorTrace={class:string;at:string[]};
function readRequest(value:unknown):RequestTrace|null{
 if(!isObject(value))return null;
 const {method,route,status,ms,id}=record(requestFields)(value);
 if(!known.has(`${method} ${route}`))
  // Saving a link answers 201 and a refused one 400, which reading them never does. Only the kind of answer is kept.
  return {...OTHER,status:status===null?null:Math.floor(status/100)*100,ms,id:status!==null&&status>=500?id:null};
 return {method,route:route!,status,ms,id:status!==null&&status>=500?id:null};
}
/** One entry of the last requests. `status` is null when no answer came. */
export const requestTrace=(method:string|undefined,path:string,status:number|null,ms:number,id?:string|null):RequestTrace=>readRequest({...routeOf(method,path),status,ms,id})!;
/** The class of an error and its positions, never its message. `at` is what the browser's stack was reduced to. */
export const errorTrace=(name:unknown,at:readonly string[]):ErrorTrace=>record(errorFields)({class:name,at});

const technicalFields={
 /** The screen the report is about: the one below the feedback form, or the one that crashed. */
 screen:oneOf(SCREENS),
 /** Oldest first. */
 screens:newest<Screen>(REPORT_LIMITS.screens,value=>isScreen(value)?value:null),
 requests:newest(REPORT_LIMITS.requests,readRequest),
 errors:newest<ErrorTrace>(REPORT_LIMITS.errors,value=>isObject(value)?record(errorFields)(value):null),
 /** As `runningBuild` names it; null in development. */
 build:buildName,
 browser:oneOf(BROWSERS),system:oneOf(SYSTEMS),
 /** The window in CSS pixels, and its pixel ratio. */
 width:within(1,20_000),height:within(1,20_000),ratio:within(.1,20,2),
 /** Installed as an app, or in a tab. */
 installed:(value:unknown)=>typeof value==='boolean'?value:null,
};
export type Technical={[K in keyof typeof technicalFields]:ReturnType<typeof technicalFields[K]>};
export type TechnicalField=keyof Technical;
/** The fields of the technical part. The form lists them, and the privacy text names every one. */
export const TECHNICAL_FIELDS=Object.keys(technicalFields) as TechnicalField[];
export const REQUEST_FIELDS=Object.keys(requestFields) as (keyof RequestTrace)[];
export const ERROR_FIELDS=Object.keys(errorFields) as (keyof ErrorTrace)[];
/** What is sent along with the text and the picture. */
export const SENT_ALONG=['account',...TECHNICAL_FIELDS] as const;
/** Cuts a technical part to size, whatever it is. Never refuses: a report must not fail because of what the app adds to it. */
export const readTechnical:(value:unknown)=>Technical=record(technicalFields);

/** Made once by the form, so that sending again never makes a second report. */
export const submissionSchema=z.uuid().toLowerCase();
export const feedbackSchema=z.strictObject({
 submission:submissionSchema,kind:z.enum(FEEDBACK_KINDS),
 text:z.string().trim().min(1,ERRORS.FEEDBACK_EMPTY).max(REPORT_LIMITS.text,ERRORS.FEEDBACK_TOO_LONG),
 technical:z.unknown().optional().transform(readTechnical),
 /** A JPEG in base64. Checked apart: a picture that cannot be kept never costs the report. */
 picture:z.string().nullish(),
});
/** `POST /api/v1/feedback`, as the app sends it. */
export type FeedbackInput={submission:string;kind:FeedbackKind;text:string;technical:Technical;picture?:string|null};
/** `none`: none was sent. `full`: no room for it. `refused`: not a picture the server takes. The report is stored in any case. */
export type PictureResult='kept'|'none'|'full'|'refused';
export type FeedbackAnswer={number:string;picture:PictureResult};
/** `PATCH /api/v1/admin/feedback/:id`. The answer is the changed `Report`. */
export const reportPatchSchema=z.strictObject({done:z.boolean()});
export type ReportPatch=z.infer<typeof reportPatchSchema>;
/** One report in the overview, complete but for its picture, which is loaded by itself. `number` is the `:id` of its routes.
 *  `sender` is null if the account is gone. */
export type Report={number:string;kind:FeedbackKind;text:string;technical:Technical;picture:boolean;createdAt:string;doneAt:string|null;sender:{name:string;email:string}|null};
/** `GET /api/v1/admin/feedback`: open reports first, then newest first, at most `REPORT_LIMITS.listed`. The two numbers count all. */
export type ReportList={reports:Report[];open:number;total:number};
/** The addresses as `request` in api.ts takes them. */
export const feedbackPaths={
 send:'/feedback',takeBack:(submission:string)=>`/feedback/${encodeURIComponent(submission)}`,
 list:'/admin/feedback',report:(number:string)=>`/admin/feedback/${encodeURIComponent(number)}`,picture:(number:string)=>`/admin/feedback/${encodeURIComponent(number)}/picture`,
};

/** Without 0 O Q D, 1 I L, 2 Z, 5 S, 6 G, 8 B and U V: a number is read out and typed. */
export const NUMBER_ALPHABET='3479ACEFHJKMNPRTWXY';
export const REPORT_NUMBER=new RegExp(`^SF-[${NUMBER_ALPHABET}]{8}$`);
/** There are about 17 billion. The table refuses a number twice, so the caller tries again then. */
export const newReportNumber=()=>`SF-${Array.from(crypto.getRandomValues(new Uint32Array(8)),n=>NUMBER_ALPHABET[n%NUMBER_ALPHABET.length]).join('')}`;
