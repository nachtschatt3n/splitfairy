import {ERRORS,errorMessage,inputCode,isErrorCode,type ErrorCode,type ErrorParams} from '../../../../packages/domain/src/errors.js';
import type {Language} from '../../../../packages/domain/src/language.js';
import type {PaidCurrency} from '../../../../packages/domain/src/model.js';
import {getLanguage} from '../language.js';
import {plural} from './messages.js';

/** Refusals the app itself makes, next to the server's (ERRORS). Stored with changes that wait on this device. */
export const LOCAL_ERRORS={
 SERVER_UNREADABLE:'Unexpected server response. Reconnect and try again.',
 REFUSED_AS_TOO_LARGE:'This is too large for the server to accept.',
 SESSION_EXPIRED:'Sign in again to continue.',
 OTHER_ACCOUNT:'The active account changed. Reload this page.',
 BUILDS_ON_REFUSED:'It builds on an earlier change to the same item that was not saved.',
 OFFLINE_PERSONAL_ONLY:'Offline saving requires a personal device.',
 RETRY_MISMATCH:'Retry does not match the queued change.',
 OFFLINE_SEQUENCE:'Invalid offline sequence.',
 UPLOAD_SHARED_DEVICE:'Reconnect to upload on a shared device.',
 REPAYMENT_GONE:'This repayment was recorded before, and somebody has removed it since. Record it again if it is right.',
 ALREADY_HANDLED:'Already handled. Refresh to see the latest change.',
 TRIP_READ_ONLY:'This trip is read-only.',
 FILE_UNREADABLE:'This file can no longer be read on this device. Please choose it again.',
 UPLOAD_RUNNING:'This photo is being sent right now. Try again in a moment.',
 COMPARE_FIRST:'This item changed. Compare it with the server first.',
 SYNC_BEFORE_DISABLING:'Sync all changes before switching off offline access.',
 /** Instead of what a server that does not know these answers says about them (see `answerError`). */
 ANSWER_NOT_TAKEN:'The server cannot take this answer right now. Please try again later.',
 /** For a failed request only the German text is shown: English keeps the browser's own words (see `unreachable`). */
 UNREACHABLE:'Splitfairy cannot be reached. Check your connection and try again.',
 /** In both languages (see `notKept`). */
 DEVICE_FULL:'This device has no room left. Your change was not kept.',
} as const;
export type LocalErrorCode=keyof typeof LOCAL_ERRORS;
/** An error of the app itself: English `message`, translated by its code like a server error. */
export class LocalError extends Error{constructor(readonly code:LocalErrorCode){super(LOCAL_ERRORS[code]);}}

