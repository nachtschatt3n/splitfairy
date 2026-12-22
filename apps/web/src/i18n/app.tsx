import {messages,plural} from './messages.js';

/** The texts of ui.tsx: start-up, navigation, Today, Balances, scanning and the notes at the top. */
export const t=messages({
 gathering:'Gathering your trip…',
 loadingTrip:'Loading the trip…',
 signInAgain:'Sign in again to sync your changes.',
 welcome:(name:string)=>`Welcome, ${name}!`,
 savedName:'Saved your name.',
 signOutUnsynced:(n:number)=>`${n} unsynced ${plural.en(n,'change','changes')} on this device will be lost. Sign out anyway?`,
 signOutOffline:'Reconnect to sign out safely.',
},{
 gathering:'Deine Reise wird geladen…',
 loadingTrip:'Die Reise wird geladen…',
 signInAgain:'Melde dich wieder an, damit deine Änderungen synchronisiert werden.',
 welcome:name=>`Willkommen, ${name}!`,
 savedName:'Dein Name ist gespeichert.',
 signOutUnsynced:n=>`${n} nicht synchronisierte ${plural.de(n,'Änderung','Änderungen')} auf diesem Gerät ${plural.de(n,'geht','gehen')} verloren. Trotzdem abmelden?`,
 signOutOffline:'Zum sicheren Abmelden brauchst du eine Verbindung.',
});
