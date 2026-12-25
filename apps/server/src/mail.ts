import {formatCurrency} from '../../../packages/domain/src/currency.js';
import {plural,type Language,type Translated} from '../../../packages/domain/src/language.js';

// Email templates: table layout and inline styles so Gmail, GMX, Outlook and Apple Mail render them alike.
// The logo is attached inline (Content-ID) by the transport, so it shows without loading remote images.
export const LOGO_CID='logo@splitfairy';
export type MailMessage={subject:string;text:string;html:string};
const esc=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
const FONT="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** Everything an email says. `html` parts get values that are already escaped. "I already have a code" is a button in the app (i18n/welcome.tsx). */
const en={
 footer:'Splitfairy &middot; So we split fairly.<br>You get this email because someone planning a trip added this address.',
 hi:(name:string)=>`Hi ${name},`,
 signIn:{
  subject:(code:string)=>`${code} is your Splitfairy sign-in code`,
  text:(code:string)=>`Your Splitfairy sign-in code:\n\n${code}\n\nIt works for 30 minutes. If you ask for another code, only the newest one works.\n\nOn the sign-in page choose "I already have a code" if you closed it.`,
  preheader:(code:string)=>`Your code: ${code}. It works for 30 minutes.`,
  title:'Your sign-in code',
  enter:'Enter this code on the Splitfairy sign-in page. It works for 30 minutes.',
  newest:'If you asked for more than one code, only the newest one works. Closed the page? Open Splitfairy again and choose <strong>I already have a code</strong>.',
  ignore:'Did not ask for a code? You can ignore this email.',
 },
 invite:{
  subject:(trip:string)=>`Join ${trip} on Splitfairy`,
  text:(inviter:string,trip:string,url:string)=>`${inviter} invited you to "${trip}" on Splitfairy, where the group plans meals and shares costs fairly.\n\nOpen ${url} and sign in with this email address. Use the emailed code, then accept or decline the invitation within seven days.`,
  preheader:(inviter:string,trip:string)=>`${inviter} invited you to ${trip}.`,
  title:(trip:string)=>`Join ${trip}`,
  headingFor:(name:string)=>`Hi ${name}, you're invited`,
  heading:"You're invited",
  lead:(inviter:string,trip:string)=>`<strong>${inviter}</strong> invited you to <strong>${trip}</strong> on Splitfairy, where the group plans meals, keeps a shared shopping and packing list, and splits costs fairly between families.`,
  open:'Open Splitfairy',
  how:'Sign in with this email address. Use the emailed code, then accept or decline the invitation within seven days.',
  broken:(link:string)=>`Button not working? Open ${link}`,
 },
 reminder:{
  days:(n:number)=>`${n} ${plural.en(n,'day','days')}`,
  anotherFamily:'another family',
  owesTo:(amount:string,to:string)=>`${amount} to ${to}`,
  subject:(family:string,amount:string,trip:string)=>`Reminder: ${family} still owes ${amount} for ${trip}`,
  text:({trip,family,days,total,lines,url}:{trip:string;family:string;days:string;total:string;lines:string;url:string})=>`${trip} ended ${days} ago and ${family} still owes ${total}:\n${lines}\n\nOnce you have paid, record the repayment in Splitfairy so everyone is square: ${url}\n\nThis reminder comes once a week until the trip is settled.`,
  preheader:(family:string,amount:string,trip:string)=>`${family} still owes ${amount} for ${trip}.`,
  title:(trip:string)=>`Settle up for ${trip}`,
  overdue:(days:string)=>`Overdue ${days}`,
  heading:(family:string,amount:string)=>`${family} still owes ${amount}`,
  ended:(trip:string,days:string)=>`<strong>${trip}</strong> ended ${days} ago. To settle up:`,
  pay:(to:string)=>`Pay <strong>${to}</strong>`,
  record:'Record the repayment',
  weekly:'This reminder comes once a week until the trip is settled. Organizers can pause it in the trip settings.',
 },
 feedback:{
  footer:'Splitfairy &middot; So we split fairly.<br>You get this email because you run this Splitfairy server.',
  subject:(n:number)=>`${n} new ${plural.en(n,'report','reports')} in Splitfairy`,
  text:(n:number,url:string)=>`${n===1?'Somebody has':'People have'} sent feedback about Splitfairy: ${n} new ${plural.en(n,'report','reports')}.\n\nRead ${plural.en(n,'it','them')} here: ${url}\n\nThis email comes once an hour at most.`,
  lead:(n:number)=>`${n===1?'Somebody has':'People have'} sent feedback about Splitfairy.`,
  open:'Open reports',
  hourly:'This email comes once an hour at most.',
 },
};
const de:Translated<typeof en>['de']={
 footer:'Splitfairy &middot; Damit wir fair teilen.<br>Du bekommst diese E-Mail, weil jemand bei der Reiseplanung diese Adresse eingetragen hat.',
 hi:name=>`Hallo ${name},`,
 signIn:{
  subject:code=>`${code} ist dein Anmeldecode für Splitfairy`,
  text:code=>`Dein Anmeldecode für Splitfairy:\n\n${code}\n\nEr gilt 30 Minuten. Wenn du einen weiteren Code anforderst, gilt nur der neueste.\n\nSeite geschlossen? Öffne Splitfairy wieder und wähle „Ich habe schon einen Code“.`,
  preheader:code=>`Dein Code: ${code}. Er gilt 30 Minuten.`,
  title:'Dein Anmeldecode',
  enter:'Gib diesen Code auf der Anmeldeseite von Splitfairy ein. Er gilt 30 Minuten.',
  newest:'Wenn du mehrere Codes angefordert hast, gilt nur der neueste. Seite geschlossen? Öffne Splitfairy wieder und wähle <strong>Ich habe schon einen Code</strong>.',
  ignore:'Du hast keinen Code angefordert? Dann kannst du diese E-Mail ignorieren.',
 },
 invite:{
  subject:trip=>`Einladung zu „${trip}“ auf Splitfairy`,
  text:(inviter,trip,url)=>`${inviter} hat dich zu „${trip}“ auf Splitfairy eingeladen. Dort plant ihr die Mahlzeiten und teilt die Kosten fair.\n\nÖffne ${url}\n\nMelde dich mit dieser E-Mail-Adresse an. Du bekommst dann einen Code in einer zweiten E-Mail. Nimm danach die Einladung innerhalb von sieben Tagen an oder lehne sie ab.`,
  preheader:(inviter,trip)=>`${inviter} hat dich zu „${trip}“ eingeladen.`,
  title:trip=>`Einladung zu „${trip}“`,
  headingFor:name=>`Hallo ${name}, du bist eingeladen`,
  heading:'Du bist eingeladen',
  lead:(inviter,trip)=>`<strong>${inviter}</strong> hat dich zu <strong>${trip}</strong> auf Splitfairy eingeladen. Dort plant ihr die Mahlzeiten, führt gemeinsame Einkaufs- und Packlisten und teilt die Kosten fair zwischen den Familien.`,
  open:'Splitfairy öffnen',
  how:'Melde dich mit dieser E-Mail-Adresse an. Du bekommst dann einen Code in einer zweiten E-Mail. Nimm danach die Einladung innerhalb von sieben Tagen an oder lehne sie ab.',
  broken:link=>`Der Knopf funktioniert nicht? Öffne ${link}`,
 },
 reminder:{
  days:n=>`${n} ${plural.de(n,'Tag','Tagen')}`,
  anotherFamily:'eine andere Familie',
  owesTo:(amount,to)=>`${amount} an ${to}`,
  subject:(family,amount,trip)=>`Erinnerung: ${family} – noch ${amount} offen für ${trip}`,
  text:({trip,family,days,total,lines,url})=>`„${trip}“ ist seit ${days} vorbei. Von ${family} fehlen noch ${total}:\n${lines}\n\nWenn ihr bezahlt habt, trag die Rückzahlung in Splitfairy ein, dann ist alles ausgeglichen: ${url}\n\nDiese Erinnerung kommt einmal pro Woche, bis die Reise abgerechnet ist.`,
  preheader:(family,amount,trip)=>`Von ${family} fehlen für ${trip} noch ${amount}.`,
  title:trip=>`Abrechnung für ${trip}`,
  overdue:days=>`Seit ${days} überfällig`,
  heading:(family,amount)=>`${family}: noch ${amount} offen`,
  ended:(trip,days)=>`<strong>${trip}</strong> ist seit ${days} vorbei. So rechnet ihr ab:`,
  pay:to=>`An <strong>${to}</strong>`,
  record:'Rückzahlung eintragen',
  weekly:'Diese Erinnerung kommt einmal pro Woche, bis die Reise abgerechnet ist. Organisatoren können sie in den Reiseeinstellungen pausieren.',
 },
 feedback:{
  footer:'Splitfairy &middot; Damit wir fair teilen.<br>Du bekommst diese E-Mail, weil du diesen Splitfairy-Server betreibst.',
  subject:n=>`${n} neue ${plural.de(n,'Meldung','Meldungen')} in Splitfairy`,
  text:(n,url)=>`Es gibt Feedback zu Splitfairy: ${n} neue ${plural.de(n,'Meldung','Meldungen')}.\n\nHier kannst du sie lesen: ${url}\n\nDiese E-Mail kommt höchstens einmal pro Stunde.`,
  lead:()=>'Es gibt Feedback zu Splitfairy.',
  open:'Meldungen öffnen',
  hourly:'Diese E-Mail kommt höchstens einmal pro Stunde.',
 },
};
const TEXT:Record<Language,typeof en>={en,de};

