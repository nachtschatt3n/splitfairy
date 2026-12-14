import {regions} from '../../../packages/domain/src/languages.js';
import type {Language} from './language.js';
import {mailCopy} from './mail-copy.js';

// Email templates: table layout and inline styles so Gmail, GMX, Outlook and Apple Mail render them alike.
// The logo is attached inline (Content-ID) by the transport, so it shows without loading remote images.
export const LOGO_CID='logo@splitfairy';
export type MailMessage={subject:string;text:string;html:string};
const esc=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
const FONT="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

function layout(language:Language,{preheader,title,body}:{preheader:string;title:string;body:string}){
 const copy=mailCopy[language];
 return `<!doctype html><html lang="${language}" dir="ltr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(title)}</title></head>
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
  <tr><td style="padding:18px 28px 26px;font-family:${FONT};font-size:12px;line-height:1.5;color:#56675f;border-top:1px solid #f0eee6;">Splitfairy &middot; ${esc(copy.tagline)}<br>${esc(copy.footer)}</td></tr>
 </table>
</td></tr></table></body></html>`;
}
const h1=(s:string)=>`<h1 style="margin:0 0 12px;font-size:24px;line-height:1.25;font-weight:700;color:#153f40;">${esc(s)}</h1>`;
const p=(s:string)=>`<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#3c4f4a;">${esc(s)}</p>`;


const subjectLine=(value:string)=>value.replace(/[\r\n]+/g,' ');
const button=(url:string,label:string)=>
 `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 22px;"><tr><td style="border-radius:12px;background:#164a44;"><a href="${esc(url)}" style="display:inline-block;padding:14px 26px;font-family:${FONT};font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px;">${esc(label)}</a></td></tr></table>`;

export function signInEmail(code:string,language:Language='en'):MailMessage{
 const copy=mailCopy[language],spaced=`${code.slice(0,3)} ${code.slice(3)}`;
 return {
  subject:copy.signInSubject(code),
  text:[copy.signInTitle,code,copy.signInIntro,copy.signInHint,copy.signInIgnore].join('\n\n'),
  html:layout(language,{preheader:copy.signInIntro,title:copy.signInTitle,body:
   h1(copy.signInTitle)+p(copy.signInIntro)+
   `<div style="margin:6px 0 20px;padding:18px;border-radius:14px;background:#e9f2ed;text-align:center;font-family:'SFMono-Regular',Menlo,Consolas,monospace;font-size:34px;font-weight:700;letter-spacing:6px;color:#153f40;">${esc(spaced)}</div>`+
   p(copy.signInHint)+p(copy.signInIgnore)}),
 };
}

type Invite={inviter:string;tripName:string;url:string;name?:string;language?:Language};
export function inviteEmail({inviter,tripName,url,name,language='en'}:Invite):MailMessage{
 const copy=mailCopy[language],intro=copy.inviteIntro(inviter,tripName);
 const subject=subjectLine(copy.inviteSubject(tripName));
 return {
  subject,
  text:[name&&copy.hello(name),intro,url,copy.inviteInstructions].filter(Boolean).join('\n\n'),
  html:layout(language,{preheader:intro,title:subject,body:
   h1(copy.inviteTitle)+(name?p(copy.hello(name)):'')+p(intro)+button(url,copy.open)+p(copy.inviteInstructions)+
   p(copy.fallback)+`<a href="${esc(url)}" style="color:#1f5f53;">${esc(url)}</a>`}),
 };
}

type Reminder={currency?:'EUR'|'USD';language?:Language;name?:string;tripName:string;family:string;owes:{to:string;amount:number}[];overdueDays:number;url:string};
/** Weekly nudge to a family that still owes money after a trip ended. Amounts in cents. */
export function settleReminderEmail({currency='EUR',language='en',name,tripName,family,owes,overdueDays,url}:Reminder):MailMessage{
 const copy=mailCopy[language];
 // Keep the existing English EUR format for recipients without an explicit locale.
 const format=new Intl.NumberFormat(language==='en'?(currency==='USD'?'en-US':'de-DE'):regions[language],{style:'currency',currency});
 const amount=(c:number)=>format.format(c/100);
 const balance=copy.owes(family,amount(owes.reduce((n,o)=>n+o.amount,0)));
 const lines=owes.map(o=>`- ${copy.transfer(amount(o.amount),o.to)}`).join('\n');
 const subject=subjectLine(copy.reminderSubject(balance,tripName));
 const ended=copy.ended(tripName,overdueDays);
 return {
  subject,
  text:[name&&copy.hello(name),ended,balance,lines,copy.record+' '+url,copy.reminderHint].filter(Boolean).join('\n\n'),
  html:layout(language,{preheader:subject,title:subject,body:
   `<p style="margin:0 0 10px;"><span style="display:inline-block;padding:4px 10px;border-radius:999px;background:#fbe4dc;color:#8f3a1f;font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;">${esc(copy.overdue(overdueDays))}</span></p>`+
   h1(balance)+(name?p(copy.hello(name)):'')+p(ended)+
   `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;border:1px solid #e7e8df;border-radius:12px;">${owes.map((o,i)=>`<tr><td style="padding:12px 14px;font-size:15px;color:#243533;${i?'border-top:1px solid #f0eee6;':''}">${esc(copy.pay(o.to))}</td><td align="right" style="padding:12px 14px;font-size:15px;font-weight:700;color:#153f40;${i?'border-top:1px solid #f0eee6;':''}">${esc(amount(o.amount))}</td></tr>`).join('')}</table>`+
   button(url,copy.record)+p(copy.reminderHint)}),
 };
}
