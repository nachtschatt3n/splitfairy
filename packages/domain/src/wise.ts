import {z} from 'zod';
import {entryOf,id,isoDate,type Expense,type Trip} from './model.js';

/** A private note that one Wise transaction paid for one expense (docs/architecture/decisions/014-bank-links.md).
 *  Amounts are signed hundredths of the statement's currency and never enter ledger arithmetic. */
export const MAX_WISE_AMOUNT=1_000_000_000_000;
const reference=z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),currency=z.string().regex(/^[A-Z]{3}$/);
const amount=z.number().int().min(-MAX_WISE_AMOUNT).max(MAX_WISE_AMOUNT).refine(n=>n!==0);
export const wiseLinkSchema=z.strictObject({tripId:id,expenseId:id,reference,date:isoDate,amount,currency});
export type WiseLinkInput=z.infer<typeof wiseLinkSchema>;
export type WiseLink=WiseLinkInput&{id:string};
/** `other`: the amount in the shop's currency. `count`: how many rows of the file are equal to this one.
 *  `known`: the type is one a person pays or is paid with; other types get no suggestion. */
export type WiseRow=Pick<WiseLink,'reference'|'date'|'amount'|'currency'>&{text:string;other:{amount:number;currency:string}|null;known:boolean;count:number};
/** What makes two rows, or a row and a link, the same transaction. */
export const rowKey=(row:Pick<WiseLink,'reference'|'date'|'amount'|'currency'>)=>[row.reference,row.date,row.amount,row.currency].join(' ');

/** The links that belong to a row. A statement and a fetch can name neighbouring days for one payment, so a link up to five days
 *  away counts too, unless the list holds another row it could belong to: then only the exact day does. */
export function linksOf(row:WiseRow,links:WiseLink[],rows:WiseRow[]):WiseLink[]{
 const alike=(other:Pick<WiseLink,'reference'|'amount'|'currency'>)=>other.reference===row.reference&&other.amount===row.amount&&other.currency===row.currency;
 const near=(a:{date:string},b:{date:string})=>Math.abs(Date.parse(a.date)-Date.parse(b.date))<=5*86400_000;
 return links.filter(l=>rowKey(l)===rowKey(row)||alike(l)&&near(l,row)&&!rows.some(r=>alike(r)&&r.date!==row.date&&near(l,r)));
}

export const STATEMENT_COLUMNS=['TransferWise ID','Date','Date Time','Amount','Currency','Description','Payment Reference','Running Balance','Exchange From','Exchange To','Exchange Rate',
 'Payer Name','Payee Name','Payee Account Number','Merchant','Card Last Four Digits','Card Holder Full Name','Attachment','Note','Total fees','Exchange To Amount','Transaction Type','Transaction Details Type'] as const;
export const MAX_STATEMENT_BYTES=5_000_000,MAX_STATEMENT_ROWS=20_000;
/** Between the user's own balances, or between the user and Wise: never something a group shared. */
const OWN=new Set(['CONVERSION','MONEY_ADDED','INCOMING_CROSS_BALANCE','OUTGOING_CROSS_BALANCE','BALANCE_INTEREST','BALANCE_ADJUSTMENT','ACCRUAL_CHARGE','INVESTMENT_TRADE','INVESTMENT_TRADE_ORDER','CARD_CASHBACK','CARD_ORDER','CARD_ORDER_CHECKOUT']);
const PAYMENTS=new Set(['CARD','TRANSFER','DIRECT_DEBIT','DEPOSIT']);

export type StatementProblem='size'|'rows'|'empty'|'pdf'|'excel'|'zip'|'text'|'columns'|'cells'|'quote'|'date'|'amount'|'currency'|'reference'|'direction'|'fees';
/** What is wrong with a header, in our own column names. Names from the file are only counted: its first line can be anything. */
export type HeaderProblem={missing:string[];repeated:string[];unknown:number};
/** Why a file was refused, and where. It never carries a cell: the message can end up on screen or in a report. */
export class StatementError extends Error{constructor(public reason:StatementProblem,public line?:number,public header?:HeaderProblem){super('Statement refused');}}
/** All columns, each once, in any order, and no other. A column that is missing or not known may mean that others changed their meaning too. */
function headerProblem(cells:string[]):HeaderProblem|null{
 const known=new Set<string>(STATEMENT_COLUMNS),missing=STATEMENT_COLUMNS.filter(name=>!cells.includes(name)),repeated=STATEMENT_COLUMNS.filter(name=>cells.indexOf(name)!==cells.lastIndexOf(name)),unknown=cells.filter(cell=>!known.has(cell)).length;
 return missing.length||repeated.length||unknown?{missing,repeated,unknown}:null;
}
/** A header is read a little further than it should go, to say what is wrong with it. */
const MAX_HEADER=100;

