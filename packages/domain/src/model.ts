import {z} from 'zod';
import {ERRORS,errorMessage} from './errors.js';
import type {Language} from './language.js';
/** A list that is refused at its first bad item. Zod describes every bad item it finds, and thousands of
 *  descriptions take far more memory than the list itself. */
function list<T extends z.ZodType>(item:T,max=Infinity,min=0){
 return z.array(z.unknown()).min(min).max(max).transform((values,ctx)=>{
  const items:z.output<T>[]=[];
  for(const [i,value] of values.entries()){
   const result=item.safeParse(value);
   if(!result.success){for(const issue of result.error.issues)ctx.issues.push({...issue,path:[i,...issue.path]} as never);return z.NEVER;}
   items.push(result.data);
  }
  return items;
 });
}
export const id=z.string().min(1).max(100);
export const money=z.number().int().min(-100000000).max(100000000);
/** A calendar date, exported so callers can validate one without reaching into a schema's shape. */
export const isoDate=z.iso.date();
const version=z.number().int().nonnegative().default(0);
export const weight=z.number().finite().min(0).max(100).multipleOf(.001);
/** solo: a wallet for one person who travels on their own (shown as a person, not a family). */
export const familySchema=z.object({id,name:z.string().trim().min(1).max(80),solo:z.boolean().default(false),version});
/** Contact email is optional. It never grants access. */
export const personSchema=z.object({id,name:z.string().trim().min(1).max(80),familyId:id,weight,email:z.union([z.email().max(254),z.literal('')]).default('').transform(v=>v.toLowerCase()),version});
export const weightedSchema=z.object({id,weight});
const clock=z.union([z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),z.literal('')]).default('');
export const eventSchema=z.object({id,title:z.string().trim().min(1).max(160),date:z.iso.date(),time:clock,kind:z.enum(['breakfast','lunch','dinner','restaurant','activity']),address:z.string().trim().max(300).default(''),recipeUrl:z.union([z.literal(''),z.url({protocol:/^https?$/}).max(500)]).default(''),owner:z.string().max(80).default(''),notes:z.string().max(2000).default(''),participants:list(weightedSchema,100),version});
export const paymentSchema=z.object({id,from:id,to:id,amount:money.positive(),date:z.iso.date(),version});
/** A car, flight or other way things travel; optionally belongs to a family. */
export const transportSchema=z.object({id,name:z.string().trim().min(1).max(80),kind:z.enum(['car','plane','train','bus','other']).default('car'),familyId:id.nullable().default(null),note:z.string().trim().max(300).default(''),version});
/** Packing and equipment: who brings what. familyId null means nobody has taken it yet; transportId says how it travels. */
export const gearSchema=z.object({id,text:z.string().trim().min(1).max(200),familyId:id.nullable().default(null),transportId:id.nullable().default(null),route:list(id,10).default([]),quantity:z.number().int().min(1).max(99).default(1),note:z.string().trim().max(300).default(''),packed:z.boolean().default(false),
 /** 'family': only that family sees it (e.g. personal things). */visibility:z.enum(['everyone','family']).default('everyone'),version}).refine(g=>g.visibility==='everyone'||!!g.familyId,{message:ERRORS.PRIVATE_ITEM_NO_FAMILY});
/** buyerId: the family that buys it; null means anyone can. */
/** `boughtBy`: the family that ticked it off, so others see whose cart it is in. */
export const shoppingSchema=z.object({id,text:z.string().trim().min(1).max(200),eventId:id.nullable(),buyerId:id.nullable().default(null),done:z.boolean(),boughtBy:id.nullable().default(null),version});
/** The ledger currency of a trip. Fixed when the trip is created. */
export const CURRENCIES=['EUR','USD'] as const;
export type Currency=typeof CURRENCIES[number];
/** What an amount can be paid in besides the EUR/USD pair. These live in `rates`, `paid` and `reading`,
 *  because v0.19.0 crashes on a third currency in the older fields (decision 015). */
