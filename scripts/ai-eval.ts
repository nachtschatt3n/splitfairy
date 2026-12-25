// Receipt-reading quality check against the private Ollama endpoint, with realistic synthetic receipts. Not part of CI.
// Run with --fixtures-only to render/check the reference set without a model.
// For measured results set OLLAMA_URL and OLLAMA_MODEL explicitly.
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {Store} from '../apps/server/src/store.js';
import {receiptCredits,type Currency,type Receipt} from '../packages/domain/src/model.js';
import {draftFromReceipt,reviewSummary} from '../apps/web/src/receipt-draft.js';
import {claimReceipt,processReceipt,receiptPage} from '../apps/server/src/receipt.js';

const fixturesOnly=process.argv.includes('--fixtures-only');
const url=process.env.OLLAMA_URL,model=process.env.OLLAMA_MODEL;
if(!fixturesOnly&&(!url||!model))throw new Error('Set OLLAMA_URL and OLLAMA_MODEL or pass --fixtures-only.');
const dataset='synthetic-receipts-v1';
const out=process.env.EVAL_DIR??await mkdtemp(join(tmpdir(),'splitfairy-eval-'));
type Case={name:string;merchant:string;date:string;lines:string[];items:number[];total:number;currency?:Currency;photo?:boolean;tilt?:number;pages?:string[][];unreadable?:boolean;printedTotal?:number};
const esc=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;');
/** A thermal-paper receipt: monospace text lines, 40 characters wide. */
function receiptSvg(lines:string[]){
 const h=80+lines.length*30;
 return `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="${h}"><rect width="100%" height="100%" fill="#fbfaf3"/><g font-family="Courier New, monospace" font-size="21" fill="#262626">${lines.map((l,i)=>`<text x="24" y="${50+i*30}" xml:space="preserve">${esc(l)}</text>`).join('')}</g></svg>`;
}
const row=(label:string,amount:string,width=40)=>`${label}${' '.repeat(Math.max(1,width-label.length-amount.length))}${amount}`;

const cases:Case[]=[
 {name:'Pingo Doce (PT supermarket, quantities, discount, IVA)',merchant:'Pingo Doce',date:'2026-10-02',
  lines:['          PINGO DOCE','   Dist. Alimentar S.A.  NIF 500829993','     Loja Lisboa - Rua Augusta','',
   row('PAO CARCACA','1,20'),row('2 X 1,29  AGUA LUSO 1.5L','2,58'),row('SARDINHA FRESCA KG','9,90'),row('LIMAO KG','1,35'),
   row('VINHO VERDE GAZELA','4,49'),row('AZEITE GALLO 750ML','7,99'),row('QUEIJO FRESCO','1,79'),row('TOMATE CHUCHA KG','2,14'),
   row('BATATA DOCE KG','1,87'),row('PROT SOLAR SPF50','12,99'),row('  DESCONTO CARTAO','-1,30'),row('CAFE DELTA 250G','3,49'),
   row('GELADO OLA','4,99'),'',row('TOTAL','53,48'),row('MULTIBANCO','53,48'),'',
   'IVA  6%  base 34,17  iva 2,05','IVA 23%  base 14,03  iva 3,23','','02-10-2026 18:42   OP 014  TR 3381'],
  items:[120,258,990,135,449,799,179,214,187,1299,-130,349,499],total:5348},
 {name:'REWE (DE supermarket, Pfand, MwSt, SUMME)',merchant:'REWE',date:'2026-10-03',
  lines:['            R E W E','      Markt GmbH  Leopoldstr. 44','          80802 München','',
   row('Brezel 4 St.','1,96 B'),row('Weissbier 0,5l','1,29 A'),row('Pfand','0,08 A'),row('Leberkäse 200g','2,79 B'),
   row('Obatzda','2,49 B'),row('Radieschen','0,99 B'),row('Sonnenmilch LSF30','5,95 A'),'----------------------------------------',
   row('SUMME EUR','15,55'),row('Geg. EC-Karte EUR','15,55'),'','Steuer %   Netto   Steuer  Brutto','A= 19,0%   6,20    1,18    7,32','B=  7,0%   7,69    0,54    8,23','',
   '03.10.26  12:07  Bon-Nr.:4411  Markt:0421'],
  items:[196,129,8,279,249,99,595],total:1555},
 {name:'Tasca do Chico (restaurant bill, cover, multiples)',merchant:'Tasca do Chico',date:'2026-10-02',
  lines:['        TASCA DO CHICO','  Rua do Diario de Noticias 39','        1200-141 Lisboa','','Mesa 7     Pessoas 8',
   row('8 COUVERT','12,00'),row('3 PATANISCAS','20,70'),row('2 POLVO A LAGAREIRO','43,00'),row('4 BACALHAU A BRAS','52,00'),
   row('1 SALADA MISTA','5,50'),row('2 JARRO VINHO CASA','24,00'),row('6 AGUA 0.5L','9,00'),row('5 CAFE','5,00'),'',
   row('Total a pagar','171,20'),'','IVA incluido a taxa em vigor','Data: 2026/10/02  22:51'],
  items:[1200,2070,4300,5200,550,2400,900,500],total:17120},
];
cases.push({...cases[0],name:'Pingo Doce as a phone photo (1.5° tilt, on a table, blurred, JPEG 60)',photo:true,tilt:-1.5});
cases.push({...cases[0],name:'Pingo Doce as a phone photo (3.5° tilt, on a table, blurred, JPEG 60)',photo:true,tilt:-3.5});

