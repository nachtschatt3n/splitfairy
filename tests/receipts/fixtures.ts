/**
 * Synthetic receipts with known correct readings, for scoring what the vision model actually does.
 *
 * Every one of these is invented. The repository is public and a real receipt carries a merchant,
 * an address, a card number and a server's name, so none is used here. What IS taken from life is
 * the SHAPE: each fixture reproduces a layout that has misread in production or that the extraction
 * rules make a promise about.
 *
 * The expected reading is what a careful person reading the paper would write down. Scoring against
 * it is the only way to tell whether a change to the prompt helped, rather than assuming it did —
 * v0.17.1 added two rules aimed squarely at `freeLine` and `continuation` below, and neither of
 * them took.
 */
import type {PaidCurrency,Trip} from '../../packages/domain/src/model.js';
export type ExpectedItem={label:string;amount:number};
type Line={text:string;price?:string;gap?:boolean};
export type Fixture={
 id:string;
 /** What the layout is for: the thing this fixture would catch if it broke. */
 about:string;
 /** Printed lines, laid out as `label` and an optional right-aligned `price` exactly as printed. */
 lines:Line[];
 /** What a second photo of the same receipt shows, below the first. */
 second?:Line[];
 header:string[];
 /** Kept back: run only for a finished reader, never to work on the prompt or the rules. */
 holdOut?:true;
 /** Rates of the euro trip it is scanned on: they decide what a bare `$` or `kr` is. */
 rates?:Trip['rates'];
 /** The reading a careful person would produce. No currency: the paper does not say which one. */
 expect:{currency:PaidCurrency|null;date:string;total:number;items:ExpectedItem[];
  /** Rewards, gift cards and the like, in positive cents (D16). Only the fixtures added to measure them say so; those before have none. */
  credits?:ExpectedItem[]};
};

const cents=(value:string)=>Math.round(Number(value.replace(/[^0-9.-]/g,''))*100);

