import type {ExtraCurrency,PaidCurrency} from './model.js';
/**
 * Every refusal a person can read, by a stable code. The English text is what the API and MCP have always
 * sent. The app translates by code (apps/web/src/i18n/errors.ts), so a code never changes its meaning;
 * the English wording may.
 */
export const ERRORS={
 // Session and access
 SIGN_IN_REQUIRED:'Sign in required',
 ACCOUNT_CHANGED:'Account changed',
 ACCESS_TOKEN_INVALID:'Invalid or revoked access token',
 ACCESS_DENIED:'Access denied',
 /** Only for reading a trip: proof that this person lost it, so the app forgets its copy. */
 TRIP_ACCESS_DENIED:'Access denied',
 CROSS_ORIGIN_WRITE:'Cross-origin write denied',
 ORIGIN_INVALID:'Invalid origin',
 SIGN_IN_CODE_INVALID:'Invalid or expired code',
 SIGN_IN_LOCKED:'Too many wrong codes for this address. Wait up to an hour, or ask the administrator for a sign-in link.',
 SIGN_IN_NOT_ALLOWED:'This address can no longer sign in',
 SIGN_IN_LINK_USED:'This sign-in link has expired or was already used',
 SIGN_IN_LINK_ADDRESS:'This address cannot sign in: invite the address to a trip, or open sign-up',
 /** No longer sent, because it told strangers which addresses have access. Kept for the answers of v0.24.0 and earlier. */
 SIGN_IN_MAIL_FAILED:'The sign-in email could not be sent. Please try again later.',
 TOKENS_LIMIT:({max}:{max:number})=>`You can have up to ${max} access tokens; revoke one first`,
 TOKEN_NOT_FOUND:'Token not found',
 // Requests in general. INVALID_INPUT and RATE_LIMITED are sent with the more exact text of the check that failed.
 INVALID_INPUT:'Invalid request',
 RATE_LIMITED:'Rate limit exceeded',
 TOO_LARGE:'Request body is too large',
 TOO_MANY_PARTS:'This has too many parts for the server to accept.',
 TOO_MUCH_AT_ONCE:'Too much at once. Try again in a moment.',
 REQUEST_STOPPED:'Request stopped',
 STORAGE_FULL:'The server is running out of space and cannot take photos, receipts or documents. Tell whoever runs it.',
 INTERNAL:'Internal server error',
 NOT_FOUND:'Not found',
 ITEM_CHANGED:'This item changed on another device',
 MUTATION_REUSED:'Mutation ID reused',
 UPLOAD_REUSED:'Upload ID reused',
 ITEM_ID_REQUIRED:'Item ID required',
 ITEM_NOT_FOUND:'Item not found',
 ADDRESS_LOOKUP_OFF:'Address lookup is not available',
 ADDRESS_LOOKUP_FAILED:'Address lookup failed; type the address instead',
 RATE_LOOKUP_OFF:'This Splitfairy does not fetch exchange rates.',
 RATE_LOOKUP_FAILED:'Wise did not give a rate. Try again later, or type the rate.',
 // Trip and members
 TRIP_ARCHIVED:'Trip is archived',
 TRIP_CURRENCY_UNSUPPORTED:'Unsupported trip currency',
 CURRENCY_UNSUPPORTED:'Unsupported currency',
 TRIP_CURRENCY_FIXED:'Trip currency cannot change',
 TRIP_DATES_INVALID:'The last day must be on or after the first day and both dates must be valid',
 TRIP_FULL:'This trip has reached its size limit. Remove or shorten something first, or continue in a new trip.',
 TRIP_TOO_LONG:'Trips can span at most 366 days',
 NAME_REQUIRED:'Name required',
 THEME_UNKNOWN:'Unknown theme',
 RATE_INVALID:'Invalid exchange rate',
 RATES_INVALID:'Invalid exchange rates',
 RATES_CURRENCY:({currency}:{currency:string})=>`Invalid currency for an exchange rate: ${currency}`,
 RATES_VALUE:({currency}:{currency:ExtraCurrency})=>`Invalid exchange rate for ${currency}`,
 TRIP_HAS_MONEY:'Trips with expenses or repayments can be archived, not deleted',
 INVITATION_INVALID:'Invalid invitation',
 INVITES_LIMIT:'Too many invitation emails. Please try again tomorrow.',
 ALREADY_MEMBER:'Already a member',
 NOT_A_MEMBER:'Not a member of this trip',
 OWN_ACCESS:'You cannot remove your own access',
 LAST_ORGANIZER:'A trip needs at least one organizer',
 ROLE_UNKNOWN:'Unknown role',
 // Photos, files and receipts
 STAY_NOT_FOUND:'Stay not found',
 PLAN_NOT_FOUND:'Plan not found',
 PHOTO_TARGET:'Choose a stay or a plan',
 PHOTOS_LIMIT:({max}:{max:number})=>`Up to ${max} photos each`,
 PHOTO_NOT_FOUND:'Photo not found',
 PHOTO_INVALID:'Invalid photo',
 PHOTO_TOO_LARGE:'This photo is too large for its format. Save it as a smaller JPEG',
 PHOTO_EXTRAS:'This photo carries too much besides the picture. Save it as a JPEG',
 IMAGE_SIZE:'Invalid image size',
 FILE_TOO_LARGE:'Files can be up to 10 MB',
 FILE_TYPE:'Only PDF, image (PNG, JPEG, WebP) and text files',
 FILES_LIMIT:({max}:{max:number})=>`Up to ${max} files per stay`,
 FILE_NOT_FOUND:'File not found',
 RECEIPT_NOT_FOUND:'Receipt not found',
 RECEIPT_READ_FAILED:'Extraction failed. Retry or enter the receipt manually.',
 RECEIPT_RETRY_FAILED_ONLY:'Only failed receipts can be retried',
 RECEIPT_MANUAL_FAILED_ONLY:'Only failed receipts can be entered manually',
 RECEIPT_NOT_DISMISSIBLE:'This receipt cannot be dismissed',
 RECEIPTS_SAME:'Choose different receipts',
 RECEIPT_BEING_READ:'A receipt is being read right now; try again in a moment',
 RECEIPT_NOT_IN_INBOX:'Only receipts in the inbox can be combined',
 RECEIPTS_CHANGED:'The receipts changed; try again',
 RECEIPT_PAGES_LIMIT:({max}:{max:number})=>`A receipt can have at most ${max} photos`,
 RECEIPT_PAGE_MISSING:'Missing receipt page',
 RECEIPT_PAGE_UNKNOWN:'No such page',
 RECEIPT_PAGES_CHANGED:'Receipt pages have changed',
 RECEIPT_PAGES_EXIST:'Receipt pages already exist',
 // Expenses
 EXPENSE_NOT_DRAFT:'Posted and void expenses cannot return to draft',
 EXPENSE_NEW_VOID:'Cannot void a new expense',
 FOREIGN_CURRENCY_SAME:'A foreign amount needs a currency other than the trip currency',
 FOREIGN_ENTRY_CLOSED:({currency}:{currency:PaidCurrency})=>`This trip is not taking ${currency} amounts: no exchange rate is set. An organizer can set one in trip settings.`,
 FOREIGN_NOT_SIMPLE:'Only a single-item expense or a scanned receipt can record a foreign amount',
 PAID_NOT_STATED:({currency}:{currency:ExtraCurrency})=>`This expense was paid in ${currency}. Update the app to change its amount`,
 RECEIPT_CURRENCY_NOT_STATED:'Say which currency this receipt was paid in. Update the app to post it',
 PAYER_UNKNOWN:'Unknown payer',
 RECEIPT_EXPENSE_DRAFT:'Confirm a receipt expense instead of saving a draft',
 PAYERS_MISMATCH:'Payers do not match total',
 /** Not from the server: the edit form and the assistant's tools refuse this themselves (credits.ts). */
 PAYER_HAS_CREDIT:({family}:{family:string})=>`This expense has a credit for ${family} only. To change who paid, void the expense and review the receipt again.`,
 HISTORY_UNVERIFIED:'Verify historical allocations with an organizer before changing this expense',
 STATUS_ONLY:'Void or restore without changing the amount, payers or split',
 PARTICIPANTS_CHANGED:'Event participants changed; review split again',
 WEIGHTS_MISMATCH:'Event weights do not match',
 COVERING_FAMILY_UNKNOWN:'Unknown covering family',
 AMOUNT_REQUIRED:'An expense needs an amount before it can be posted',
 LINES_MISMATCH:'Receipt lines do not match total',
 ITEM_SPLIT_MISMATCH:'Item split does not match item',
 RECEIPT_LINK_FIXED:'Receipts cannot be moved between expenses',
 EXPENSE_RECEIPTS_LIMIT:({max}:{max:number})=>`An expense can have at most ${max} receipts`,
 DUPLICATE_CHANGED:'One of the two expenses changed, or someone has already answered. Look at them again.',
 RECEIPT_NOT_READY:'Receipt is not ready for review',
 HISTORY_SPLIT:'Historical split cannot be verified',
 HISTORY_ALLOCATIONS:'Invalid historical allocations',
 VOID_NOT_DELETE:'Void expenses instead of deleting',
 // Links to one's own Wise transactions
 LINK_INVALID:'Invalid link',
 LINK_EXPENSE:'This expense cannot be linked. It may have been voided, or not been sent yet.',
 LINKS_LIMIT:({max}:{max:number})=>`You can have up to ${max} links in one trip. Remove one first`,
 LINKS_TOTAL:({max}:{max:number})=>`You can have up to ${max} links in all your trips. Remove one first`,
 // Feedback
 FEEDBACK_EMPTY:'Write a few words first',
 FEEDBACK_TOO_LONG:'Feedback can have up to 2,000 characters',
 FEEDBACK_LIMIT:'That was a lot of feedback in a short time. Try again in an hour.',
 /** The same for a report that never existed and for one of somebody else. */
 REPORT_NOT_FOUND:'Report not found',
 CRASH_NOT_FOUND:'Crash not found',
 STATISTICS_NOT_ALLOWED:'How the app is used is counted only after a yes',
 // Repayments and balances
 BALANCES_REVIEW:'Invalid balances. Review the ledger before settling.',
 BALANCES_BEFORE_ARCHIVE:'Invalid balances must be resolved before archiving',
 BALANCES_BEFORE_REPAYMENT:'Invalid balances must be resolved before repayment',
 SETTLE_FIRST:({open}:{open:number})=>`Settle up first: ${open} repayment${open===1?' is':'s are'} still open`,
 REPAYMENT_INVALID:'Invalid repayment',
 // People, plans, lists, stays and travel
 PRIVATE_ITEM_FAMILY:'Only your own family’s items can be private',
 FAMILY_IN_USE:'Family is in use',
 PERSON_IN_USE:'Person is in use',
 PERSON_IN_EVENTS:'Remove this person from planned events first',
 PERSON_IN_TRAVEL:'Remove this person from travel first',
 PERSON_IN_STAYS:'Remove this person from stays first',
 TRANSPORT_IN_USE:'Travel legs still use this car or flight',
 EVENT_HAS_EXPENSE:'Event is linked to an expense',
 FAMILY_UNKNOWN:'Unknown family',
 EMAIL_TAKEN:'Someone on this trip already uses that email',
 PARTICIPANT_UNKNOWN:'Unknown participant',
 TRANSPORT_UNKNOWN:'Unknown transport',
 GUEST_UNKNOWN:'Unknown guest',
 ARRIVAL_FAMILY_UNKNOWN:'Unknown family in arrivals',
 ARRIVAL_PERSON_UNKNOWN:'Unknown person in arrivals',
 BOOKING_CHANGED:'Booking cost changed',
 BOOKING_LINK:'Invalid booking cost link',
 BOOKING_UNKNOWN:'Unknown booking cost',
 VEHICLE_UNKNOWN:'Unknown car or flight',
 TRAVELLER_UNKNOWN:'Unknown traveller',
 EVENT_UNKNOWN:'Unknown event',
 RESTAURANT_NO_SHOPPING:'Restaurants have no shopping list',
 // What the form checks of model.ts refuse
 PRIVATE_ITEM_NO_FAMILY:'A private item belongs to a family',
 RATE_DECIMALS:'Use at most 6 decimal places',
 FOREIGN_INCOMPLETE:'A foreign amount needs its currency, amount and rate',
 PAID_ONE_CURRENCY:'An amount is paid in one currency only',
 FOREIGN_SIGN:'The foreign amount must have the same sign as the total',
 FOREIGN_MISMATCH:'The converted amount does not match the total',
 ARRIVAL_WHO:'Choose a family or a person',
 ARRIVAL_ORDER:'Departure must be after arrival',
 STAY_DATES:'Check-out must be on or after the first night',
 FLIGHT_NUMBER:'Use a flight number like LH 1172',
 LEG_ORDER:'Arrival must be after departure',
 // The ledger (accounting.ts)
 SPLIT_INVALID:'Invalid split',
 SPLIT_WEIGHTS:'Invalid weighted split',
 SPLIT_NO_WEIGHT:'Split needs a positive weight',
 SPLITS_MISMATCH:'Splits do not match total',
 SPLIT_AMOUNT:'Invalid split amount',
 FIXED_AMOUNT:'Invalid fixed amount',
 FIXED_EXCEEDS:'Fixed coverage exceeds split',
 FAMILIES_INVALID:'Invalid families',
 LEDGER_AMOUNT:'Invalid ledger amount',
 LEDGER_ALLOCATIONS:'Invalid expense allocations',
 LEDGER_UNBALANCED:'Expense does not balance',
 PAYMENT_INVALID:'Invalid payment',
 BALANCES_UNBALANCED:'Balances do not conserve money',
} as const;
type Registry=typeof ERRORS;
export type ErrorCode=keyof Registry;
export type ErrorParams=Record<string,string|number>;
/** What a code needs besides itself: nothing, or its parameters. */
export type ErrorArgs<C extends ErrorCode>=Registry[C] extends (params:infer P)=>string?[params:P]:[];
export const isErrorCode=(code:unknown):code is ErrorCode=>typeof code==='string'&&Object.hasOwn(ERRORS,code);
export function errorMessage<C extends ErrorCode>(code:C,...args:ErrorArgs<C>):string{
 const text=ERRORS[code] as string|((params:unknown)=>string);
 return typeof text==='string'?text:text(args[0]);
}
const byText=new Map<unknown,ErrorCode>((Object.keys(ERRORS) as ErrorCode[]).map(code=>[ERRORS[code],code]));
/** The code for input that failed validation: that of a check with its own text, or INVALID_INPUT. */
export const inputCode=(issues:readonly {message:string}[]):ErrorCode=>issues.map(i=>byText.get(i.message)).find(code=>code!==undefined)??'INVALID_INPUT';
/** An error for people: `message` is the English text, `code` and `params` are what the app translates. */
export class CodedError<C extends ErrorCode=ErrorCode> extends Error{
 readonly params?:ErrorParams;
 constructor(readonly code:C,...args:ErrorArgs<C>){super(errorMessage(code,...args));if(args[0])this.params=args[0] as ErrorParams;}
}