export const EXTRA_CURRENCIES=['GBP','CHF','CAD','AUD','SEK','NOK','DKK','PLN','CZK'] as const;
export type ExtraCurrency=typeof EXTRA_CURRENCIES[number];
/** All have two decimals, so "cents" keeps its meaning. */
export const PAID_CURRENCIES=[...CURRENCIES,...EXTRA_CURRENCIES] as const;
export type PaidCurrency=typeof PAID_CURRENCIES[number];
export const isExtra=(currency:unknown):currency is ExtraCurrency=>(EXTRA_CURRENCIES as readonly unknown[]).includes(currency);
/**
 * How many trip-currency units one unit of a foreign entry currency is worth, e.g. 0.92 when a
 * trip settles in EUR and the expense was paid in USD. Six decimal places is finer than any
 * published EUR/USD rate and keeps the product exactly representable for our cent range.
 */
export const RATE_PLACES=6;
export const rate=z.number().finite().gt(0).max(1000)
 .refine(r=>Number(r.toFixed(RATE_PLACES))===r,{message:ERRORS.RATE_DECIMALS});
const RATE_SCALE=10n**BigInt(RATE_PLACES);
/**
 * A rate carries at most RATE_PLACES decimals, so `digits / RATE_SCALE` is its exact decimal value.
 * Reading the digits off the fixed-point text keeps money out of binary floating point: `50 * 1.15`
 * evaluates to 57.49999999999999 in binary64 and would round down to 57 cents instead of 58.
 */
function rateDigits(factor:number):bigint{
 if(!Number.isFinite(factor)||factor<=0)throw new Error('Invalid rate');
 const [whole,fraction='']=factor.toFixed(RATE_PLACES).split('.');
 const digits=BigInt(whole+fraction);
 if(digits<=0n)throw new Error('Invalid rate');
 return digits;
}
/** Round an exact scaled magnitude half away from zero. */
const roundScaled=(product:bigint)=>{const whole=product/RATE_SCALE;return product%RATE_SCALE*2n>=RATE_SCALE?whole+1n:whole;};

/**
 * Convert cents into the trip currency. Rounds the magnitude, so a refund converts to the exact
 * negative of the matching charge instead of drifting a cent (Math.round(-0.5) rounds towards zero).
 */
export function convertCents(cents:number,factor:number){
 if(!Number.isSafeInteger(cents))throw new Error('Invalid cents');
 return Math.sign(cents)*Number(roundScaled(BigInt(Math.abs(cents))*rateDigits(factor)));
}

/**
 * Convert a set of amounts that must still add up to an already-converted total, where the amounts
 * may run in BOTH directions — receipt items, in which a coupon or a deposit return is negative
 * while the goods are positive. Converting each amount on its own drifts by up to a cent apiece, so
 * the cents are handed out from the exact scaled products by largest remainder, the same rule the
 * weighted split uses. Every amount keeps its own sign: a cent is only ever added to an amount whose
 * own remainder points that way, so a charge can never be rounded into a refund.
 *
 * The amounts must already add up to what `total` was converted from. That check is not defensive
 * bookkeeping — converting hands out exactly the total's cents, so an unchecked set is made to add
 * up and silently moves what somebody owes.
 */
