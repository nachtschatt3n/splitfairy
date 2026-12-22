import type {PaidCurrency} from '../../../packages/domain/src/model.js';
import {money as validCents} from '../../../packages/domain/src/model.js';
import {formatCurrency} from './format.js';
import {getLanguage} from './language.js';
import {t} from './i18n/amount.js';

/**
 * Reading typed amounts (docs/architecture/decisions/013-german-and-message-catalogue.md).
 * English reads one comma or dot before at most two digits. German reads everything English does, with
 * the same value, and in addition a complete German amount with dots between the thousands: 1.234,56 or
 * 1.234.567. A single separator before exactly three digits (1.234) could be 1234 or 1.23 with a typing
 * slip, so it is refused in both languages and German says how to write it. No text has two values.
 */
const GROUPED=/^(-?)([1-9]\d{0,2}(?:\.\d{3})+)(?:,(\d{0,2}))?$/;
const UNCLEAR=/^-?[1-9]\d{0,2}[.,]\d{3}$/;
/** German thousands dots taken out, if the text is certainly grouped. Everything else is left as typed. */
function ungroup(text:string){
 const [,sign,whole,decimals]=(getLanguage()==='de'&&GROUPED.exec(text))||[];
 if(whole===undefined||decimals===undefined&&whole.split('.').length<3)return text;
 return `${sign}${whole.replaceAll('.','')}${decimals===undefined?'':`,${decimals}`}`;
}
/** Ordinary entry uses unsigned decimal amounts. The refund control owns the sign. */
export function cents(input:string){
 const parts=/^(\d+)(?:[.,](\d{0,2}))?$/.exec(ungroup(input.trim()));
 if(!parts)return NaN;
 const value=Number(parts[1])*100+Number((parts[2]??'').padEnd(2,'0'));
 return Number.isSafeInteger(value)&&value<=100_000_000?value:NaN;
}
/** Amounts on a receipt may be negative, e.g. a discount. */
export function parseCents(value:string):number|null{
 const normalized=ungroup(value.trim().replace(/\s/g,'')).replace(',','.');
 if(!/^-?\d+(\.\d{0,2})?$/.test(normalized))return null;
 const cents=Math.round(Number(normalized)*100);
 return validCents.safeParse(cents).success?cents:null;
}
/** An amount that leaves out the zero before the separator is fine when editing: ,50. */
export const expenseCents=(value:string)=>parseCents(value.trim().replace(/^(-?)([.,])/,(match,sign,separator)=>`${sign}0${separator}`));
/** Whether a typed amount could mean a thousand times more or less than it says. */
export const unclearAmount=(value:string)=>UNCLEAR.test(value.trim().replace(/\s/g,''));

/**
 * Goes under every amount field, outside its label. In German it says how an amount with a dot was
 * understood, or why one is refused; in English, where the rule never changed, it shows nothing.
 * What it says to write is always an amount the field takes: `read` is the field's own reader.
 */
export function AmountRead({value,currency,read=cents}:{value:string;currency:PaidCurrency|''|undefined;read?:(value:string)=>number|null}){
 if(getLanguage()!=='de')return null;
 if(unclearAmount(value)){
  const whole=Number(value.replace(/[^\d]/g,''))*100*(value.trim().startsWith('-')?-1:1);
  return read(String(whole/100))===whole?<p className="helper amount-read" role="status">{t.unclear(value.trim(),String(whole/100),formatCurrency(whole,currency))}</p>:null;
 }
 const amount=value.includes('.')?read(value):null;
 return amount!==null&&Number.isFinite(amount)?<p className="helper amount-read" role="status">{t.understood(formatCurrency(amount,currency))}</p>:null;
}
