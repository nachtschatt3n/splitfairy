import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {describe,expect,it} from 'vitest';
import {apart,isCredit} from '../apps/server/src/receipt-lines.js';
import {claimReceipt,processReceipt,receiptPage} from '../apps/server/src/receipt.js';
import {draftFromReceipt,reviewSummary} from '../apps/web/src/receipt-draft.js';
import {currencyTrip,scanned} from './support/currency-trip.js';
import {FIXTURES} from './receipts/fixtures.js';
import type {Receipt} from '../packages/domain/src/model.js';

describe('a line that is',()=>{
 it('a reward, a gift card, a voucher or store credit is a credit',()=>{
  for(const label of ['Reward redeemed','REWARDS','Card reward','Cashback','Cash back','Gift Card','GIFTCARD 1234','E-Gift Card','Gift voucher','Voucher','Gift Card (VAT exempt)','Store Credit','Loyalty credit applied','Points redeemed','Bonus',
   'Gutschein','Gutschein (0% MwSt)','Eingelöster Gutschein','Einkaufsgutschein','Geschenkkarte','Geschenkgutschein','Gutschrift','Bonusguthaben','Prämie eingelöst','PAYBACK Punkte',
   "Bon d'achat utilisé",'BON D’ACHAT','Carte cadeau','Chèque cadeau','Avoir','Crédit fidélité','Tarjeta regalo','Vale','Buono regalo','Buono sconto','Cadeaukaart','Waardebon','Tegoedbon',
   'Gavekort','Tilgodebevis','Presentkort','Karta podarunkowa','Dárková karta','Poukaz','Lahjakortti','Gift-Card','E-GIFT-CARD','Cash-back','Carte-cadeau','Chèque-cadeau','Tarjeta de regalo','Treuebonus','Treueprämie','Bonus-Scheck','Next Gift Card'])expect(isCredit(label),label).toBe(true);
 });
 it('a coupon, a saving, a deposit, a payment or a voucher for another day is not',()=>{
  for(const label of ['Coupon Crackers','Discount','Rabatt','Member price','Multibuy saving','Remise','Descuento','Sconto','Korting','Sleva','-','Leergut','Pfand','Pfandgutschein','Leergutbon Gutschein','Deposit credit','Statiegeld tegoed','Anzahlung','Advance payment',
   'Credit Card','CREDIT-CARD','BONUS AH KAAS','Bonus Rabatt','Bonuskauf','Carte de crédit','Tarjeta de crédito','Kreditkarte','Girocard','Cash','Rückgeld','Valentine box','Reiseprämienbuch',
   'Gutschein für den nächsten Kauf','Voucher for your next purchase',"Bon d'achat pour votre prochain achat",'Vale para su próxima compra','Buono per il prossimo acquisto','Waardebon volgende aankoop','Gavekort til næste køb'])expect(isCredit(label),label).toBe(false);
 });
});

describe('the lines of a receipt',()=>{
 it('are put apart without losing or changing one',()=>{
  const lines=[{label:'Kite',amount:5000},{label:'Gift Card',amount:2500},{label:'Coupon',amount:-300},{label:'Reward',amount:-1000},{label:'Gift Card',amount:-1500},{label:'Reward',amount:0}];
  // What was bought may be a gift card. Only a minus makes it a credit.
  expect(apart(lines)).toEqual({items:lines.slice(0,3).concat(lines[5]),credits:[{label:'Reward',amount:1000},{label:'Gift Card',amount:1500}]});
 });
 it('stay items when there is nothing else: a refund slip can be confirmed as before',()=>{
  const refund=[{label:'Gutschrift',amount:-2000}],trip=currencyTrip().trip();let n=0;
  expect(apart(refund)).toEqual({items:refund,credits:[]});expect(apart([])).toEqual({items:[],credits:[]});
  const draft=draftFromReceipt(scanned({...apart(refund),credits:undefined,total:-2000}) as Receipt,trip,'',()=>`k${++n}`);
  expect(reviewSummary({...draft,items:draft.items.map(i=>({...i,needsTarget:false}))},trip).problems).not.toContain('Add at least one item.');
 });
 it('give the credits of every receipt that is measured, once the reader lists them with a minus',()=>{
  for(const {id,expect:{items,credits=[]}} of FIXTURES)expect([id,apart([...items,...credits.map(c=>({label:c.label,amount:-c.amount}))])]).toEqual([id,{items,credits}]);
 });
});