/** CSV cells row by row with the line each row starts on. Strict on purpose: a file that needs guessing is refused. */
function* csvRows(text:string):Generator<{cells:string[];line:number}>{
 let at=0,line=1;
 while(at<text.length){
  const cells:string[]=[],start=line;
  for(;;){
   if(text[at]==='"'){
    let cell='';
    for(;;){
     const end=text.indexOf('"',at+1);
     if(end<0)throw new StatementError('quote',start);
     cell+=text.slice(at+1,end);at=end+1;
     if(text[at]!=='"')break;
     cell+='"';
    }
    line+=cell.split('\n').length-1;
    cells.push(cell);
   }else{
    const from=at;
    while(at<text.length&&!',"\n'.includes(text[at]))at++;
    cells.push(text.slice(from,text[at]==='\n'&&text[at-1]==='\r'&&at>from?at-1:at));
   }
   if(cells.length>(start===1?MAX_HEADER:STATEMENT_COLUMNS.length))throw start===1?new StatementError('columns'):new StatementError('cells',start);
   if(text[at]!==',')break;
   at++;
  }
  if(text[at]==='\r')at++;
  if(at<text.length&&text[at]!=='\n')throw new StatementError('quote',start);
  at++;line++;
  yield {cells,line:start};
 }
}
function readText(bytes:Uint8Array){
 if(bytes.length>MAX_STATEMENT_BYTES)throw new StatementError('size');
 const start=new TextDecoder('latin1').decode(bytes.subarray(0,4096));
 if(start.startsWith('%PDF-'))throw new StatementError('pdf');
 if(start.startsWith('PK\u0003\u0004'))throw new StatementError(/\[Content_Types\]\.xml|xl\//.test(start)?'excel':'zip');
 let text;
 try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw new StatementError('text');}
 if(text.includes('\0'))throw new StatementError('text');
 // A loop, because /[\r\n]+$/ takes quadratic time on a long run of line breaks that is not at the end.
 let end=text.length;
 while(end&&'\r\n'.includes(text[end-1]))end--;
 return text.slice(0,end);
}
const isoDay=(day:string)=>{
 const [,d,m,y]=/^(\d{2})-(\d{2})-(\d{4})$/.exec(day)??[];
 const iso=`${y}-${m}-${d}`;
 return isoDate.safeParse(iso).success?iso:null;
};
/** Hundredths from plain digits with a dot. A comma can mean two things, so it is refused. */
const hundredths=(value:string)=>{
 const parts=/^(-?)(\d{1,11})(?:\.(\d{1,2}))?$/.exec(value);
 if(!parts)return null;
 const n=Number(parts[2])*100+Number((parts[3]??'').padEnd(2,'0'));
 return n>MAX_WISE_AMOUNT?null:n&&parts[1]?-n:n;
};

/** Some currencies have thousandths. A link never holds the shop amount, so such an amount is left out and only costs a suggestion. */
const THOUSANDTHS=/^-?\d{1,11}\.\d{3}$/;

