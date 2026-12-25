/** Which minus lines of a receipt are a reward, a gift card, a voucher or store credit, and not a discount or a deposit
 *  that was returned. The model is not asked: every wording of that question made it misread a total somewhere. It lists
 *  them as items with a minus, as it always did, and this only moves them beside the items, so the review asks who gets
 *  them. No line is dropped or changed. A word too many costs one question, a word too few leaves an ordinary line. */
type Line={label:string;amount:number};
/** Lower case, without accents, and with a space for a hyphen. The Nordic letters that have no accent to remove are spelled out. */
const plain=(label:string)=>label.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replaceAll('æ','ae').replaceAll('ø','o').replaceAll('ł','l').replace(/[-‐‑–]/g,' ');
const CREDIT=new RegExp([
 String.raw`rewards?\b`,String.raw`cash ?back\b`,String.raw`\bgift ?(?:card|voucher|certificate)`,String.raw`\bvouchers?\b`,String.raw`(?<!\bde )\bcredits?\b(?! card)`,String.raw`\bpoints\b`,String.raw`^\W*bonus\W*$`,String.raw`\bbonus ?s?check`,'treuebonus',
 'gutschein','gutschrift','geschenkkarte','guthaben',String.raw`pramien?\b`,String.raw`punkte\b`,
 String.raw`\bbons? d.?achat`,String.raw`\b(?:carte|cheque|bon)s? cadeaux?\b`,String.raw`\bavoir\b`,
 String.raw`\b(?:tarjeta|cheque|vale|carta|buono) (?:de )?regalo\b`,String.raw`\bvales?\b`,String.raw`\bbuon[oi]\b`,
 'cadeaukaart','cadeaubon','waardebon','tegoed','gavekort','tilgodebevis','tilgodelapp','presentkort','tillgodo','podarunkow','lahjakort',String.raw`\bdarkov`,'poukaz',
].join('|'));
/** A deposit that came back is nobody's reward, whatever the slip is called: "Pfandgutschein". */
const DEPOSIT=/pfand|leergut|deposit|statiegeld|emballage|consigne|\bpant\b|kaucj|zaloh/;
/** A voucher for another day. If the reader lists it, the receipt does not add up, and that is what the review shows. */
const NEXT=/\b(?:next(?! gift)|nachste[nrsm]?|prochaine?s?|proxim[ao]s?|prossim[aoie]|volgende?|naeste|neste|nasta|nastepn\w*|pristi)\b/;
export const isCredit=(label:string)=>{const text=plain(label);return CREDIT.test(text)&&!DEPOSIT.test(text)&&!NEXT.test(text);};

/** Items and credits apart. Credits are positive, as the review shows them. With nothing else on the receipt such a line
 *  is money back ("Gutschrift" is also the word for a refund), and it stays the item it was read as. */
export function apart(lines:Line[]){
 const credit=(line:Line)=>line.amount<0&&isCredit(line.label);
 if(lines.every(credit))return {items:lines,credits:[]};
 return {items:lines.filter(line=>!credit(line)),credits:lines.filter(credit).map(line=>({label:line.label,amount:-line.amount}))};
}
