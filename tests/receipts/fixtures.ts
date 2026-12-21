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
export type ExpectedItem={label:string;amount:number};
export type Fixture={
 id:string;
 /** What the layout is for: the thing this fixture would catch if it broke. */
 about:string;
 /** Printed lines, laid out as `label` and an optional right-aligned `price` exactly as printed. */
 lines:{text:string;price?:string;gap?:boolean}[];
 header:string[];
 /** The reading a careful person would produce. */
 expect:{currency:'EUR'|'USD';date:string;total:number;items:ExpectedItem[]};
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
];

/** Renders a fixture as a receipt image. Monospace on white, the way a thermal printer prints. */
export function receiptSvg(fixture:Fixture):string{
 const width=560,pad=36,lineHeight=26;
 const rows=[...fixture.header.map(text=>({text,price:undefined,centre:true,gap:false})),
  {text:'',price:undefined,centre:false,gap:true},
  ...fixture.lines.map(l=>({...l,centre:false,gap:!!l.gap}))];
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