export function convertAmounts(parts:number[],factor:number,total:number):number[]{
 if(!parts.length)return [];
 if(parts.some(part=>!Number.isSafeInteger(part)))throw new Error('Invalid cents');
 // Summed in BigInt. Adding safe integers can leave the safe range, and a sum that has already
 // lost precision would let a set through that does not really add up to the total.
 const sum=parts.reduce((running,part)=>running+BigInt(part),0n);
 if(!Number.isSafeInteger(Number(sum))||convertCents(Number(sum),factor)!==total)throw new Error('Amounts do not add up to the converted total');
 const digits=rateDigits(factor);
 const rows=parts.map((part,index)=>{
  const product=BigInt(part)*digits,whole=product/RATE_SCALE;
  // BigInt division truncates towards zero, so the remainder carries the product's own sign.
  return {index,amount:Number(whole),whole,remainder:product-whole*RATE_SCALE};
 });
 // Summed in BigInt as well. Adding the truncated amounts back up in binary64 can lose a unit at
 // the top of the safe range and invent a cent of drift that is not there.
 let drift=Number(BigInt(total)-rows.reduce((sum,row)=>sum+row.whole,0n));
 const step=Math.sign(drift),magnitude=(value:bigint)=>value<0n?-value:value;
 const ranked=rows.filter(row=>step>0?row.remainder>0n:row.remainder<0n)
  .sort((a,b)=>magnitude(a.remainder)===magnitude(b.remainder)?a.index-b.index:(magnitude(a.remainder)>magnitude(b.remainder)?-1:1));
 for(const row of ranked){if(!drift)break;row.amount+=step;drift-=step;}
 // Each row whose remainder points the right way absorbs exactly one cent, and the drift can never
 // exceed how many such rows there are. Reaching this would mean the arithmetic above is wrong.
 if(drift)throw new Error('Converted amounts could not be reconciled with the total');
 const converted=rows.map(row=>row.amount);
 if(converted.some(value=>!Number.isSafeInteger(value)))throw new Error('Converted amounts are out of range');
 return converted;
}

/**
 * Convert several contributions that must still add up to an already-converted total, e.g. what each
 * family paid towards one foreign-currency expense. Contributions towards one expense all run the
 * same way — they are what each family handed over — so a set that mixes directions is a mistake
 * rather than a refund, and is refused here instead of being distributed.
 */
export function convertParts(parts:number[],factor:number,total:number):number[]{
 if(!parts.length)return [];
 if(parts.some(part=>!Number.isSafeInteger(part)))throw new Error('Invalid cents');
 const entryTotal=parts.reduce((sum,part)=>sum+part,0);
 const entrySign=Math.sign(entryTotal);
 if(parts.some(part=>part&&Math.sign(part)!==entrySign))throw new Error('Contributions must all run the same way');
 if(convertCents(entryTotal,factor)!==total)throw new Error('Contributions do not add up to the converted total');
 return convertAmounts(parts,factor,total);
}

/** How a split was entered, so it can be edited the same way. All modes are stored as weights and fixed amounts. */
export const SPLIT_MODES=['equal','exact','percent','shares','adjust','families'] as const;
export type SplitMode=typeof SPLIT_MODES[number];
export const splitSchema=z.object({amount:money,eventId:id.nullable().default(null),eventVersion:z.number().int().optional(),weights:list(weightedSchema,100),fixed:list(z.object({familyId:id,amount:money})).default([]),
 personFixed:list(z.object({personId:id,amount:money}),100).default([]),mode:z.enum(SPLIT_MODES).optional()});
export const MAX_EXPENSE_RECEIPTS=10;
/** `whole`: the item follows the split of the whole expense. `credit`: how a credit was answered. Both, and the `split` of an
 *  expense, only say how it was entered, so that it can be edited the same way. The amounts are always in `splits`. */
export const lineSchema=z.object({id,label:z.string().min(1).max(300),amount:money,splits:list(splitSchema,100),whole:z.literal(true).optional(),credit:z.enum(['shared','payer','own']).optional()});
/**
 * `total`, `payers`, `lines` and the derived allocations are ALWAYS trip-currency cents: the ledger
 * never holds mixed currencies, so balances and settle-up stay exact. `entryCurrency` records what
 * was actually typed in, with `entryTotal` in that currency and the `entryRate` used to convert it.
 * An expense saved in the trip's own currency carries none of the three, so legacy rows are unchanged.
 * `paid` is the same statement for the currencies outside the EUR/USD pair. A command may send null to
 * say that nothing foreign was paid; null is never stored. Read either spelling with `entryOf`.
 */