function formatAmount(amount:number,currency:Currency){
 const value=(amount/100).toFixed(2);
 return currency==='USD'?`$${value}`:value.replace('.',',');
}
function synthetic(name:string,currency:Currency,entries:[string,number][],options:{date?:string;shownDate?:string;overlap?:boolean;repeatPage?:boolean;unreadable?:boolean;printedTotal?:number;photo?:boolean}={}):Case{
 const date=options.date??'2026-10-04';
 const shownDate=options.shownDate??(currency==='USD'?'10/04/26':'04.10.26');
 const total=entries.reduce((sum,[,amount])=>sum+amount,0);
 const items=entries.map(([label,amount])=>row(label,formatAmount(amount,currency)));
 const top=[name,`DATE ${shownDate}`,'----------------------------------------'];
 const bottom=['----------------------------------------',row(`TOTAL ${currency}`,formatAmount(options.printedTotal??total,currency))];
 const mid=Math.ceil(items.length/2);
 const lines=[...top,...items,...bottom];
 const pages=options.repeatPage?[lines,lines]:options.overlap?[[...top,...items.slice(0,mid)],[...items.slice(mid-1),...bottom]]:undefined;
 return {name,merchant:name,currency,date,lines,items:entries.map(([,amount])=>amount),total,...options,pages};
}
cases.push(
 synthetic('Harbor Cafe','USD',[['Breakfast',2395],['Sales tax',204],['Tip',520]]),
 synthetic('Broadway Diner','USD',[['Two lunches',3550],['Sales tax',311],['Gratuity',710]]),
 synthetic('Juniper Pizza','USD',[['Pizza',1850],['Coupon',-300],['Sales tax',137],['Tip',280]]),
 synthetic('Union Coffee','USD',[['Coffee',450],['Coffee',450],['Sales tax',78]]),
 synthetic('Lake Market','USD',[['Sparkling water',1199],['Bottle deposit',60],['Sales tax',104]]),
 synthetic('Cedar Grocer','USD',[['Groceries',2600],['Deposit return',-50],['Sales tax',53]]),
 synthetic('Hilltop Fuel','USD',[['Fuel',5085],['Loyalty discount',-500]]),
 synthetic('Juniper Shuttle','USD',[['Fare',2800],['Airport fee',555],['Tip',600]]),
 synthetic('Maple Rental','USD',[['Rental',20999],['Sales tax',1837],['Airport surcharge',900]],{date:'2026-03-08',shownDate:'03/08/26'}),
 synthetic('Harbor Stay','USD',[['Room',115000],['Occupancy tax',13800],['Deposit credit',-20000]],{date:'2026-12-01',shownDate:'12/01/2026'}),
 synthetic('River Deli','USD',[['Soup',799],['Salad',975],['Tea',325],['Sales tax',184],['Tip',420]],{overlap:true}),
 synthetic('Elm Souvenirs','USD',[['Magnet',450],['Postcard',185],['Sales tax',52]],{printedTotal:647}),
 synthetic('Foothill Cafe','USD',[['Sandwich',1095],['Tip',220]],{unreadable:true}),
 synthetic('Markt Mitte','EUR',[['Apfel',195],['Brot',250],['Pfand',25]]),
 synthetic('Bistro Linden','EUR',[['Menu',3400],['Gutschein',-500],['Wasser',450]]),
 synthetic('Mercado Sul','EUR',[['Pao',125],['Agua',85],['Agua',85],['Desconto',-20]]),
 synthetic('Boulangerie Etoile','EUR',[['Croissant x3',390],['Pain',299],['Sac',15]]),
 synthetic('Mercato Luna','EUR',[['Pasta',235],['Passata',155],['Olive',375]],{date:'2026-11-03',shownDate:'03/11/26'}),
 synthetic('Kiosk Nord','EUR',[['Saft',320],['Pfand',25],['Leergut',-50]],{date:'2026-08-03',shownDate:'03.08.2026'}),
 synthetic('Estacao Azul','EUR',[['Ticket',3240],['Reservation',350],['Discount',-200]]),
 synthetic('Cafe Miramar','EUR',[['Cafe',195],['Tarta',420],['Zumo',350],['Agua',210]],{repeatPage:true}),
 synthetic('Auberge Rive','EUR',[['Chambre',11900],['Taxe sejour',575],['Acompte',-3000]],{photo:true}),
 synthetic('Parcheggio Sole','EUR',[['Parking',750],['Daily surcharge',150]],{printedTotal:930}),
 synthetic('Alpen Laden','EUR',[['Brot',350],['Butter',495],['Milch',249]],{unreadable:true}),
 synthetic('Bahnhof Spat','EUR',[['Wasser',229],['Pfand',25],['Brezel',180]],{photo:true,date:'2026-12-31',shownDate:'31-12-2026'}),
);