/** Reads the English balance statement CSV and returns only what matching needs. Anything else throws a StatementError. */
export function parseStatement(bytes:Uint8Array):{rows:WiseRow[];skipped:number}{
 const lines=csvRows(readText(bytes)),header=lines.next().value;
 if(!header)throw new StatementError('empty');
 const wrong=headerProblem(header.cells);
 if(wrong)throw new StatementError('columns',undefined,wrong);
 const column=Object.fromEntries(STATEMENT_COLUMNS.map(name=>[name,header.cells.indexOf(name)])) as Record<typeof STATEMENT_COLUMNS[number],number>;
 const rows=new Map<string,WiseRow>();
 let total=0,skipped=0;
 for(const {cells,line} of lines){
  const refuse=(reason:StatementProblem):never=>{throw new StatementError(reason,line);};
  const cell=(name:typeof STATEMENT_COLUMNS[number])=>cells[column[name]];
  if(++total>MAX_STATEMENT_ROWS)throw new StatementError('rows');
  if(cells.length!==STATEMENT_COLUMNS.length)refuse('cells');
  const ref=cell('TransferWise ID'),code=cell('Currency'),shop=cell('Exchange To'),direction=cell('Transaction Type'),type=cell('Transaction Details Type');
  if(!reference.safeParse(ref).success)refuse('reference');
  if(/^FEE-/i.test(ref)||/^Wise Charges for:/i.test(cell('Description')))refuse('fees');
  const date=isoDay(cell('Date'))??refuse('date'),value=hundredths(cell('Amount'))??refuse('amount');
  const shopAmount=cell('Exchange To Amount'),shopValue=!shopAmount||THOUSANDTHS.test(shopAmount)?0:hundredths(shopAmount)??refuse('amount');
  if(!currency.safeParse(code).success||(shop&&!currency.safeParse(shop).success))refuse('currency');
  if(direction!=='DEBIT'&&direction!=='CREDIT'||value&&value<0!==(direction==='DEBIT'))refuse('direction');
  if(!value||OWN.has(type)){skipped++;continue;}
  const row:WiseRow={reference:ref,date,amount:value,currency:code,
   // Control and direction characters could make a name or amount read as something else.
   text:(cell('Merchant')||cell('Description')).replace(/[\p{C}\s]+/gu,' ').trim().slice(0,160),
   other:shop&&shop!==code&&shopValue?{amount:Math.sign(value)*Math.abs(shopValue),currency:shop}:null,known:PAYMENTS.has(type),count:1};
  const key=rowKey(row),same=rows.get(key);
  if(same)same.count++;else rows.set(key,row);
 }
 if(!total)throw new StatementError('empty');
 return {rows:[...rows.values()],skipped};
}

const day=(iso:string)=>Date.parse(iso)/86400_000;
/** Two weeks either side of the trip: bookings before it, late card bookings after it. */
export const nearTrip=(trip:Pick<Trip,'start'|'end'>,row:{date:string})=>day(row.date)>=day(trip.start)-14&&day(row.date)<=day(trip.end)+14;

/** Possible expenses for a row, closest date first: equal to the cent, at most five days apart. An amount is compared
 *  in the currency it is stated in, and never converted: the ledger total and what was paid. Only ever a proposal; nothing is linked without a click. Expenses the user already linked are left out. */
export function suggester(trip:Trip,email:string|undefined,links:WiseLink[]):(row:WiseRow)=>Expense[]{
 const mine=new Set(trip.people.filter(p=>email&&p.email?.toLowerCase()===email.toLowerCase()).map(p=>p.familyId));
 const linked=new Set(links.filter(l=>l.tripId===trip.id).map(l=>l.expenseId)),base=trip.currency??'EUR';
 const byAmount=new Map<string,Set<Expense>>();
 for(const expense of trip.expenses){
  const own=expense.payers.filter(p=>mine.has(p.familyId));
  if(expense.status!=='posted'||linked.has(expense.id)||(mine.size&&!own.length))continue;
  const amounts:[number,string][]=[[expense.total,base],[own.reduce((n,p)=>n+p.amount,0),base]];
  const paid=entryOf(expense);if(paid)amounts.push([paid.total,paid.currency]);
  for(const pair of amounts){const key=pair.join(' ');byAmount.set(key,(byAmount.get(key)??new Set()).add(expense));}
 }
 return row=>{
  if(!row.known)return [];
  const apart=(e:Expense)=>Math.abs(day(e.date)-day(row.date));
  // Money leaving Wise is a cost, so the signs are opposite.
  const found=[row,...(row.other?[row.other]:[])].flatMap(({amount,currency})=>[...byAmount.get([-amount,currency].join(' '))??[]]);
  return [...new Set(found)].filter(e=>apart(e)<=5).sort((a,b)=>apart(a)-apart(b));
 };
}