export const expenseSchema=z.object({id,title:z.string().trim().min(1).max(160),date:z.iso.date(),category:z.enum(['food','activity','transport','stay','other']),total:money,payers:list(z.object({familyId:id,amount:money}),100,1),lines:list(lineSchema,500,1),split:splitSchema.extend({fixed:list(z.object({familyId:id,amount:money}),100).default([])}).optional(),notes:z.string().max(2000).default(''),receiptIds:list(id,MAX_EXPENSE_RECEIPTS).default([]),status:z.enum(['draft','posted','void']),
 entryCurrency:z.enum(CURRENCIES).optional(),entryTotal:money.optional(),entryRate:rate.optional(),
 paid:z.object({currency:z.enum(EXTRA_CURRENCIES),total:money,rate}).nullable().optional(),version})
 .superRefine((expense,ctx)=>{
  const present=[expense.entryCurrency,expense.entryTotal,expense.entryRate].filter(v=>v!==undefined).length;
  if(present!==0&&present!==3)ctx.addIssue({code:'custom',message:ERRORS.FOREIGN_INCOMPLETE});
  if(present&&expense.paid)ctx.addIssue({code:'custom',message:ERRORS.PAID_ONE_CURRENCY});
  const total=expense.paid?.total??expense.entryTotal,factor=expense.paid?.rate??expense.entryRate;
  if(total===undefined||factor===undefined)return;
  // Zod still runs an object-level check when one of its fields already failed, so a rate of 0 or
  // 1e21 would reach convertCents and throw out of validation — a 500 where the answer is plainly
  // a 400. The field's own error is already recorded; stop here and let it speak.
  if(!rate.safeParse(factor).success||!money.safeParse(total).success)return;
  if(Math.sign(total)!==Math.sign(expense.total))ctx.addIssue({code:'custom',message:ERRORS.FOREIGN_SIGN});
  if(convertCents(total,factor)!==expense.total)ctx.addIssue({code:'custom',message:ERRORS.FOREIGN_MISMATCH});
 });
// Trips saved before these fields existed simply lack them.
export type Family=Omit<z.infer<typeof familySchema>,'solo'>&{solo?:boolean};
export type Person=Omit<z.infer<typeof personSchema>,'email'>&{email?:string};
// Events saved before times and addresses existed have neither.
export type Event=Omit<z.infer<typeof eventSchema>,'time'|'address'|'recipeUrl'>&{time?:string;address?:string;recipeUrl?:string};
export type Shopping=z.infer<typeof shoppingSchema>;
export type Gear=Omit<z.infer<typeof gearSchema>,'transportId'|'route'>&{transportId?:string|null;route?:string[]};
export type Transport=z.infer<typeof transportSchema>;
/** A place to sleep: first night (from) up to the check-out day (to), optionally linked to its booking cost. */
const optionalDate=z.union([z.literal(''),z.iso.date()]).default('');
/** When a family (or one person) arrives at and leaves a stay, if it differs from the stay's own dates. */
export const scheduleSchema=z.object({id,familyId:id.nullable().default(null),personId:id.nullable().default(null),arriveDate:optionalDate,arriveTime:clock,departDate:optionalDate,departTime:clock})
 .refine(s=>!!s.familyId!==!!s.personId,{message:ERRORS.ARRIVAL_WHO}).refine(s=>!s.arriveDate||!s.departDate||s.departDate>=s.arriveDate,{message:ERRORS.ARRIVAL_ORDER});
export const staySchema=z.object({id,name:z.string().trim().min(1).max(120),address:z.string().trim().max(300).default(''),from:z.iso.date(),to:z.iso.date(),checkIn:clock,checkOut:clock,note:z.string().trim().max(4000).default(''),url:z.union([z.literal(''),z.url({protocol:/^https?$/}).max(500)]).default(''),
 schedule:list(scheduleSchema,50).default([]),guests:list(weightedSchema,100).default([]),expenseId:id.nullable().default(null),version}).refine(s=>s.to>=s.from,{message:ERRORS.STAY_DATES});