export const FIXTURES:Fixture[]=[
 {
  id:'us-diner-gratuity',
  about:'A US restaurant bill: automatic gratuity and sales tax added AFTER the items, a line printed '+
   'as free, a price-less modifier, and a month-first date. This is the shape that failed in production.',
  header:['Bluebird Diner','118 W Mulberry Ave','Fort Worth, TX 76104'],
  lines:[
   {text:'Server: Virginia H'},{text:'Check #14            Table 54'},
   {text:'Guest Count: 5'},{text:'Ordered:   12/20/26 8:52 AM'},{text:'',gap:true},
   {text:'1 Kids Waffle',price:'$9.95'},
   {text:'  Water'},
   {text:'  Add Fruit Cup On Side',price:'$0.95'},
   {text:'1 Breakfast Stack',price:'$16.95'},
   {text:'1 Extra Plate',price:'$0.00'},
   {text:'1 Oatmeal',price:'$6.95'},
   {text:'  Yogurt'},{text:'  no pepitas'},
   {text:'1 House Benedict',price:'$15.95'},
   {text:'1 Big Breakfast',price:'$17.95'},
   {text:'  Sunny Side up'},{text:'  Bacon'},{text:'  Hash Browns'},
   {text:'3 Reg Coffee',price:'$10.50'},
   {text:'1 Milk',price:'$3.00'},{text:'',gap:true},
   {text:'Subtotal',price:'$82.20'},
   {text:'Large Party (20.00%)',price:'$16.44'},
   {text:'Tax',price:'$6.80'},
   {text:'Total',price:'$105.44'},
  ],
  expect:{currency:'USD',date:'2026-12-20',total:10544,items:[
   {label:'1 Kids Waffle',amount:995},{label:'Add Fruit Cup On Side',amount:95},
   {label:'1 Breakfast Stack',amount:1695},{label:'1 Extra Plate',amount:0},
   {label:'1 Oatmeal',amount:695},{label:'1 House Benedict',amount:1595},
   {label:'1 Big Breakfast',amount:1795},{label:'3 Reg Coffee',amount:1050},
   {label:'1 Milk',amount:300},{label:'Large Party (20.00%)',amount:1644},{label:'Tax',amount:680}]},
 },
 {
  id:'de-market-deposit',
  about:'A German supermarket receipt: a deposit charged as a positive line, an empties return as a '+
   'negative one, a VAT summary that is already inside the prices and must be left out, and a '+
   'day-first date. Proves the single rule set did not break the euro case.',
  header:['Markt am Platz','Hauptstrasse 12','80331 Muenchen'],
  lines:[
   {text:'Datum: 02.10.2026  18:42'},{text:'',gap:true},
   {text:'Broetchen',price:'2,40'},
   {text:'Sardinen',price:'9,90'},
   {text:'Mineralwasser',price:'6,50'},
   {text:'Pfand',price:'0,50'},
   {text:'Leergut',price:'-1,00'},
   {text:'Sonnencreme',price:'4,80'},{text:'',gap:true},
   {text:'SUMME EUR',price:'23,10'},
   {text:'MwSt 19%  enthalten',price:'3,69'},
  ],
  expect:{currency:'EUR',date:'2026-10-02',total:2310,items:[
   {label:'Broetchen',amount:240},{label:'Sardinen',amount:990},{label:'Mineralwasser',amount:650},
   {label:'Pfand',amount:50},{label:'Leergut',amount:-100},{label:'Sonnencreme',amount:480}]},
 },
 {
  id:'us-coupon-discount',
  about:'A US shop receipt with a coupon: one genuinely negative line among positive ones, which is '+
   'what the mixed-sign conversion exists for. Also a tip suggestion table that must NOT be read as a tip.',
  header:['Harbor Supply Co','44 Dock Street'],
  lines:[
   {text:'Date: 12/18/26'},{text:'',gap:true},
   {text:'Rain Jacket',price:'$64.00'},
   {text:'Wool Socks x2',price:'$18.50'},
   {text:'COUPON SAVE10',price:'-$10.00'},
   {text:'Sales Tax',price:'$5.62'},{text:'',gap:true},
   {text:'Total',price:'$78.12'},{text:'',gap:true},
   {text:'Suggested gratuity:'},
   {text:'  15% = $11.72'},
   {text:'  18% = $14.06'},
   {text:'  20% = $15.62'},
  ],
  expect:{currency:'USD',date:'2026-12-18',total:7812,items:[
   {label:'Rain Jacket',amount:6400},{label:'Wool Socks x2',amount:1850},
   {label:'COUPON SAVE10',amount:-1000},{label:'Sales Tax',amount:562}]},
 },
 {
  id:'us-zero-and-modifiers',
  about:'The two failures of v0.17.1 isolated, with nothing else to hide behind: a line printed '+
   '$0.00 that must stay zero, and a price-less modifier that must not take the next line\u2019s price.',
  header:['Corner Counter'],
  lines:[
   {text:'12/19/26'},{text:'',gap:true},
   {text:'1 Soup',price:'$7.00'},
   {text:'  Extra bread'},
   {text:'  Side salad',price:'$2.50'},
   {text:'1 Refill',price:'$0.00'},
   {text:'1 Tea',price:'$2.00'},{text:'',gap:true},
   {text:'Total',price:'$11.50'},
  ],
  expect:{currency:'USD',date:'2026-12-19',total:1150,items:[
   {label:'1 Soup',amount:700},{label:'Side salad',amount:250},
   {label:'1 Refill',amount:0},{label:'1 Tea',amount:200}]},
 },
 // Two for each currency outside the EUR/USD pair. Together: bare signs, codes, letters beside the sign,
 // cash rounding, a VAT summary to leave out, comma decimals, thousands separators and both date orders.
 foreign('gb-pub',{currency:'GBP',date:'2026-04-03',shown:'03/04/26',header:['The Copper Kettle','Bath'],price:c=>`£${dot(c)}`,
  items:[['Fish and Chips',1450],['Mushy Peas',325],['Half Pint Bitter',290]],after:[['VAT 20% included','£3.44']]}),
 foreign('gb-grocer',{currency:'GBP',date:'2026-04-05',shown:'05.04.2026',header:['Foxglove Grocers'],price:dot,total:'TOTAL GBP',
  items:[['Oat Biscuits',185],['Cheddar 400g',420],['Multibuy Saving',-60]]}),
 foreign('ch-rounding',{currency:'CHF',date:'2026-02-14',shown:'14.02.2026',header:['Seehof Laden','8001 Zürich'],price:dot,total:'TOTAL CHF',
  items:[['Bergkäse',2890],['Birnbrot',1848],['Rundung',-3]],after:[['MwSt 2.6% inkl.','1.20']]}),
 foreign('ch-cafe',{currency:'CHF',date:'2026-02-15',shown:'15.02.26',header:['Café Enzian'],price:c=>`Fr. ${dot(c)}`,
  items:[['Kaffee crème',480],['Nussgipfel',390]]}),
 foreign('ca-diner',{currency:'CAD',date:'2026-07-21',shown:'07/21/2026',header:['Maple Fork Diner','Halifax NS'],price:c=>`$${dot(c)}`,rates:{CAD:.62},
  items:[['Pancakes',1395],['Coffee',325],['HST 15%',258]]}),
 foreign('ca-outfitter',{currency:'CAD',date:'2026-07-22',shown:'2026-07-22',header:['Loon Lake Outfitters'],price:c=>`CA$${dot(c)}`,
  items:[['Paddle Rental',4000],['Dry Bag',2450]]}),
 foreign('au-bakery',{currency:'AUD',date:'2026-11-08',shown:'08/11/26',header:['Banksia Bakery','Hobart'],price:c=>`$${dot(c)}`,rates:{AUD:.61},
  items:[['Meat Pie',780],['Lamington',450]],after:[['GST included','$1.12']]}),
 foreign('au-boat',{currency:'AUD',date:'2026-11-09',shown:'09/11/2026',header:['Pelican Boat Hire'],price:c=>`A$${dot(c)}`,
  items:[['Boat Hire 2h',7200],['Fuel',1440]]}),
 foreign('se-rounding',{currency:'SEK',date:'2026-08-12',shown:'2026-08-12',header:['Blåbärs Livs','Uppsala'],price:comma,total:'Totalt SEK',
  items:[['Lax',15950],['Knäckebröd',8975],['Öresavrundning',-25]],after:[['Moms 12%','26,68']]}),
 foreign('se-kiosk',{currency:'SEK',date:'2026-08-13',shown:'2026-08-13',header:['Kiosken Ekan'],price:c=>`${comma(c)} kr`,rates:{SEK:.0873},
  items:[['Korv',4500],['Lingondricka',2500]]}),
 foreign('no-cafe',{currency:'NOK',date:'2026-08-14',shown:'14.08.2026',header:['Fjordkafeen'],price:comma,total:'Sum NOK',
  items:[['Fiskesuppe',24900],['Kaffe',4500]]}),
 foreign('no-ferry',{currency:null,date:'2026-08-15',shown:'15.08.2026',header:['Nordvik Ferge'],price:c=>`kr ${comma(c)}`,
  items:[['Bil og fører',19900],['Passasjer',5400]]}),
 foreign('dk-bakery',{currency:'DKK',date:'2026-08-16',shown:'16.08.2026',header:['Bageriet Havnen'],price:c=>`${comma(c)} kr.`,rates:{DKK:.134},
  items:[['Rugbrød',3800],['Kanelsnegl',2200]]}),
 foreign('dk-hotel',{currency:'DKK',date:'2026-08-17',shown:'17-08-2026',header:['Hotel Strandlyst'],price:c=>grouped(c,'.'),total:'I alt DKK',
  items:[['Værelse',124500],['Morgenmad',18000]]}),
 foreign('pl-restaurant',{currency:'PLN',date:'2026-09-03',shown:'03.09.2026',header:['Pod Lipami','Kraków'],price:c=>`${comma(c)} zł`,
  items:[['Pierogi ruskie',3200],['Żurek',2450],['Kompot',900]]}),
 foreign('pl-shop',{currency:'PLN',date:'2026-09-04',shown:'2026-09-04',header:['Sklep Jagoda'],price:comma,total:'SUMA PLN',
  items:[['Chleb',649],['Ser żółty',1899],['Rabat',-200]],after:[['PTU 5%','1,12']]}),
 foreign('cz-pub',{currency:'CZK',date:'2026-09-05',shown:'05.09.2026',header:['Hospoda U Lípy','Brno'],price:c=>`${comma(c)} Kč`,
  items:[['Svíčková',21900],['Pivo 0,5l',5890],['Zaokrouhlení',10]]}),
 foreign('cz-hotel',{currency:'CZK',date:'2026-09-06',shown:'6.9.2026',header:['Penzion Javor'],price:c=>grouped(c,' '),total:'Celkem CZK',
  items:[['Pokoj 2 noci',380000],['Snídaně',56000]]}),
 // D16. Seven that were partly paid with a credit, and seven that print something like one.
 till('credit-reward-second-total','A reward after the total, then a second total.',
  {currency:'USD',date:'2026-10-14',shown:'10/14/26',header:['Harbor Pantry','12 Quay Street'],price:c=>`$${dot(c)}`,items:[['Olive Oil',1840],['Trail Mix',1260],['Picnic Blanket',3400]],
   below:[['Sales Tax',520],['Total',7020],['Reward redeemed',-2000],['Amount Due',5020]],added:[['Sales Tax',520]],total:5020,credits:[['Reward redeemed',2000]]}),
 till('credit-gift-card-full-total','A gift card and a card payment, only the full total printed.',
  {currency:'EUR',date:'2026-10-15',shown:'15.10.2026',header:['Buchladen Ahorn'],price:comma,items:[['Wanderkarte',2490],['Notizbuch',1500]],
   below:[['SUMME EUR',3990],['Geschenkkarte',2500],['Girocard',1490]],total:3990,credits:[['Geschenkkarte',2500]]}),
 till('credit-before-sum','A Gutschein before SUMME.',
  {currency:'EUR',date:'2026-10-16',shown:'16.10.2026',header:['Drogerie Kiesel'],price:comma,items:[['Shampoo',395],['Zahnpasta',245],['Handtuch',1290]],
   below:[['Gutschein eingelöst',-500],['SUMME EUR',1430],['Bar',1430]],total:1430,credits:[['Gutschein eingelöst',500]]}),
 till('credit-after-sum','A Gutschein after SUMME.',
  {currency:'EUR',date:'2026-10-17',shown:'17.10.26',header:['Hofladen Birke','Am Anger 3'],price:comma,items:[['Käseplatte',2250],['Apfelsaft',840]],
   below:[['SUMME',3090],['Gutschein',-1000],['Zu zahlen EUR',2090]],total:2090,credits:[['Gutschein',1000]]}),
 till('credit-two','A reward and a gift card.',
  {currency:'USD',date:'2026-10-18',shown:'10/18/26',header:['Juniper Outfitters'],price:c=>`$${dot(c)}`,items:[['Rain Hat',2750],['Camp Lantern',4800]],
   below:[['Sales Tax',604],['Total',8154],['Reward',-1000],['Gift Card',-2500],['Balance Due',4654]],added:[['Sales Tax',604]],total:4654,credits:[['Reward',1000],['Gift Card',2500]]}),
 till('credit-store-pounds','Store credit in pounds.',
  {currency:'GBP',date:'2026-10-19',shown:'19/10/2026',header:['Thistle Walking Shop'],price:c=>`£${dot(c)}`,items:[['Walking Boots',6400],['Boot Laces',450]],
   below:[['Total',6850],['Store Credit',-1500],['To Pay',5350]],total:5350,credits:[['Store Credit',1500]]}),
 till('credit-second-photo','Two photos, the credit on the second.',
  {currency:'EUR',date:'2026-10-20',shown:'20.10.2026',header:['Markthalle Süd'],price:comma,items:[['Kaffee',890],['Honig',650],['Reis',320],['Nudeln',180],['Bergkäse',760]],split:3,
   below:[['SUMME EUR',2800],['Prämie eingelöst',-600],['Zu zahlen EUR',2200]],total:2200,credits:[['Prämie eingelöst',600]]}),
 till('no-credit-points','Points earned and a balance.',
  {currency:'USD',date:'2026-10-21',shown:'10/21/26',header:['Sandbar Grocery'],price:c=>`$${dot(c)}`,items:[['Granola',645],['Lemonade',380]],
   below:[['Total',1025],['Visa',1025],['Points earned','10'],['Rewards balance',650]],total:1025}),
 till('no-credit-change','Cash and change.',
  {currency:'EUR',date:'2026-10-22',shown:'22.10.2026',header:['Kiosk am Steg'],price:comma,items:[['Eis',780],['Limonade',560]],
   below:[['SUMME EUR',1340],['Bar',2000],['Rückgeld',-660]],total:1340}),
 till('no-credit-coupon','A product coupon and "you saved".',
  {currency:'USD',date:'2026-10-23',shown:'10/23/26',header:['Sunnyside Market'],price:c=>`$${dot(c)}`,items:[['Peanut Butter',575],['Crackers',425],['Coupon Crackers',-150]],
   below:[['Total',850],['You saved',150]],total:850}),
 till('no-credit-two-payments','Part cash, part card.',
  {currency:'GBP',date:'2026-10-24',shown:'24/10/2026',header:['The Gull Tearoom'],price:c=>`£${dot(c)}`,items:[['Cream Tea',2320],['Scones',1300]],
   below:[['Total',3620],['Cash',2000],['Card',1620]],total:3620}),
 till('no-credit-next-voucher','A new voucher for the next purchase.',
  {currency:'EUR',date:'2026-10-25',shown:'25.10.2026',header:['Spielzeug Wichtel'],price:comma,items:[['Drachen',1995],['Kreide',350]],
   below:[['SUMME EUR',2345],['EC-Karte',2345],['Gutschein für den nächsten Kauf',500]],total:2345}),
 till('no-credit-leergut','A Leergut line after the sum.',
  {currency:'EUR',date:'2026-10-26',shown:'26.10.2026',header:['Getränke Quell'],price:comma,items:[['Apfelschorle',640],['Pfand',340]],
   below:[['SUMME',980],['Leergut',-200],['Zu zahlen EUR',780]],added:[['Leergut',-200]],total:780}),
 till('no-credit-mismatch','Items above the total and no credit: the gap must not be filled with one.',
  {currency:'USD',date:'2026-10-27',shown:'10/27/26',header:['Lakeside Snacks'],price:c=>`$${dot(c)}`,items:[['Club Sandwich',1125],['Iced Tea',450]],
   below:[['Total',1375]],total:1375}),
 // Hold-outs: other languages and wording, written before the reader was changed after its first measurement.
 ...[
  till('hold-credit-french','A voucher in French, then what is left to pay.',
   {currency:'EUR',date:'2026-11-03',shown:'03/11/2026',header:['Librairie du Tilleul','Annecy'],price:c=>`${comma(c)} €`,items:[['Carte des sentiers',1290],['Roman de poche',890],['Marque-page',350]],
    below:[['TOTAL',2530],["Bon d'achat utilisé",-800],['Reste à payer',1730],['Carte bancaire',1730]],total:1730,credits:[["Bon d'achat utilisé",800]]}),
  till('hold-credit-danish','A gift card in Danish, the rest by card.',
   {currency:'DKK',date:'2026-11-04',shown:'04.11.2026',header:['Isenkram Lærken'],price:comma,items:[['Termokande',18950],['Viskestykke',5500]],
    below:[['I alt DKK',24450],['Gavekort',-15000],['At betale DKK',9450],['Dankort',9450]],total:9450,credits:[['Gavekort',15000]]}),
  till('hold-credit-loyalty','A loyalty credit in dollars, before the total.',
   {currency:'USD',date:'2026-11-05',shown:'11/05/26',header:['Pinecone Provisions','9 Alder Road'],price:c=>`$${dot(c)}`,items:[['Trail Bars',1150],['Water Bottle',2200]],
    below:[['Subtotal',3350],['Sales Tax',276],['Loyalty credit applied',-750],['Total',2876],['Amex',2876]],added:[['Sales Tax',276]],total:2876,credits:[['Loyalty credit applied',750]]}),
  till('hold-credit-gift-and-card','A gift card and a card in pounds, only the full total printed.',
   {currency:'GBP',date:'2026-11-06',shown:'06/11/2026',header:['Otter & Reed Books'],price:c=>`£${dot(c)}`,items:[['Bird Atlas',4500],['Field Notes',1700]],
    below:[['Total',6200],['Gift Card',4000],['Mastercard',2200]],total:6200,credits:[['Gift Card',4000]]}),
  till('hold-visa-and-cash','Part Visa, part cash, in Spanish.',
   {currency:'EUR',date:'2026-11-07',shown:'07/11/2026',header:['Taberna El Olivo','Ronda'],price:c=>`${comma(c)} €`,items:[['Tortilla',950],['Croquetas',1180],['Agua',270]],
    below:[['TOTAL',2400],['Visa',1500],['Efectivo',900]],total:2400}),
  till('hold-maestro-and-paypal','Contactless Maestro and PayPal, in Dutch.',
   {currency:'EUR',date:'2026-11-08',shown:'08-11-2026',header:['Fietsenhuis De Linde'],price:comma,items:[['Fietsbel',1295],['Bandenset',2380]],
    below:[['Totaal EUR',3675],['Maestro contactloos',2000],['PayPal',1675]],total:3675}),
  till('hold-next-coupon','A coupon for next time, in English.',
   {currency:'USD',date:'2026-11-09',shown:'11/09/26',header:['Copper Pine Deli'],price:c=>`$${dot(c)}`,items:[['Turkey Wrap',1050],['Ginger Ale',325]],
    below:[['Total',1375],['Contactless',1375],['Coupon for your next visit',400]],total:1375}),
  till('hold-tax-rates','Three rates of tax that the prices already include.',
   {currency:'EUR',date:'2026-11-10',shown:'10/11/2026',header:['Épicerie des Halles'],price:comma,items:[['Fromage',1055],['Savon',600],['Vin rouge',1200]],
    below:[['TOTAL EUR',2855],['dont TVA 5,5%',55],['dont TVA 20%',300],['Total TVA',355]],total:2855}),
 ].map(fixture=>({...fixture,holdOut:true as const})),
];
/** `items` and `below` are printed one after the other, and `added` are the lines of `below` that belong to the items.
 *  `split`: how many items are on the first of two photos. */
