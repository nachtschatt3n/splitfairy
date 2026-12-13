import {IntlMessageFormat} from 'intl-messageformat';
import {language,locale,type Language} from './i18n.js';

// Complete sentences let translators choose plural categories and word order.
const english={
 days:'{count, plural, one {# day} other {# days}}',
 overdue:'Overdue {count, plural, one {# day} other {# days}} · settle up',
 logout:'{count, plural, one {# unsynced change} other {# unsynced changes}} on this device will be lost. Sign out anyway?',
 ready:'{count, plural, one {# receipt} other {# receipts}} ready',
 queued:'{count, plural, one {# receipt saved on this device. It} other {# receipts saved on this device. They}} will upload when you reconnect.',
 uploaded:'{count, plural, one {# receipt uploaded. The fairy is reading it; review it} other {# receipts uploaded. The fairy is reading them; review them}} in Expenses shortly.',
 failed:'{sent, plural, one {# receipt} other {# receipts}} uploaded; {count, plural, one {# receipt could not be uploaded. Try it again.} other {# receipts could not be uploaded. Try them again.}}',
};
const messages:Record<Language,typeof english>={en:english,de:{
 days:'{count, plural, one {# Tag} other {# Tage}}',
 overdue:'Seit {count, plural, one {# Tag} other {# Tagen}} überfällig · abrechnen',
 logout:'{count, plural, one {# nicht synchronisierte Änderung geht} other {# nicht synchronisierte Änderungen gehen}} auf diesem Gerät verloren. Trotzdem abmelden?',
 ready:'{count, plural, one {# Beleg bereit} other {# Belege bereit}}',
 queued:'{count, plural, one {# Beleg auf diesem Gerät gespeichert. Er wird hochgeladen} other {# Belege auf diesem Gerät gespeichert. Sie werden hochgeladen}}, sobald du wieder online bist.',
 uploaded:'{count, plural, one {# Beleg hochgeladen. Prüfe ihn} other {# Belege hochgeladen. Prüfe sie}} gleich unter „Ausgaben“.',
 failed:'{sent, plural, one {# Beleg} other {# Belege}} hochgeladen. {count, plural, one {# Beleg konnte} other {# Belege konnten}} nicht hochgeladen werden. Versuche es erneut.',
}};
const compiled=new Map<string,IntlMessageFormat>();
export function countMessage(id:keyof typeof english,count:number,sent=0){
 const key=language()+':'+id;
 let format=compiled.get(key);
 if(!format){
  format=new IntlMessageFormat(messages[language()][id],locale(),undefined,{ignoreTag:true});
  compiled.set(key,format);
 }
 return String(format.format({count,sent}));
}