/** One leg of travel in a car or flight: where from and to, when, and who is on board. */
export const legSchema=z.object({id,transportId:id,from:z.string().trim().min(1).max(120),to:z.string().trim().min(1).max(120),departDate:z.iso.date(),departTime:clock,arriveDate:z.iso.date(),arriveTime:clock,people:list(id,100).default([]),note:z.string().trim().max(1000).default(''),flightNo:z.string().trim().toUpperCase().regex(/^([A-Z0-9]{2}\s?\d{1,4}[A-Z]?)?$/,ERRORS.FLIGHT_NUMBER).default(''),version}).refine(l=>`${l.arriveDate}${l.arriveTime||'99:99'}`>=`${l.departDate}${l.departTime||'00:00'}`,{message:ERRORS.LEG_ORDER});
export type Stay=z.infer<typeof staySchema>;
export type Leg=z.infer<typeof legSchema>;
export type ExpenseInput=z.infer<typeof expenseSchema>;
export type Allocation={personId:string|null;familyId:string;amount:number};
export type Split=z.infer<typeof splitSchema>;
export type Expense=Omit<ExpenseInput,'paid'> & {paid?:NonNullable<ExpenseInput['paid']>;allocations:Allocation[];authorId:string};
export type Payment={id:string;from:string;to:string;amount:number;date:string;authorId:string;version:number};
export type ReceiptStatus='queued'|'processing'|'review'|'failed'|'posted'|'dismissed';
/** `pages`: how many photos the receipt has (a long one in several parts); 1 when missing. */
/** `currency`: what the receipt is printed in, read off the paper rather than assumed from the
 *  trip. Absent on receipts scanned before this was recorded, which are read as the trip currency.
 *  `reading`: a scan in another currency than EUR or USD, or in one that could not be determined (then
 *  without `currency`). The older fields stay empty beside it. Read it with `receiptReading`.
 *  `credits`: rewards, gift cards and the like the receipt was partly paid with, in positive cents of the printed
 *  currency, beside the items of either spelling. An older app does not know them, sees a difference and stops;
 *  among the items it would share them silently. Read them with `receiptCredits`. */
export type Receipt={id:string;status:ReceiptStatus;items:{label:string;amount:number}[];total:number|null;merchant:string;date:string;currency?:Currency;reading?:{printed:string;currency?:ExtraCurrency;total:number;items:{label:string;amount:number}[];pages:number};credits?:{lines:{label:string;amount:number}[];pages:number};error:string|null;version:number;authorId:string;expenseId?:string|null;pages?:number};
/** A picture of a place (a stay); the image lives on the server, next to the receipts. */
/** A document attached to a stay, such as a booking confirmation. */
export type StayFile={id:string;stayId:string;name:string;mime:string;size:number;authorId:string;author:string;at:string};
/** A picture of a stay (stayId) or of a plan such as a meal (eventId). */
export type Photo={id:string;stayId?:string;eventId?:string;authorId:string;author:string;at:string};
export const TRIP_THEMES=['classic','coast','alpine','city','countryside'] as const;
export type TripTheme=typeof TRIP_THEMES[number];
/** `foreignRate`: the organizer's default rate for the other currency, prefilled on each foreign expense
 *  and overridable per expense. Without one, no path takes a new or changed foreign reading; recorded
 *  ones can still be edited, voided, restored or put into the trip currency. A foreign expense queued
 *  offline is then refused, and stays on the device for review until a rate is set or it is discarded.
 *  `rates`: the same for each currency outside the EUR/USD pair. */
