import {messages} from './messages.js';

/** Invitations waiting for an answer, and offline access on this device. The texts of access.tsx. */
export const t=messages({
 couldNotLoad:'Could not load invitations. Reconnect and refresh.',
 tryAgain:'Refresh and try again.',
 title:'Trip invitations',
 roles:{organizer:'organizer',member:'member',viewer:'viewer'} as Record<string,string>,
 expires:(date:string)=>`expires ${date}`,
 accept:'Accept invitation',
 decline:'Decline',
 accountChanged:'The active account changed. Reload this page.',
 couldNotUpdate:'Could not update this device.',
 personal:'Personal device: trips you open are saved here, so you can see and change them without a connection.',
 shared:'Shared device: your trips are not saved here, so you need a connection.',
 allowOffline:'Allow offline access on this personal device',
 offlineHint:'Leave off on shared devices. Switching off deletes saved receipt drafts. After a session expires, sign back in and enable this setting again to recover pending work. Saved trips stay accessible offline until you sign out or reconnect after access is removed.',
},{
 couldNotLoad:'Die Einladungen konnten nicht geladen werden. Prüfe deine Verbindung und lade die Seite neu.',
 tryAgain:'Lade die Seite neu und versuch es noch einmal.',
 title:'Einladungen zu Reisen',
 roles:{organizer:'Organisator',member:'Mitglied',viewer:'Betrachter'},
 expires:date=>`gültig bis ${date}`,
 accept:'Einladung annehmen',
 decline:'Ablehnen',
 accountChanged:'Inzwischen ist ein anderes Konto angemeldet. Lade diese Seite neu.',
 couldNotUpdate:'Die Einstellung für dieses Gerät konnte nicht geändert werden.',
 personal:'Persönliches Gerät: Reisen, die du öffnest, werden hier gespeichert. Du kannst sie auch ohne Verbindung ansehen und ändern.',
 shared:'Geteiltes Gerät: Deine Reisen werden hier nicht gespeichert. Du brauchst also eine Verbindung.',
 allowOffline:'Offline-Zugriff auf diesem persönlichen Gerät erlauben',
 offlineHint:'Lass das auf geteilten Geräten aus. Beim Ausschalten werden gespeicherte Beleg-Entwürfe gelöscht. Ist deine Sitzung abgelaufen, melde dich wieder an und schalte das hier erneut ein, um wartende Änderungen zurückzuholen. Gespeicherte Reisen bleiben offline lesbar, bis du dich abmeldest oder dich wieder verbindest, nachdem dir der Zugriff entzogen wurde.',
});
