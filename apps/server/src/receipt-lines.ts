/** Lines the model lists although the prompt says to leave them out. A prompt is a request; these are rules. Each one
 *  needs a label that says so in full, or the sums of the receipt as proof. A dropped line that was a credit after all
 *  leaves a difference, and the review asks about that. Amounts are in cents, credits positive. */
type Line={label:string;amount:number};
const plain=(label:string)=>label.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase();
const words=(label:string)=>plain(label).match(/\p{L}+/gu)??[];
const list=(text:string)=>new Set(text.trim().split(/\s+/));
const sum=(rows:Line[])=>rows.reduce((n,row)=>n+row.amount,0);

/** Two words that mean a payment only together: "credit" alone is a credit. */
const PAIRS=/\b(?:credit cards?|debit cards?|american express|(?:apple|google|samsung) pay|carte (?:bancaire|bleue|de credit)|tarjeta de (?:credito|debito)|carta di (?:credito|debito)|sans contact)\b/g;
const PAYMENT=list(`visa mastercard maestro amex girocard paypal klarna twint vpay eftpos bancontact ideal dankort vipps swish mobilepay blik
 card cards karte ec kreditkarte debitkarte bankkarte kartenzahlung kort bankkort carte cb tarjeta carta bancomat karta kartou pinpas pin
 cash bar barzahlung bargeld especes efectivo contanti contant kontant kontanter gotowka hotovost hotove change ruckgeld wechselgeld
 debit contactless kontaktlos contactloos payment paid zahlung bezahlt betaald betaling by mit with x xx xxx xxxx
 total subtotal totale totaal totalt sum summe suma gesamt gesamtbetrag endbetrag zwischensumme celkem amount due balance
 eur usd gbp chf cad aud sek nok dkk pln czk`);
/** Only a way of paying or a total: "Girocard", "Visa Debit ****1234", "SUMME EUR". One other word, as in "Gift Card" or "Cash reward", is enough to keep it. */
export const isPaymentOrTotal=(label:string)=>{const all=words(plain(label).replace(PAIRS,'card'));return all.length>0&&all.every(word=>PAYMENT.has(word));};

const NEXT=/\b(?:next (?:purchase|order|visit|shop|time|stay|meal)|nachste[nrs]? (?:kauf|einkauf|besuch|mal|bestellung)|prochaine?s? (?:achats?|visites?|commandes?)|proxim[ao] (?:compra|visita|spesa|acquisto)|volgende? (?:aankoop|bezoek|bestelling)|n(?:ae|æ)ste (?:kob|køb|besog|besøg)|neste (?:kjop|kjøp|besok|besøk)|nasta (?:kop|besok))\b/;

/** The names of a tax that shops print although the prices contain it. A plain "Tax" is not one: in the US it is added. */
const TAX=list('vat gst hst mwst ust mehrwertsteuer umsatzsteuer ptu moms mva dph tva iva btw');
const isTax=(label:string)=>words(label).some(word=>TAX.has(word));

/** `proven`: the credits left out because the receipt adds up without them, not for their label alone. */
export function withoutStrayLines(items:Line[],credits:Line[],total:number){
 let kept=credits.filter(c=>!isPaymentOrTotal(c.label)),proven:string[]=[];
 // A voucher for the next purchase says so, and included tax is not a credit either. They stay if the receipt does not
 // add up without them, or if they were handed over like money.
 const stray=(c:Line)=>NEXT.test(plain(c.label))||isTax(c.label),rest=kept.filter(c=>!stray(c)),adds=(rows:Line[])=>sum(items)-sum(rows)===total;
 if((adds(rest)||adds([]))&&sum(credits)!==total){proven=kept.filter(stray).map(c=>c.label);kept=rest;}
 // Tax that is in the prices already: without exactly these lines, the receipt adds up.
 const goods=items.filter(i=>!isTax(i.label)),taxes=sum(items)-sum(goods),over=sum(items)-total;
 const included=taxes>0&&(over-sum(kept)===taxes||kept.length>0&&over===taxes);
 return {items:included?goods:items,credits:kept,proven};
}