/** The splits a trip can start new expenses with. They need nothing but the people and families of the trip. */
export const NORMAL_SPLITS=['families','equal','shares'] as const;
export type NormalSplit=(typeof NORMAL_SPLITS)[number];
export const normalSplit=(trip:{normalSplit?:string}):NormalSplit=>NORMAL_SPLITS.find(mode=>mode===trip.normalSplit)??'families';
export type Trip={/** Read with normalSplit. Without it, equally between the families. */normalSplit?:NormalSplit;currency?:Currency;foreignRate?:number;rates?:Partial<Record<ExtraCurrency,number>>;id:string;name:string;start:string;end:string;version:number;archived:boolean;theme?:TripTheme;/** Organizers can pause the weekly settle-up emails. */remindersOff?:boolean;families:Family[];people:Person[];events:Event[];shopping:Shopping[];gear?:Gear[];transport?:Transport[];stays?:Stay[];legs?:Leg[];expenses:Expense[];payments:Payment[];receipts:Receipt[];photos?:Photo[];/** The photo somebody chose as the picture of the trip. Read with tripPicture and cleared by removePhotos (trip-picture.ts). */coverPhotoId?:string;files?:StayFile[];/** Pairs of expenses that are two payments although they look like one, each with the date and total the answer was
 *  about (decision 016). Read and written only by duplicates.ts. */notDuplicates?:{ids:[string,string];seen:[string,string]}[];activity:{id:string;at:string;actor:string;description:string}[]};
/** Whether NEW amounts may be entered in a currency other than the trip's own. The organizer's rate is
 *  the switch: clearing it turns foreign entry off. Null is what a rate cleared offline looks like
 *  until the server has caught up. Expenses already recorded are not affected either way. */
export const foreignEntryOpen=(trip:{foreignRate?:number|null}):boolean=>rate.safeParse(trip.foreignRate).success;
export const foreignEntryClosed=(currency:PaidCurrency)=>errorMessage('FOREIGN_ENTRY_CLOSED',{currency});
type Rates={currency?:Currency;foreignRate?:number|null;rates?:{[K in ExtraCurrency]?:number|null}|null};
/** The trip's rate for a currency, which is also the switch for new amounts in it. A damaged one counts
 *  as none, and so does the trip currency, which needs none. */
export function tripRate(trip:Rates,currency:PaidCurrency):number|undefined{
 if(currency===(trip.currency??'EUR'))return;
 return rate.safeParse(isExtra(currency)?trip.rates?.[currency]:trip.foreignRate).data;
}
/** The trip currency and every currency with a rate. */
export const currenciesInUse=(trip:Rates):PaidCurrency[]=>PAID_CURRENCIES.filter(c=>c===(trip.currency??'EUR')||tripRate(trip,c)!==undefined);
/** What was handed over for an expense, if that was not the trip currency: one answer for both spellings. */
export function entryOf(e:Pick<ExpenseInput,'entryCurrency'|'entryTotal'|'entryRate'|'paid'>):{currency:PaidCurrency;total:number;rate:number}|undefined{
 if(e.paid)return {currency:e.paid.currency,total:e.paid.total,rate:e.paid.rate};
 if(e.entryCurrency!==undefined&&e.entryTotal!==undefined&&e.entryRate!==undefined)return {currency:e.entryCurrency,total:e.entryTotal,rate:e.entryRate};
}
/** The same statement in the spelling its currency has: the inverse of `entryOf`. */
export const entryFields=(entry?:{currency:PaidCurrency;total:number;rate:number}):Pick<ExpenseInput,'entryCurrency'|'entryTotal'|'entryRate'|'paid'>=>!entry?{}
 :isExtra(entry.currency)?{paid:{currency:entry.currency,total:entry.total,rate:entry.rate}}:{entryCurrency:entry.currency,entryTotal:entry.total,entryRate:entry.rate};
/** A sent expense as the server stores it, for showing it before the server has it: null is never kept, and
 *  one that says nothing about what was paid leaves the record as it is, unless its total differs. */