function till(id:string,about:string,{currency,date,shown,header,price,items,below,added=[],total,credits=[],split}:{currency:PaidCurrency;date:string;shown:string;header:string[];price:(cents:number)=>string;
 items:[string,number][];below:[string,number|string][];added?:[string,number][];total:number;credits?:[string,number][];split?:number}):Fixture{
 const signed=(cents:number)=>cents<0?`-${price(-cents)}`:price(cents),row=([text,value]:[string,number|string]):Line=>({text,price:typeof value==='number'?signed(value):value});
 const listed=(rows:[string,number][])=>rows.map(([label,amount])=>({label,amount})),end=[{text:'',gap:true},...below.map(row)];
 return {id,about,header,lines:[{text:shown},{text:'',gap:true},...items.slice(0,split).map(row),...(split?[]:end)],...(split?{second:[...items.slice(split).map(row),...end]}:{}),
  expect:{currency,date,total,items:listed([...items,...added]),credits:listed(credits)}};
}
function dot(cents:number){return (cents/100).toFixed(2);}
function comma(cents:number){return dot(cents).replace('.',',');}
function grouped(cents:number,separator:string){return comma(cents).replace(/(\d)(\d{3},)/,`$1${separator}$2`);}
function foreign(id:string,{currency,date,shown,header,price,items,total='TOTAL',after=[],rates}:{currency:PaidCurrency|null;date:string;shown:string;header:string[];price:(cents:number)=>string;
 items:[string,number][];total?:string;after?:[string,string][];rates?:Trip['rates']}):Fixture{
 const sum=items.reduce((n,[,amount])=>n+amount,0);
 return {id,about:`A receipt in ${currency??'a currency it does not name'}.`,header,rates,
  lines:[{text:shown},{text:'',gap:true},...items.map(([text,amount])=>({text,price:price(amount)})),{text:'',gap:true},{text:total,price:price(sum)},...after.map(([text,value])=>({text,price:value}))],
  expect:{currency,date,total:sum,items:items.map(([label,amount])=>({label,amount}))}};
}

