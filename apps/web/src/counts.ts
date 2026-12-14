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
},es:{
 days:'{count, plural, one {# día} other {# días}}',
 overdue:'{count, plural, one {# día de retraso} other {# días de retraso}} · saldar cuentas',
 logout:'Se perderán los cambios sin sincronizar en este dispositivo ({count}). ¿Cerrar sesión de todos modos?',
 ready:'{count, plural, one {# ticket listo} other {# tickets listos}}',
 queued:'{count, plural, one {# ticket guardado en este dispositivo. Se subirá} other {# tickets guardados en este dispositivo. Se subirán}} cuando vuelvas a conectarte.',
 uploaded:'{count, plural, one {# ticket subido. Revísalo} other {# tickets subidos. Revísalos}} en Gastos dentro de unos instantes.',
 failed:'{sent, plural, one {# ticket subido} other {# tickets subidos}}. {count, plural, one {No se ha podido subir # ticket} other {No se han podido subir # tickets}}. Vuelve a intentarlo.',
},fr:{
 days:'{count, plural, one {# jour} other {# jours}}',
 overdue:'{count, plural, one {# jour de retard} other {# jours de retard}} · régler les comptes',
 logout:'Les modifications non synchronisées sur cet appareil ({count}) seront perdues. Se déconnecter quand même ?',
 ready:'{count, plural, one {# ticket prêt} other {# tickets prêts}}',
 queued:'{count, plural, one {# ticket enregistré sur cet appareil. Il sera envoyé} other {# tickets enregistrés sur cet appareil. Ils seront envoyés}} à la prochaine connexion.',
 uploaded:'{count, plural, one {# ticket envoyé. Vérifiez-le} other {# tickets envoyés. Vérifiez-les}} dans Dépenses dans quelques instants.',
 failed:'{sent, plural, one {# ticket envoyé} other {# tickets envoyés}}. Échec de l’envoi de {count, plural, one {# ticket} other {# tickets}}. Réessayez.',
},it:{
 days:'{count, plural, one {# giorno} other {# giorni}}',
 overdue:'{count, plural, one {# giorno di ritardo} other {# giorni di ritardo}} · salda i conti',
 logout:'Perderai le modifiche non sincronizzate su questo dispositivo ({count}). Vuoi uscire comunque?',
 ready:'{count, plural, one {# scontrino pronto} other {# scontrini pronti}}',
 queued:'{count, plural, one {# scontrino salvato sul dispositivo. Verrà caricato} other {# scontrini salvati sul dispositivo. Verranno caricati}} quando tornerai online.',
 uploaded:'{count, plural, one {# scontrino caricato. Controllalo} other {# scontrini caricati. Controllali}} tra poco in Spese.',
 failed:'{sent, plural, one {# scontrino caricato} other {# scontrini caricati}}. Impossibile caricare {count, plural, one {# scontrino} other {# scontrini}}. Riprova.',
},'pt-PT':{
 days:'{count, plural, one {# dia} other {# dias}}',
 overdue:'{count, plural, one {# dia de atraso} other {# dias de atraso}} · acertar contas',
 logout:'Vai perder as alterações por sincronizar neste dispositivo ({count}). Quer terminar a sessão na mesma?',
 ready:'{count, plural, one {# recibo pronto} other {# recibos prontos}}',
 queued:'{count, plural, one {# recibo guardado neste dispositivo. Será enviado} other {# recibos guardados neste dispositivo. Serão enviados}} quando voltar a ter ligação.',
 uploaded:'{count, plural, one {# recibo enviado. Confira-o} other {# recibos enviados. Confira-os}} daqui a pouco em Despesas.',
 failed:'{sent, plural, one {# recibo enviado} other {# recibos enviados}}. Não foi possível enviar {count, plural, one {# recibo} other {# recibos}}. Tente novamente.',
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