export function withPaidKept<E extends Pick<ExpenseInput,'total'|'entryCurrency'|'paid'>>(sent:E,old?:Pick<Expense,'total'|'paid'>):Omit<E,'paid'>&{paid?:NonNullable<ExpenseInput['paid']>}{
 const {paid,...rest}=sent,kept=paid===undefined&&sent.entryCurrency===undefined&&old?.total===sent.total?old.paid:paid;
 return {...rest,...(kept?{paid:kept}:{})};
}
/** v0.19.0 combines photos without knowing `reading`, so one made from fewer photos no longer counts. */
export const receiptReading=(receipt:Receipt)=>receipt.reading?.pages===(receipt.pages??1)?receipt.reading:undefined;
/** The same for the credits: read from fewer photos than the receipt has now, they no longer count. */
export const receiptCredits=(receipt:Receipt)=>receipt.credits?.pages===(receipt.pages??1)?receipt.credits.lines:[];
/** The currencies an amount may be stated in. `stated` are those already in use on the form or the
 *  record: dropping one would relabel its amount as the trip's own money. */
export function entryCurrencies(trip:Rates,...stated:(PaidCurrency|''|undefined)[]):PaidCurrency[]{
 const used=currenciesInUse(trip);
 return PAID_CURRENCIES.filter(c=>used.includes(c)||stated.includes(c));
}
/** How a person answers whether two expenses are one payment: `both` are right, only `one` is, or `merge` them. */
export const PAIR_ANSWERS=['both','one','merge'] as const;
export type PairAnswer=typeof PAIR_ANSWERS[number];
/** `resolve` answers a question about two saved expenses: `value` is the one to keep, `pair` names the other.
 *  `notDuplicateOf` says while saving an expense that it is another payment than these, as they were shown. */
export const commandSchema=z.object({mutationId:id,entity:z.enum(['family','person','event','shopping','gear','transport','stay','leg','expense','payment','trip']),action:z.enum(['save','delete','resolve']),expectedVersion:z.number().int().nonnegative(),value:z.unknown(),
 pair:z.object({answer:z.enum(PAIR_ANSWERS),id,version:z.number().int().nonnegative()}).optional(),
 notDuplicateOf:list(z.object({id,date:isoDate,total:money}),20).optional()})
 .refine(c=>(c.action==='resolve')===!!c.pair,{path:['pair']})
 .refine(c=>c.entity==='expense'||(!c.pair&&!c.notDuplicateOf),{path:['entity']})
 .refine(c=>c.action==='save'||!c.notDuplicateOf,{path:['notDuplicateOf']});
export type Command=z.infer<typeof commandSchema>;
/** `language` is what this person chose for the app and their emails; without one the app follows the device and emails are English. */
/** `statistics` is the answer to the question whether it may be counted how the app is used, and missing until there is one. */
export type User={id:string;email:string;name:string;admin:boolean;language?:Language;statistics?:boolean};
export const ROLES=['organizer','member','viewer'] as const;
export type Role=typeof ROLES[number];
export type Invitation={id:string;tripId:string;tripName:string;role:Role;expiresAt:string};
export type Member={email:string;role:Role;joined:boolean};
export type TripView={trip:Trip;role:Role;cursor:number;members?:Member[]};

/** Payer corrections and display labels do not change who incurred a cost.
 * Keep array order because it breaks ties in cent allocation. */
export function sameExpenseSplit(a:ExpenseInput,b:ExpenseInput):boolean{
 const shares=(e:ExpenseInput)=>e.lines.map(line=>[line.amount,line.splits.map(split=>[
  split.amount,split.eventId??null,split.eventVersion??null,
  split.weights.map(p=>[p.id,p.weight]),
  (split.fixed??[]).map(f=>[f.familyId,f.amount]),
  (split.personFixed??[]).map(p=>[p.personId,p.amount]),
 ])]);
 return a.total===b.total&&JSON.stringify(shares(a))===JSON.stringify(shares(b));
}

/** What an expense claims was actually handed over. Two readings can convert to the same trip-currency
 * total (7950 USD at 0.92 and 7314 USD at 1 both make 7314), so this is a separate question from
 * whether the split changed: re-stating one is an ordinary edit, but void and restore must not. */
export function sameExpenseEntry(a:ExpenseInput,b:ExpenseInput):boolean{
 return JSON.stringify(entryOf(a))===JSON.stringify(entryOf(b));
}