type German<R>={[C in keyof R]:R[C] extends string?string:R[C]};
/** A code without a German text does not compile. */
const LOCAL_DE:German<typeof LOCAL_ERRORS>={
 SERVER_UNREADABLE:'Unerwartete Antwort vom Server. Verbinde dich neu und versuch es noch einmal.',
 REFUSED_AS_TOO_LARGE:'Das ist zu groß. Der Server nimmt es nicht an.',
 SESSION_EXPIRED:'Melde dich wieder an, um weiterzumachen.',
 OTHER_ACCOUNT:'Inzwischen ist ein anderes Konto angemeldet. Lade diese Seite neu.',
 BUILDS_ON_REFUSED:'Diese Änderung baut auf einer früheren am selben Eintrag auf, die nicht gespeichert wurde.',
 OFFLINE_PERSONAL_ONLY:'Offline speichern geht nur auf einem persönlichen Gerät.',
 RETRY_MISMATCH:'Der neue Versuch passt nicht zur wartenden Änderung.',
 OFFLINE_SEQUENCE:'Die Reihenfolge der Offline-Änderungen ist ungültig.',
 UPLOAD_SHARED_DEVICE:'Auf einem geteilten Gerät brauchst du zum Hochladen eine Verbindung.',
 REPAYMENT_GONE:'Diese Rückzahlung war schon eingetragen, und jemand hat sie inzwischen entfernt. Trag sie noch einmal ein, wenn sie stimmt.',
 ALREADY_HANDLED:'Schon erledigt. Lade neu, um den aktuellen Stand zu sehen.',
 TRIP_READ_ONLY:'Diese Reise kannst du nur ansehen.',
 FILE_UNREADABLE:'Diese Datei kann auf diesem Gerät nicht mehr gelesen werden. Bitte wähle sie noch einmal aus.',
 UPLOAD_RUNNING:'Dieses Foto wird gerade gesendet. Versuch es gleich noch einmal.',
 COMPARE_FIRST:'Dieser Eintrag wurde geändert. Vergleiche ihn zuerst mit dem Stand auf dem Server.',
 SYNC_BEFORE_DISABLING:'Synchronisiere erst alle Änderungen, bevor du den Offline-Zugriff ausschaltest.',
 ANSWER_NOT_TAKEN:'Der Server kann diese Antwort gerade nicht annehmen. Bitte versuch es später noch einmal.',
 UNREACHABLE:'Splitfairy ist nicht erreichbar. Prüfe deine Verbindung und versuch es noch einmal.',
 DEVICE_FULL:'Auf diesem Gerät ist kein Speicherplatz mehr frei. Deine Änderung wurde nicht gespeichert.',
};
const DE:German<typeof ERRORS>={
 SIGN_IN_REQUIRED:'Bitte melde dich an.',
 ACCOUNT_CHANGED:'Inzwischen ist ein anderes Konto angemeldet.',
 ACCESS_TOKEN_INVALID:'Das Zugriffstoken ist ungültig oder wurde widerrufen.',
 ACCESS_DENIED:'Dafür fehlt dir die Berechtigung.',
 TRIP_ACCESS_DENIED:'Du hast keinen Zugriff auf diese Reise.',
 CROSS_ORIGIN_WRITE:'Diese Änderung kam von einer fremden Seite und wurde abgelehnt.',
 ORIGIN_INVALID:'Die Herkunft der Anfrage ist ungültig.',
 SIGN_IN_CODE_INVALID:'Der Code ist ungültig oder abgelaufen.',
 SIGN_IN_LOCKED:'Zu viele falsche Codes für diese Adresse. Warte bis zu einer Stunde oder bitte den Administrator um einen Anmeldelink.',
 SIGN_IN_NOT_ALLOWED:'Mit dieser Adresse kannst du dich nicht mehr anmelden.',
 SIGN_IN_LINK_USED:'Dieser Anmeldelink ist abgelaufen oder wurde schon benutzt.',
 SIGN_IN_LINK_ADDRESS:'Diese Adresse kann sich nicht anmelden: Lade sie zu einer Reise ein oder erlaube die Registrierung.',
 SIGN_IN_MAIL_FAILED:'Die E-Mail mit dem Code konnte nicht gesendet werden. Bitte versuch es später noch einmal.',
 TOKENS_LIMIT:({max})=>`Du kannst höchstens ${max} Zugriffstoken haben. Widerrufe zuerst eines.`,
 TOKEN_NOT_FOUND:'Dieses Zugriffstoken gibt es nicht.',
 INVALID_INPUT:'Eine Angabe stimmt nicht. Prüfe deine Eingabe.',
 RATE_LIMITED:'Zu viele Versuche. Bitte warte eine Weile und versuch es dann noch einmal.',
 TOO_LARGE:'Das ist zu groß. Der Server nimmt es nicht an.',
 TOO_MANY_PARTS:'Das hat zu viele Teile. Der Server nimmt es nicht an.',
 TOO_MUCH_AT_ONCE:'Das war zu viel auf einmal. Versuch es gleich noch einmal.',
 REQUEST_STOPPED:'Die Anfrage wurde abgebrochen.',
 STORAGE_FULL:'Auf dem Server wird der Speicherplatz knapp. Er nimmt gerade keine Fotos, Belege oder Dokumente an. Sag der Person Bescheid, die ihn betreibt.',
 INTERNAL:'Auf dem Server ist etwas schiefgegangen. Bitte versuch es noch einmal.',
 NOT_FOUND:'Nicht gefunden.',
 ITEM_CHANGED:'Dieser Eintrag wurde auf einem anderen Gerät geändert.',
 MUTATION_REUSED:'Diese Änderung wurde schon mit anderem Inhalt gesendet.',
 UPLOAD_REUSED:'Dieser Upload wurde schon mit anderem Inhalt gesendet.',
 ITEM_ID_REQUIRED:'Dem Eintrag fehlt seine Kennung.',
 ITEM_NOT_FOUND:'Diesen Eintrag gibt es nicht mehr.',
 ADDRESS_LOOKUP_OFF:'Die Adresssuche ist nicht verfügbar.',
 ADDRESS_LOOKUP_FAILED:'Die Adresssuche hat nicht geklappt. Tipp die Adresse stattdessen ein.',
 RATE_LOOKUP_OFF:'Dieses Splitfairy holt keine Wechselkurse.',
 RATE_LOOKUP_FAILED:'Von Wise kam kein Kurs. Versuch es später noch einmal oder tipp den Kurs ein.',
 TRIP_ARCHIVED:'Die Reise ist archiviert.',
 TRIP_CURRENCY_UNSUPPORTED:'Diese Reisewährung wird nicht unterstützt.',
 CURRENCY_UNSUPPORTED:'Diese Währung wird nicht unterstützt.',
 TRIP_CURRENCY_FIXED:'Die Währung der Reise lässt sich nicht ändern.',
 TRIP_DATES_INVALID:'Der letzte Tag darf nicht vor dem ersten liegen, und beide Tage müssen gültig sein.',
 TRIP_FULL:'Diese Reise hat ihre maximale Größe erreicht. Entferne oder kürze zuerst etwas, oder mach in einer neuen Reise weiter.',
 TRIP_TOO_LONG:'Eine Reise kann höchstens 366 Tage dauern.',
 NAME_REQUIRED:'Bitte gib einen Namen ein.',
 NORMAL_SPLIT_UNKNOWN:'Diese übliche Aufteilung gibt es nicht.',
 THEME_UNKNOWN:'Dieses Aussehen gibt es nicht.',
 RATE_INVALID:'Der Wechselkurs ist ungültig.',
 RATES_INVALID:'Die Wechselkurse sind ungültig.',
 RATES_CURRENCY:({currency})=>`Für ${currency} lässt sich kein Wechselkurs eintragen.`,
 RATES_VALUE:({currency})=>`Der Wechselkurs für ${currency} ist ungültig.`,
 TRIP_HAS_MONEY:'Reisen mit Ausgaben oder Rückzahlungen kannst du archivieren, aber nicht löschen.',
 INVITATION_INVALID:'Diese Einladung ist ungültig.',
 INVITES_LIMIT:'Zu viele Einladungen per E-Mail. Bitte versuch es morgen noch einmal.',
 ALREADY_MEMBER:'Diese Person ist schon dabei.',
 NOT_A_MEMBER:'Diese Person gehört nicht zur Reise.',
 OWN_ACCESS:'Deinen eigenen Zugriff kannst du nicht entfernen.',
 LAST_ORGANIZER:'Eine Reise braucht mindestens einen Organisator.',
 ROLE_UNKNOWN:'Diese Rolle gibt es nicht.',
 STAY_NOT_FOUND:'Diese Unterkunft gibt es nicht mehr.',
 PLAN_NOT_FOUND:'Diesen Programmpunkt gibt es nicht mehr.',
 PHOTO_TARGET:'Wähle eine Unterkunft oder einen Programmpunkt.',
 PHOTOS_LIMIT:({max})=>`Jeweils höchstens ${max} Fotos.`,
 PHOTO_NOT_FOUND:'Dieses Foto gibt es nicht mehr.',
 PHOTO_INVALID:'Dieses Foto kann nicht gelesen werden.',
 PHOTO_TOO_LARGE:'Dieses Foto ist für sein Format zu groß. Speichere es als kleineres JPEG.',
 PHOTO_EXTRAS:'In diesem Foto steckt zu viel außer dem Bild. Speichere es als JPEG.',
 IMAGE_SIZE:'Die Größe des Bildes passt nicht.',
 FILE_TOO_LARGE:'Dateien dürfen höchstens 10 MB groß sein.',
 FILE_TYPE:'Nur PDF, Bilder (PNG, JPEG, WebP) und Textdateien.',
 FILES_LIMIT:({max})=>`Höchstens ${max} Dateien pro Unterkunft.`,
 FILE_NOT_FOUND:'Diese Datei gibt es nicht mehr.',
 RECEIPT_NOT_FOUND:'Diesen Beleg gibt es nicht mehr.',
 RECEIPT_READ_FAILED:'Der Beleg konnte nicht gelesen werden. Versuch es noch einmal oder gib ihn von Hand ein.',
 RECEIPT_RETRY_FAILED_ONLY:'Nur fehlgeschlagene Belege können noch einmal gelesen werden.',
 RECEIPT_MANUAL_FAILED_ONLY:'Nur fehlgeschlagene Belege können von Hand eingegeben werden.',
 RECEIPT_NOT_DISMISSIBLE:'Dieser Beleg kann nicht verworfen werden.',
 RECEIPTS_SAME:'Wähle verschiedene Belege.',
 RECEIPT_BEING_READ:'Ein Beleg wird gerade gelesen. Versuch es gleich noch einmal.',
 RECEIPT_NOT_IN_INBOX:'Nur neue Belege lassen sich zusammenfügen.',
 RECEIPTS_CHANGED:'Die Belege haben sich geändert. Versuch es noch einmal.',
 RECEIPT_PAGES_LIMIT:({max})=>`Ein Beleg kann höchstens ${max} Fotos haben.`,
 RECEIPT_PAGE_MISSING:'Eine Seite des Belegs fehlt.',
 RECEIPT_PAGE_UNKNOWN:'Diese Seite gibt es nicht.',
 RECEIPT_PAGES_CHANGED:'Die Seiten des Belegs haben sich geändert.',
 RECEIPT_PAGES_EXIST:'Die Seiten des Belegs gibt es schon.',
 EXPENSE_NOT_DRAFT:'Eingetragene und stornierte Ausgaben können kein Entwurf mehr werden.',
 EXPENSE_NEW_VOID:'Eine neue Ausgabe kann nicht storniert sein.',
 FOREIGN_CURRENCY_SAME:'Ein Fremdbetrag braucht eine andere Währung als die der Reise.',
 FOREIGN_ENTRY_CLOSED:({currency})=>`Diese Reise nimmt keine Beträge in ${currency} an: Es ist kein Wechselkurs hinterlegt. Ein Organisator kann ihn in den Reiseeinstellungen eintragen.`,
 FOREIGN_NOT_SIMPLE:'Einen Fremdbetrag kann nur eine Ausgabe mit einer Position oder ein gescannter Beleg haben.',
 PAID_NOT_STATED:({currency})=>`Diese Ausgabe wurde in ${currency} bezahlt. Aktualisiere die App, um den Betrag zu ändern.`,
 RECEIPT_CURRENCY_NOT_STATED:'Es fehlt, in welcher Währung dieser Beleg bezahlt wurde. Aktualisiere die App, um ihn einzutragen.',
 PAYER_UNKNOWN:'Die Familie, die bezahlt hat, gibt es nicht mehr.',
 RECEIPT_EXPENSE_DRAFT:'Bestätige die Ausgabe zum Beleg, statt einen Entwurf zu speichern.',
 PAYERS_MISMATCH:'Die bezahlten Beträge ergeben nicht die Summe.',
 PAYER_HAS_CREDIT:({family})=>`Diese Ausgabe enthält eine Gutschrift nur für ${family}. Um zu ändern, wer bezahlt hat, storniere die Ausgabe und prüfe den Beleg erneut.`,
 HISTORY_UNVERIFIED:'Lass die früheren Anteile von einem Organisator prüfen, bevor du diese Ausgabe änderst.',
 STATUS_ONLY:'Beim Stornieren oder Wiederherstellen dürfen sich Betrag, Zahler und Aufteilung nicht ändern.',
 PARTICIPANTS_CHANGED:'Beim Programmpunkt sind inzwischen andere dabei. Prüfe die Aufteilung noch einmal.',
 WEIGHTS_MISMATCH:'Die Anteile passen nicht zum Programmpunkt.',
 COVERING_FAMILY_UNKNOWN:'Die Familie, die übernimmt, gibt es nicht mehr.',
 AMOUNT_REQUIRED:'Eine Ausgabe braucht einen Betrag, bevor sie eingetragen werden kann.',
 LINES_MISMATCH:'Die Positionen ergeben nicht die Summe des Belegs.',
 ITEM_SPLIT_MISMATCH:'Die Aufteilung passt nicht zur Position.',
 RECEIPT_LINK_FIXED:'Belege können nicht zu einer anderen Ausgabe verschoben werden.',
 EXPENSE_RECEIPTS_LIMIT:({max})=>`Eine Ausgabe kann höchstens ${max} Belege haben.`,
 DUPLICATE_CHANGED:'Eine der beiden Ausgaben wurde geändert, oder jemand hat schon geantwortet. Sieh sie dir noch einmal an.',
 RECEIPT_NOT_READY:'Der Beleg kann noch nicht geprüft werden.',
 HISTORY_SPLIT:'Die frühere Aufteilung lässt sich nicht bestätigen.',
 HISTORY_ALLOCATIONS:'Die früheren Anteile sind ungültig.',
 VOID_NOT_DELETE:'Ausgaben werden storniert, nicht gelöscht.',
 LINK_INVALID:'Diese Verknüpfung ist ungültig.',
 LINK_EXPENSE:'Diese Ausgabe kann nicht verknüpft werden. Vielleicht wurde sie storniert oder noch nicht gesendet.',
 LINKS_LIMIT:({max})=>`Du kannst höchstens ${max} Verknüpfungen in einer Reise haben. Löse zuerst eine.`,
 LINKS_TOTAL:({max})=>`Du kannst höchstens ${max} Verknüpfungen in allen deinen Reisen haben. Löse zuerst eine.`,
 KEY_OFF:'Für dieses Konto ist der Abruf von Wise nicht verfügbar.',
 KEY_SHAPE:'Das sieht nicht wie ein Schlüssel von Wise aus. Kopiere ihn vollständig und ohne Leerzeichen.',
 KEY_READ_ONLY:'Bestätige, dass der Schlüssel nur lesen darf.',
 KEY_MISSING:'Es ist kein Schlüssel gespeichert.',
 KEY_UNREADABLE:'Dein gespeicherter Schlüssel lässt sich nicht mehr lesen. Gib ihn bitte noch einmal ein.',
 KEY_REFUSED:'Wise nimmt diesen Schlüssel nicht an. Erstelle bei Wise einen neuen und gib ihn hier ein.',
 KEY_APPROVAL:'Wise verlangt dafür eine Freigabe, die Splitfairy nicht geben kann. Wähle stattdessen einen Kontoauszug als Datei.',
 KEY_DENIED:'Mit diesem Schlüssel gibt Wise keine Transaktionen heraus. Wähle stattdessen einen Kontoauszug als Datei.',
 KEY_NO_PROFILE:'Zu diesem Schlüssel gehört kein privates Wise-Konto.',
 KEY_BUSY:({minutes})=>`Das waren gerade zu viele Anfragen. Versuch es in ${minutes} ${plural.de(minutes,'Minute','Minuten')} noch einmal.`,
 KEY_SERVICE_DOWN:'Wise ist gerade nicht erreichbar. Versuch es später noch einmal oder wähle einen Kontoauszug als Datei.',
 KEY_FORMAT:'Wise hat anders geantwortet als erwartet. Es wurde nichts übernommen. Wähle stattdessen einen Kontoauszug als Datei.',
 KEY_TOO_MANY:'In dieser Zeit gibt es zu viele Transaktionen zum Abrufen. Wähle stattdessen einen Kontoauszug als Datei.',
 FEEDBACK_EMPTY:'Schreib zuerst ein paar Worte.',
 FEEDBACK_TOO_LONG:'Feedback darf höchstens 2.000 Zeichen haben.',
 FEEDBACK_LIMIT:'Das war viel Feedback in kurzer Zeit. Versuch es in einer Stunde noch einmal.',
 REPORT_NOT_FOUND:'Diese Meldung gibt es nicht.',
 CRASH_NOT_FOUND:'Diesen Absturz gibt es nicht.',
 STATISTICS_NOT_ALLOWED:'Wie du die App nutzt, wird nur gezählt, wenn du Ja gesagt hast.',
 BALANCES_REVIEW:'Die Salden stimmen nicht. Prüfe die Ausgaben, bevor ihr abrechnet.',
 BALANCES_BEFORE_ARCHIVE:'Die Salden stimmen nicht. Klärt das, bevor ihr die Reise archiviert.',
 BALANCES_BEFORE_REPAYMENT:'Die Salden stimmen nicht. Klärt das, bevor ihr eine Rückzahlung eintragt.',
 SETTLE_FIRST:({open})=>`Rechnet zuerst ab: ${open} ${plural.de(open,'Rückzahlung ist','Rückzahlungen sind')} noch offen.`,
 REPAYMENT_INVALID:'Diese Rückzahlung ist ungültig.',
 PRIVATE_ITEM_FAMILY:'Nur Sachen deiner eigenen Familie können privat sein.',
 FAMILY_IN_USE:'Diese Familie wird noch verwendet.',
 PERSON_IN_USE:'Diese Person wird noch verwendet.',
 PERSON_IN_EVENTS:'Nimm diese Person zuerst aus den Programmpunkten.',
 PERSON_IN_TRAVEL:'Nimm diese Person zuerst aus den Strecken.',
 PERSON_IN_STAYS:'Nimm diese Person zuerst aus den Unterkünften.',
 TRANSPORT_IN_USE:'Dieses Auto oder dieser Flug wird noch für eine Strecke gebraucht.',
 EVENT_HAS_EXPENSE:'Zu diesem Programmpunkt gehört eine Ausgabe.',
 FAMILY_UNKNOWN:'Diese Familie gibt es nicht mehr.',
 EMAIL_TAKEN:'Jemand auf dieser Reise benutzt diese E-Mail-Adresse schon.',
 PARTICIPANT_UNKNOWN:'Eine der Personen gibt es nicht mehr.',
 TRANSPORT_UNKNOWN:'Dieses Auto oder diesen Flug gibt es nicht mehr.',
 GUEST_UNKNOWN:'Einen der Gäste gibt es nicht mehr.',
 ARRIVAL_FAMILY_UNKNOWN:'Eine Familie bei den Anreisen gibt es nicht mehr.',
 ARRIVAL_PERSON_UNKNOWN:'Eine Person bei den Anreisen gibt es nicht mehr.',
 BOOKING_CHANGED:'Die Buchungskosten wurden geändert.',
 BOOKING_LINK:'Die Verknüpfung mit den Buchungskosten ist ungültig.',
 BOOKING_UNKNOWN:'Diese Buchungskosten gibt es nicht mehr.',
 VEHICLE_UNKNOWN:'Dieses Auto oder diesen Flug gibt es nicht mehr.',
 TRAVELLER_UNKNOWN:'Eine der mitreisenden Personen gibt es nicht mehr.',
 EVENT_UNKNOWN:'Diesen Programmpunkt gibt es nicht mehr.',
 RESTAURANT_NO_SHOPPING:'Restaurants haben keine Einkaufsliste.',
 PRIVATE_ITEM_NO_FAMILY:'Private Sachen brauchen eine Familie.',
 RATE_DECIMALS:'Der Wechselkurs darf höchstens 6 Stellen nach dem Komma haben.',
 FOREIGN_INCOMPLETE:'Ein Fremdbetrag braucht Währung, Betrag und Wechselkurs.',
 PAID_ONE_CURRENCY:'Ein Betrag kann nur in einer Währung bezahlt sein.',
 FOREIGN_SIGN:'Fremdbetrag und Summe müssen beide eine Ausgabe oder beide eine Erstattung sein.',
 FOREIGN_MISMATCH:'Der umgerechnete Betrag passt nicht zur Summe.',
 ARRIVAL_WHO:'Wähle eine Familie oder eine Person.',
 ARRIVAL_ORDER:'Die Abreise muss nach der Anreise liegen.',
 STAY_DATES:'Der Check-out darf nicht vor der ersten Nacht liegen.',
 FLIGHT_NUMBER:'Gib die Flugnummer so ein: LH 1172.',
 LEG_ORDER:'Die Ankunft muss nach dem Start liegen.',
 SPLIT_INVALID:'Die Aufteilung ist ungültig.',
 SPLIT_WEIGHTS:'Die Anteile sind ungültig.',
 SPLIT_NO_WEIGHT:'Mindestens eine Person braucht einen Anteil.',
 SPLITS_MISMATCH:'Die Aufteilung ergibt nicht die Summe.',
 SPLIT_AMOUNT:'Ein Betrag in der Aufteilung ist ungültig.',
 FIXED_AMOUNT:'Ein fester Betrag ist ungültig.',
 FIXED_EXCEEDS:'Die festen Beträge sind höher als die Summe.',
 FAMILIES_INVALID:'Die Familien der Reise sind ungültig.',
 LEDGER_AMOUNT:'Ein eingetragener Betrag ist ungültig.',
 LEDGER_ALLOCATIONS:'Die Anteile einer Ausgabe sind ungültig.',
 LEDGER_UNBALANCED:'Eine Ausgabe geht nicht auf.',
 PAYMENT_INVALID:'Eine Rückzahlung ist ungültig.',
 BALANCES_UNBALANCED:'Die Salden gehen nicht auf.',
};
/** Texts without a code: stored by an older version, or on the server (a receipt's `error`). */
const codeOf=new Map<string|null,string>([...Object.entries(ERRORS),...Object.entries(LOCAL_ERRORS)].reverse().map(([code,text])=>[typeof text==='string'?text:null,code]));
/** The same error, message included, with a code of ours. A DOMException has a read-only `code` of its own, so plain assignment would throw. */
const mark=(error:unknown,code:LocalErrorCode)=>error instanceof Error?Object.defineProperty(error,'code',{value:code,configurable:true}):error;
/** Marks a request that did not get through. Only `api.ts` can tell: IndexedDB has errors of the same names. */
export const unreachable=(error:unknown)=>mark(error,'UNREACHABLE');
/** Chromium aborts the transaction, so Dexie's error is an AbortError that names the reason only in its message. */
const deviceFull=(error:unknown):boolean=>error instanceof Error&&(error.name==='QuotaExceededError'||error.message.startsWith('QuotaExceededError')||deviceFull((error as {inner?:unknown}).inner));
/** Marks a change this device could not keep because it is full. For writes that were undone as a whole. */
export const notKept=(error:unknown)=>deviceFull(error)?mark(error,'DEVICE_FULL'):error;
type Coded={message?:string;error?:string;code?:unknown;params?:unknown};
const german=(code:unknown,params:unknown):string|undefined=>{
 const text=typeof code!=='string'?undefined:isErrorCode(code)?DE[code]:Object.hasOwn(LOCAL_DE,code)?LOCAL_DE[code as LocalErrorCode]:undefined;
 return typeof text==='function'?params&&typeof params==='object'?(text as (params:unknown)=>string)(params):undefined:text;
};
/** The code a text stands for: one of ours, or the list of issues the server sends for a refused form. */
const codeOfText=(text='')=>{
 const known=codeOf.get(text);
 if(known||!text.startsWith('['))return known;
 try{return inputCode(JSON.parse(text));}catch{return undefined;}
};
/** Whether a stored code belongs to the text stored with it. The two codes of the app for errors of the browser always do. */
const agrees=({code,params}:Coded,text:string|undefined)=>{
 if(code==='UNREACHABLE'||code==='DEVICE_FULL')return true;
 const own=({...ERRORS,...LOCAL_ERRORS} as Record<string,string|((params:unknown)=>string)>)[String(code)];
 return (typeof own==='function'?params&&typeof params==='object'?own(params):undefined:own)===text;
};
/** Faults of the app or the device: technical, and in the browser's language. */
const technical=(error:unknown):error is Error=>error instanceof TypeError||error instanceof Error&&['AbortError','TimeoutError','QuotaExceededError'].includes(error.name);
/**
 * What to tell someone about an error: a caught one, one stored with a queued change, or its bare text.
 * English is exactly the error's own text, or `fallback` for something that is not an error. Only a full device,
 * which browsers put in their own words, gets a text of ours. German goes
 * by code; a text nobody translated is shown as it is rather than hidden, except a technical fault.
 * v0.20.0 replaces only the text of a stored refusal and leaves the code, so where the two disagree the text counts.
 */