async function image(c:Case,lines:string[]){
 if(c.unreadable)return sharp({create:{width:560,height:380,channels:3,background:'#eee9d9'}}).jpeg().toBuffer();
 const png=await sharp(Buffer.from(receiptSvg(lines))).png().toBuffer();
 if(!c.photo)return sharp(png).jpeg({quality:85}).toBuffer();
 // Like a phone photo: slightly rotated on a wooden table, soft focus, strong JPEG compression.
 const rotated=await sharp(png).rotate(c.tilt??-3.5,{background:{r:120,g:84,b:52,alpha:1}}).toBuffer();
 const meta=await sharp(rotated).metadata();
 return sharp({create:{width:meta.width!+160,height:meta.height!+200,channels:3,background:{r:120,g:84,b:52}}})
  .composite([{input:rotated,left:80,top:100}]).modulate({brightness:.92}).blur(.9).resize({width:900}).jpeg({quality:60}).toBuffer();
}

function matchedAmounts(expected:number[],observed:number[]){
 const counts=new Map<number,number>();
 for(const cents of observed)counts.set(cents,(counts.get(cents)??0)+1);
 let result=0;
 for(const cents of expected){const count=counts.get(cents)??0;if(count){counts.set(cents,count-1);result++;}}
 return result;
}
const results=[];
if(cases.length!==30)throw new Error('Expected exactly 30 reference cases.');
for(const [index,c] of cases.entries()){
 const db=new DatabaseSync(':memory:');
 try{
  const store=new Store(db),user={id:'u',email:'eval@example.invalid',name:'Eval',admin:true};store.addUser(user);
  const trip=store.createTrip(user,'Eval','2026-01-01','2026-12-31','classic',false,c.currency??'EUR');
  trip.families.push({id:'f',name:'Example family',version:1});
  trip.people.push({id:'p',familyId:'f',name:'Example traveler',weight:1,version:1});
  const reference:Receipt={id:'r',status:'review',items:c.items.map((amount,index)=>({label:`Line ${index+1}`,amount})),total:c.total,merchant:c.merchant,date:c.date,error:null,version:1,authorId:'u'};
  const summary=(r:Receipt)=>reviewSummary(draftFromReceipt(r,trip,c.date,()=>crypto.randomUUID()),trip);
  if(!summary(reference).ready)throw new Error(`Reference receipt cannot be reconciled: ${c.name}`);
  if(c.printedTotal!==undefined&&summary({...reference,total:c.printedTotal}).ready)throw new Error(`Unreconciled reference was allowed: ${c.name}`);
  const frames=c.pages??[c.lines];
  trip.receipts.push({id:'r',status:'queued',items:[],total:null,merchant:'',date:'',error:null,version:1,authorId:'u',pages:frames.length});
  db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),trip.id);
  const folder=join(out,String(index+1).padStart(2,'0'));
  await mkdir(join(folder,'receipts',trip.id),{recursive:true});
  for(const [page,lines] of frames.entries())await writeFile(receiptPage(folder,trip.id,'r',page+1),await image(c,lines));
  if(fixturesOnly)continue;
  const started=Date.now();
  await processReceipt(store,folder,url!,model!,claimReceipt(store)!);
  const updated=store.getTrip(user,trip.id),r=updated.receipts[0],seconds=(Date.now()-started)/1000;
  // A Gutschein is a line of its own on the reference, wherever the reader puts it.
  const got=[...r.items.map(i=>i.amount),...receiptCredits(r).map(c=>-c.amount)],matched=matchedAmounts(c.items,got),review=summary(r);
  results.push({case:c.name,currency:c.currency??'EUR',seconds,status:r.status,readable:!c.unreadable,totalCorrect:r.total===(c.printedTotal??c.total),
   merchantCorrect:r.merchant.toLowerCase().includes(c.merchant.toLowerCase().split(' ')[0]),dateCorrect:r.date===c.date,
   matched,expectedItems:c.items.length,actualItems:got.length,unreconciled:review.difference!==0,
   mismatchBlocked:review.difference===0||!review.ready,unconfirmedPosted:updated.expenses.length!==0||r.status==='posted'});
 }finally{db.close();}
}
const readable=results.filter(result=>result.readable);
const expected=readable.reduce((total,row)=>total+row.expectedItems,0);
const observed=readable.reduce((total,row)=>total+row.actualItems,0);
const matched=readable.reduce((total,row)=>total+row.matched,0);
const totals=readable.filter(row=>row.totalCorrect).length;
const metrics=fixturesOnly?null:{readableTotalsCorrect:totals/readable.length,lineAmountRecall:matched/expected,
 lineAmountPrecision:observed?matched/observed:0,unreconciledDetected:results.every(row=>row.mismatchBlocked),
 unconfirmedPosting:results.some(row=>row.unconfirmedPosted),unreadableSentForReview:results.filter(row=>!row.readable&&row.status==='review').length};
console.log(JSON.stringify({dataset,cases:cases.length,fixtureValidation:'passed',model:fixturesOnly?null:model,images:out,metrics,results},null,2));
if(metrics&&(metrics.readableTotalsCorrect<.95||metrics.lineAmountRecall<.90||metrics.lineAmountPrecision<.90||!metrics.unreconciledDetected||metrics.unconfirmedPosting))process.exitCode=1;
