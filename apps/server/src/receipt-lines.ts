/** Lines the model lists although the prompt says to leave them out. A prompt is a request; these are rules. Each one
 *  needs a label that says so in full, and all but the first also the sums of the receipt. The sums alone prove little:
 *  if only the full total is printed, the items make it up without any credit, and nobody would be asked about one that
 *  was dropped. So one word that is not known keeps a line that looks like a payment, a total or a tax. A voucher for the
 *  next purchase is the other way round: it stays only with a word for redeemed. Amounts are in cents, credits positive. */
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

const NEXT=/\b(?:next (?:purchase|order|visit|shop|time|stay|meal)|nachste[nrs]? (?:kauf|einkauf|besuch|mal|bestellung)|prochaine?s? (?:achats?|visites?|commandes?)|(?:proxim|prossim)[ao] (?:compra|visita|spesa|acquisto)|volgende? (?:aankoop|bezoek|bestelling)|n(?:ae|æ)ste (?:kob|køb|besog|besøg)|neste (?:kjop|kjøp|besok|besøk)|nasta (?:kop|besok))\b/;

/** The names of a tax that shops print although the prices contain it. A plain "Tax" is not one: in the US it is added. */
const TAX=list('vat gst hst mwst ust mehrwertsteuer umsatzsteuer ptu moms mva dph tva iva btw');
const AROUND=list(`included inclusive incl including inkl inklusive enthalten enthaltene inbegriffen davon darin dont compris comprise inclus incluse
 incluido incluida incluidos incluso inclusa inclusief waarvan heraf herav hvorav varav inkluderet inkludert w tym z toho v cene of which in the
 tax taxes total sum summe rate a b c d e eur usd gbp chf cad aud sek nok dkk pln czk kr`);
/** Only a tax: "GST included", "dont TVA 5,5%". Not "Gutschein (0% MwSt)" and not "Café (TVA 10%)". */
const isTax=(label:string)=>{const all=words(label);return all.some(word=>TAX.has(word))&&all.every(word=>TAX.has(word)||AROUND.has(word));};
/** A voucher with "next purchase" in its name that says it was redeemed on this receipt. A word too many only makes the review ask. */
const REDEEMED=/\b(?:redeemed|applied|deducted|redemption|(?<!be )used|eingeloe?st\w*|einlosung|abgezogen\w*|verrechnet\w*|angerechnet\w*|utilisee?s?|appliqu\w*|deduite?s?|canjead\w*|aplicad\w*|descontad\w*|utilizad\w*|usad[oa]s?|riscattat\w*|utilizzat\w*|scontat\w*|usat[oaie]|ingewisseld\w*|gebruikte?|ingeleverd\w*|verzilverde?|indl[oø]st\w*|innl[oø]st\w*|inlost\w*|brugt|brukt|anvand\w*)\b/;

/** `proven`: the credits left out because the receipt adds up without them, not for their label alone. A voucher that
 *  was redeemed, but named like one for the next purchase, is lost here if only the full total is printed. */
export function withoutStrayLines(items:Line[],credits:Line[],total:number){
 let kept=credits.filter(c=>!isPaymentOrTotal(c.label)),proven:Line[]=[];
 // A voucher for the next purchase says so, and included tax is not a credit either. They stay if the receipt does not
 // add up without them, or if they were handed over like money.
 const stray=(c:Line)=>{const label=plain(c.label);return NEXT.test(label)&&!REDEEMED.test(label)||isTax(label);},rest=kept.filter(c=>!stray(c)),adds=(rows:Line[])=>sum(items)-sum(rows)===total;
 if((adds(rest)||adds([]))&&sum(credits)!==total){proven=kept.filter(stray);kept=rest;}
 // Tax that is in the prices already: the receipt does not add up, and without exactly these lines it does.
 const goods=items.filter(i=>!isTax(i.label)),taxes=sum(items)-sum(goods),over=sum(items)-total;
 const included=taxes>0&&!adds(kept)&&(over-sum(kept)===taxes||kept.length>0&&over===taxes);
 return {items:included?goods:items,credits:kept,proven};
}