function layout({preheader,title,body,language,footer=TEXT[language].footer}:{preheader:string;title:string;body:string;language:Language;footer?:string}){
 return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f7f5ef;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#f7f5ef;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f5ef;"><tr><td align="center" style="padding:32px 16px;">
 <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fffefa;border-radius:20px;overflow:hidden;border:1px solid #e7e8df;">
  <tr><td style="background:#153f40;padding:24px 28px;">
   <table role="presentation" cellpadding="0" cellspacing="0"><tr>
    <td style="vertical-align:middle;"><img src="cid:${LOGO_CID}" width="44" height="44" alt="" style="display:block;border:0;border-radius:12px;"></td>
    <td style="vertical-align:middle;padding-left:12px;font-family:${FONT};font-size:24px;font-weight:700;letter-spacing:-0.5px;color:#f7f5ef;">split<span style="font-weight:400;">fairy</span></td>
   </tr></table>
  </td></tr>
  <tr><td style="padding:30px 28px 8px;font-family:${FONT};color:#243533;">${body}</td></tr>
  <tr><td style="padding:18px 28px 26px;font-family:${FONT};font-size:12px;line-height:1.5;color:#56675f;border-top:1px solid #f0eee6;">${footer}</td></tr>
 </table>
</td></tr></table></body></html>`;
}
const h1=(s:string)=>`<h1 style="margin:0 0 12px;font-size:24px;line-height:1.25;font-weight:700;color:#153f40;">${s}</h1>`;
const p=(s:string)=>`<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#3c4f4a;">${s}</p>`;
const button=(url:string,label:string,top='0')=>`<table role="presentation" cellpadding="0" cellspacing="0" style="margin:${top} 0 22px;"><tr><td style="border-radius:12px;background:#164a44;"><a href="${esc(url)}" style="display:inline-block;padding:14px 26px;font-family:${FONT};font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px;">${label}</a></td></tr></table>`;

export function signInEmail(code:string,language:Language='en'):MailMessage{
 const t=TEXT[language].signIn,spaced=`${code.slice(0,3)} ${code.slice(3)}`;
 return {
  subject:t.subject(code),
  text:t.text(code),
  html:layout({language,preheader:t.preheader(code),title:t.title,body:
   h1(t.title)+
   p(t.enter)+
   `<div style="margin:6px 0 20px;padding:18px;border-radius:14px;background:#e9f2ed;text-align:center;font-family:'SFMono-Regular',Menlo,Consolas,monospace;font-size:34px;font-weight:700;letter-spacing:6px;color:#153f40;">${spaced}</div>`+
   p(t.newest)+
   p(`<span style="color:#56675f;">${t.ignore}</span>`)}),
 };
}

export function inviteEmail({inviter,tripName,url,name,language='en'}:{inviter:string;tripName:string;url:string;name?:string;language?:Language}):MailMessage{
 const {hi,invite:t}=TEXT[language];
 return {
  subject:t.subject(tripName),
  text:`${name?`${hi(name)}\n\n`:''}${t.text(inviter,tripName,url)}`,
  html:layout({language,preheader:t.preheader(inviter,tripName),title:t.title(tripName),body:
   h1(name?t.headingFor(esc(name)):t.heading)+
   p(t.lead(esc(inviter),esc(tripName)))+
   button(url,t.open,'8px')+
   p(t.how)+
   p(`<span style="color:#56675f;">${t.broken(`<a href="${esc(url)}" style="color:#1f5f53;">${esc(url)}</a>`)}</span>`)}),
 };
}

/** Weekly nudge to a family that still owes money after a trip ended. Amounts in cents; `to` is missing for a removed family. */
export function settleReminderEmail({currency='EUR',name,tripName,family,owes,overdueDays,url,language='en'}:{currency?:'EUR'|'USD';name?:string;tripName:string;family:string;owes:{to?:string;amount:number}[];overdueDays:number;url:string;language?:Language}):MailMessage{
 const {hi,reminder:t}=TEXT[language],amount=(c:number)=>formatCurrency(c,currency,language);
 const total=amount(owes.reduce((n,o)=>n+o.amount,0)),days=t.days(overdueDays),to=(o:{to?:string})=>o.to??t.anotherFamily;
 return {
  subject:t.subject(family,total,tripName),
  text:`${name?`${hi(name)}\n\n`:''}${t.text({trip:tripName,family,days,total,lines:owes.map(o=>`- ${t.owesTo(amount(o.amount),to(o))}`).join('\n'),url})}`,
  html:layout({language,preheader:t.preheader(family,total,tripName),title:t.title(tripName),body:
   `<p style="margin:0 0 10px;"><span style="display:inline-block;padding:4px 10px;border-radius:999px;background:#fbe4dc;color:#8f3a1f;font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;">${t.overdue(esc(days))}</span></p>`+
   h1(t.heading(esc(family),esc(total)))+
   p(`${name?`${hi(esc(name))} `:''}${t.ended(esc(tripName),esc(days))}`)+
   `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;border:1px solid #e7e8df;border-radius:12px;">${owes.map((o,i)=>`<tr><td style="padding:12px 14px;font-size:15px;color:#243533;${i?'border-top:1px solid #f0eee6;':''}">${t.pay(esc(to(o)))}</td><td align="right" style="padding:12px 14px;font-size:15px;font-weight:700;color:#153f40;${i?'border-top:1px solid #f0eee6;':''}">${esc(amount(o.amount))}</td></tr>`).join('')}</table>`+
   button(url,t.record)+
   p(`<span style="color:#56675f;">${t.weekly}</span>`)}),
 };
}

/** Tells the administrator that reports came in. How many and where, and nothing of what is in them. */
export function feedbackEmail({count,url,language='en'}:{count:number;url:string;language?:Language}):MailMessage{
 const t=TEXT[language].feedback,title=t.subject(count);
 return {subject:title,text:t.text(count,url),html:layout({language,footer:t.footer,preheader:t.lead(count),title,body:h1(title)+p(t.lead(count))+button(url,t.open)+p(`<span style="color:#56675f;">${t.hourly}</span>`)})};
}