/** Renders one photo of a fixture as a receipt image. Monospace on white, the way a thermal printer prints. */
export function receiptSvg(fixture:Fixture,photo:1|2=1):string{
 const width=560,pad=36,lineHeight=26;
 const rows=[...(photo===1?fixture.header:[]).map(text=>({text,price:undefined,centre:true,gap:false})),
  {text:'',price:undefined,centre:false,gap:true},
  ...(photo===1?fixture.lines:fixture.second??[]).map(l=>({...l,centre:false,gap:!!l.gap}))];
 const height=pad*2+rows.length*lineHeight;
 const escape=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
 const body=rows.map((row,index)=>{
  const y=pad+(index+1)*lineHeight;
  if(row.gap&&!row.text)return '';
  if((row as any).centre)return `<text x="${width/2}" y="${y}" text-anchor="middle" font-family="monospace" font-size="19">${escape(row.text)}</text>`;
  // xml:space preserved: a modifier line is indented on the paper, and that indentation is the
  // very cue that tells a reader it belongs to the item above. Collapsing it would make the
  // fixture easier than the real thing and the score meaningless.
  const label=`<text x="${pad}" y="${y}" xml:space="preserve" font-family="monospace" font-size="19">${escape(row.text)}</text>`;
  const price=row.price?`<text x="${width-pad}" y="${y}" text-anchor="end" font-family="monospace" font-size="19">${escape(row.price)}</text>`:'';
  return label+price;
 }).join('');
 return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#fff"/>${body}</svg>`;
}

export {cents};
