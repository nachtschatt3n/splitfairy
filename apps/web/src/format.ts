import {formatCurrency as format} from '../../../packages/domain/src/currency.js';
import {PAID_CURRENCIES,type PaidCurrency} from '../../../packages/domain/src/model.js';
import {getLanguage} from './language.js';

/** Everything that is written differently per language: amounts, numbers, dates, times and lists. */
const german=()=>getLanguage()==='de';
const locale=()=>german()?'de-DE':'en-GB';
/** An amount in cents with its currency: €1,234.50 or 1.234,50 €. Only the number for a receipt whose currency nobody has named yet (''). */
export const formatCurrency=(cents:number,currency:PaidCurrency|''|undefined)=>currency===''?money(cents):format(cents,currency,getLanguage());
/** An amount in a currency of a bank statement, which can be any: 5.000,00 JPY. Always hundredths, as the statement has them. */
export const statementAmount=(cents:number,currency:string)=>(PAID_CURRENCIES as readonly string[]).includes(currency)?formatCurrency(cents,currency as PaidCurrency)
 :new Intl.NumberFormat(locale(),{style:'currency',currency,currencyDisplay:'code',minimumFractionDigits:2,maximumFractionDigits:2}).format(cents/100);
/** A currency in words: Swiss Franc or Schweizer Franken. */
export const currencyName=(currency:PaidCurrency)=>new Intl.DisplayNames(locale(),{type:'currency'}).of(currency)??currency;
/** A plain number, e.g. a rate or a percentage: 0.92 or 0,92. Also for filling in a field, which reads both. */
export const number=(n:number)=>german()?String(n).replace('.',','):String(n);
/** An amount in cents as it stands in an input or a placeholder: 1234.50 or 1234,50. Never grouped. */
export const money=(cents:number)=>german()?(cents/100).toFixed(2).replace('.',','):(cents/100).toFixed(2);

/** The traveller's local calendar day (UTC would be yesterday just after midnight in Europe). */
export const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
/** How dates and times are shown. Kept on this device for now (later per user); German style by default. */
export type DisplaySettings={date:'dmy'|'written'|'iso';time:'24h'|'12h'};
const DISPLAY_KEY='splitfairy-display';
let display:DisplaySettings=(()=>{try{const saved=JSON.parse(localStorage.getItem(DISPLAY_KEY)??'{}');return {date:['dmy','written','iso'].includes(saved.date)?saved.date:'dmy',time:saved.time==='12h'?'12h':'24h'};}catch{return {date:'dmy',time:'24h'};}})();
export const getDisplay=()=>display;
export function setDisplay(next:DisplaySettings){display=next;try{localStorage.setItem(DISPLAY_KEY,JSON.stringify(next));}catch{/* private mode: the setting lasts until reload */}}

const pad=(n:number)=>String(n).padStart(2,'0');
const noon=(iso:string)=>new Date(`${iso}T12:00:00`);
/** A day's short weekday: Sat or Sa. */
export const weekday=(iso:string)=>noon(iso).toLocaleDateString(locale(),{weekday:'short'});
/** A day's short month: Oct or Okt. */
export const month=(iso:string)=>noon(iso).toLocaleDateString(locale(),{month:'short'});
/** A day as "Sat 03.10.26" (or "Sat 3 Oct" / "Sat 2026-10-03", per the display setting). */
export const fmt=(iso:string)=>{
 const d=noon(iso);if(Number.isNaN(d.getTime()))return '';
 if(display.date==='written')return new Intl.DateTimeFormat(locale(),{weekday:'short',day:'numeric',month:'short'}).format(d);
 if(display.date==='iso')return `${weekday(iso)} ${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
 return `${weekday(iso)} ${pad(d.getDate())}.${pad(d.getMonth()+1)}.${String(d.getFullYear()).slice(2)}`;
};
/** A clock time "HH:MM" as 20:30 or 8:30 pm, per the display setting. */
export const fmtTime=(hhmm:string|undefined)=>{
 if(!hhmm||!/^\d{2}:\d{2}$/.test(hhmm))return hhmm??'';
 if(display.time==='24h')return hhmm;
 const [h,m]=hhmm.split(':').map(Number),noon=h<12?'am':'pm';return `${h%12||12}:${pad(m)} ${german()?noon.toUpperCase():noon}`;
};
/** A moment in full: "3 Oct 2026, 20:30" or "03.10.2026, 20:30". */
export const dateTime=(at:string)=>new Date(at).toLocaleString(locale(),{dateStyle:'medium',timeStyle:'short'});
/** A moment the way this device writes it in English; German always looks German. */
export const deviceDateTime=(at:string)=>new Date(at).toLocaleString(german()?'de-DE':undefined);
export const deviceDate=(at:string)=>new Date(at).toLocaleDateString(german()?'de-DE':undefined);
/** Names in a row: "a, b, c" or "a, b und c". */
export const list=(names:string[])=>german()?new Intl.ListFormat('de-DE').format(names):names.join(', ');
