import {messages} from './messages.js';

/** Financial reports and the printed family statement. The texts of statements.tsx. */
export const t=messages({
 title:(family:string)=>`${family} · Family statement`,
 isOwed:(amount:string)=>`Is owed ${amount}`,
 owes:(amount:string)=>`Owes ${amount}`,
 settled:(amount:string)=>`Settled ${amount}`,
 columns:{entry:'Entry',paid:'Paid',share:'Share',repaid:'Repaid',received:'Received',net:'Net'},
 repaymentTo:(family:string)=>`Repayment to ${family}`,
 repaymentFrom:(family:string)=>`Repayment from ${family}`,
 none:'No expenses or repayments for this family.',
 unavailable:'Statements are unavailable until the ledger can be reconciled.',
 reports:'Financial reports',
 download:'Download trip ledger CSV',
 family:'Family statement',
 print:'Print family statement',
},{
 title:family=>`${family} · Familienabrechnung`,
 isOwed:amount=>`Bekommt ${amount}`,
 owes:amount=>`Schuldet ${amount}`,
 settled:amount=>`Ausgeglichen: ${amount}`,
 columns:{entry:'Eintrag',paid:'Bezahlt',share:'Anteil',repaid:'Zurückgezahlt',received:'Erhalten',net:'Saldo'},
 repaymentTo:family=>`Rückzahlung an ${family}`,
 repaymentFrom:family=>`Rückzahlung von ${family}`,
 none:'Für diese Familie gibt es keine Ausgaben oder Rückzahlungen.',
 unavailable:'Die Abrechnungen sind erst wieder da, wenn die Salden aufgehen.',
 reports:'Abrechnungen',
 download:'Alle Ausgaben und Rückzahlungen als CSV',
 family:'Familienabrechnung',
 print:'Familienabrechnung drucken',
});
