import {messages,plural} from './messages.js';

/** Documents of a stay. The texts of stayfiles.tsx. */
export const t=messages({
 kilobytes:(n:number)=>`${n} KB`,
 megabytes:(n:number)=>`${n.toFixed(1)} MB`,
 offline:'Attaching files needs a connection.',
 tooBig:(name:string)=>`${name} is larger than 10 MB.`,
 couldNotAttach:'The file could not be attached.',
 couldNotRemove:'Could not remove it.',
 confirmRemove:(name:string)=>`Remove ${name}?`,
 remove:(name:string)=>`Remove ${name}`,
 legend:'Files',
 details:(size:string,author:string)=>`${size} · added by ${author}`,
 attaching:(n:number)=>`Attaching ${n} ${plural.en(n,'file','files')}…`,
 attach:'Attach files',
 hint:'Booking confirmation, directions, house rules: PDF, images or text, up to 10 MB each.',
},{
 kilobytes:n=>`${n} KB`,
 megabytes:n=>`${n.toFixed(1).replace('.',',')} MB`,
 offline:'Zum Anhängen von Dateien brauchst du eine Verbindung.',
 tooBig:name=>`${name} ist größer als 10 MB.`,
 couldNotAttach:'Die Datei konnte nicht angehängt werden.',
 couldNotRemove:'Entfernen hat nicht geklappt.',
 confirmRemove:name=>`${name} entfernen?`,
 remove:name=>`${name} entfernen`,
 legend:'Dateien',
 details:(size,author)=>`${size} · hinzugefügt von ${author}`,
 attaching:n=>`${n} ${plural.de(n,'Datei wird','Dateien werden')} angehängt…`,
 attach:'Dateien anhängen',
 hint:'Buchungsbestätigung, Anfahrt, Hausordnung: PDF, Bilder oder Text, je bis zu 10 MB.',
});