describe('reading a receipt',()=>{
 const goods=[{label:'Goods',amount:96.3},{label:'Tax',amount:8.7}],reward={label:'Reward',amount:-20};
 async function read(answers:object[],receipt:object={}){
  const t=currencyTrip();t.settings({rates:{GBP:1.1}});t.put(trip=>{trip.receipts=[scanned({status:'queued',merchant:'',date:'',...receipt})];});
  const dir=await mkdtemp(join(tmpdir(),'splitfairy-lines-')),asked:any[]=[];
  try{
   for(let page=1;page<=(t.trip().receipts[0].pages??1);page++){const file=receiptPage(dir,t.id,'r1',page);await mkdir(dirname(file),{recursive:true});await writeFile(file,Buffer.from([1,2,3]));}
   await processReceipt(t.store,dir,'http://vision.invalid','m',claimReceipt(t.store)!,async(_url,init)=>{asked.push(JSON.parse(String(init?.body)));return Response.json({message:{content:JSON.stringify({merchant:'Marina Market',date:'03.03.2026',currency:'EUR',total:85,...answers[asked.length-1]})}});});
  }finally{await rm(dir,{recursive:true,force:true});}
  return {trip:t.trip(),asked,receipt:t.trip().receipts[0]};
 }
 it('stores a reward beside the items in every currency, with the number of photos',async()=>{
  for(const currency of ['EUR','$','£','kr']){
   const {receipt,asked}=await read([{currency,items:[...goods,reward]}],{pages:2});
   expect(asked).toHaveLength(1);expect(receipt.credits,currency).toEqual({lines:[{label:'Reward',amount:2000}],pages:2});
   expect(receipt.reading??receipt,currency).toMatchObject({total:8500,items:[{label:'Goods',amount:9630},{label:'Tax',amount:870}]});
  }
 });
 it('asks who gets it',async()=>{
  const {trip,receipt}=await read([{items:[...goods,reward]}]);let n=0;
  expect(reviewSummary(draftFromReceipt(receipt,trip,'',()=>`k${++n}`),trip).problems).toContain('Choose who gets the €20.00 off.');
 });
 it('leaves an ordinary discount an item, and stores no credits',async()=>{
  const {receipt}=await read([{items:[...goods,{label:'Coupon',amount:-20}]}]);
  expect(receipt.items).toHaveLength(3);expect(receipt).not.toHaveProperty('credits');
 });
 it('is not told anything new: the model is asked as before, also in the self-check',async()=>{
  // The questions about rewards that were tried made it add included tax to a total.
  const {asked,receipt}=await read([{items:[{label:'Goods',amount:95.3},goods[1],reward]},{items:[...goods,reward]}]);
  expect(asked).toHaveLength(2);expect(receipt.credits?.lines).toHaveLength(1);
  for(const {format,messages} of asked){expect(Object.keys(format.properties)).toEqual(['merchant','date','currency','total','items']);for(const m of messages.filter((m:any)=>m.role==='user'))expect(m.content).not.toMatch(/reward|credit|gift card|gutschein/i);}
  expect(asked[1].messages[2].content).toContain('Your items add up to 84.00 but the total is 85.00');
 });
 it('again forgets the credits of the first time',async()=>{
  const old={credits:{lines:[{label:'Reward',amount:500}],pages:1}};
  expect((await read([{total:105,items:goods}],old)).receipt).not.toHaveProperty('credits');
  expect((await read([{total:'nothing'}],old)).receipt).toMatchObject({status:'failed'});expect((await read([{total:'nothing'}],old)).receipt).not.toHaveProperty('credits');
 });
});