export function errorText(error:unknown,fallback=''):string{
 const from:Coded=typeof error==='string'?{message:error}:error&&typeof error==='object'?error as Coded:{};
 const text=(error instanceof Error||typeof error==='string'?from.message:from.error)||undefined;
 if(getLanguage()==='en')return from.code==='DEVICE_FULL'?LOCAL_ERRORS.DEVICE_FULL:text??fallback;
 const known=(error instanceof Error||agrees(from,text)?german(from.code,from.params):undefined)??german(codeOfText(text),undefined);
 if(known)return known;
 if(technical(error))return fallback||error.message;
 return text??fallback;
}
/**
 * The same for an answer about two similar expenses. After a rollback the older server refuses the action itself, with a
 * list of issues nobody can read or act on. There is nothing to correct in an answer either.
 */
export function answerError(error:unknown,fallback=''):string{
 const {code,message,error:stored}=error as Coded;
 return code==='INVALID_INPUT'||codeOfText(stored??message)==='INVALID_INPUT'?errorText(new LocalError('ANSWER_NOT_TAKEN')):errorText(error,fallback);
}
/** What to keep with a queued change so it can be shown in any language later. */
export const storedError=(error:unknown):{error:string;code?:string;params?:ErrorParams}=>{
 const {message,code,params}=error as {message:string;code?:string;params?:ErrorParams};
 return {error:message,...(typeof code==='string'?{code}:{}),...(params?{params}:{})};
};
/** The refusal of a foreign amount, before it is sent. */
export const foreignClosed=(currency:PaidCurrency)=>getLanguage()==='de'?DE.FOREIGN_ENTRY_CLOSED({currency}):errorMessage('FOREIGN_ENTRY_CLOSED',{currency});
/** Why the payer stays, before an edit is sent. */
export const payerHasCredit=(family:string)=>getLanguage()==='de'?DE.PAYER_HAS_CREDIT({family}):errorMessage('PAYER_HAS_CREDIT',{family});
/** For tests: every German text, to check against the English ones. */
export const GERMAN_ERRORS={...DE,...LOCAL_DE} as Record<ErrorCode|LocalErrorCode,string|((params:never)=>string)>;
/** The error texts without a value in them, as `errorText` shows them. A picture of the page may show these too. */
export const fixedErrors=(language:Language)=>Object.values<unknown>(language==='de'?GERMAN_ERRORS:{...ERRORS,...LOCAL_ERRORS}).filter((text):text is string=>typeof text==='string');
