import {describe,expect,it} from 'vitest';
import {isPaymentOrTotal,withoutStrayLines} from '../apps/server/src/receipt-lines.js';
import {FIXTURES} from './receipts/fixtures.js';

// Lines the model lists although the prompt says not to. The amounts are cents.
type Lines=[string,number][];
const rows=(lines:Lines)=>lines.map(([label,amount])=>({label,amount}));
const strip=(items:Lines,credits:Lines,total:number)=>{const kept=withoutStrayLines(rows(items),rows(credits),total),names=(list:{label:string}[])=>list.map(row=>row.label);return {items:names(kept.items),credits:names(kept.credits)};};

describe('a way of paying, or a total,',()=>{
 it('is never a credit',()=>{
  for(const label of ['Girocard','EC-Karte','Card','Cash','Bar','VISA ****1234','Visa Debit','MASTERCARD xxxx 0042','Credit Card','American Express','Apple Pay','Kreditkarte kontaktlos','Carte bancaire','Tarjeta de crédito','Espèces','Dankort','Hotově','Gotówka','Rückgeld','TOTAL','SUMME EUR','Amount Due','Total CHF'])expect(isPaymentOrTotal(label),label).toBe(true);
  expect(strip([['Map',2490],['Notebook',1500]],[['Geschenkkarte',2500],['Girocard',1490]],3990).credits).toEqual(['Geschenkkarte']);
  expect(strip([['Cream Tea',2320],['Scones',1300]],[['Cash',2000],['Card',1620]],3620).credits).toEqual([]);
 });
 it('does not take a real credit with it, whatever its name shares with a card or cash',()=>{
  for(const label of ['Gift Card','Giftcard','E-Gift Card Visa','Geschenkkarte','Carte cadeau','Tarjeta regalo','Karta podarunkowa','Dárková karta','Gavekort','Cashback','Cash back','Cash reward','Card reward','Total reward','Credit balance','Kundenkarte','Bargutschein','Store Credit','Credit','Credit applied','Gutschein','Bonus','Voucher 1234','','1234'])expect(isPaymentOrTotal(label),label).toBe(false);
 });
});

describe('a voucher for the next purchase',()=>{
 const goods:Lines=[['Kite',1995],['Chalk',350]];
 it('is left out when the receipt adds up without it',()=>{
  for(const label of ['Gutschein für den nächsten Kauf','Gutschein nächster Einkauf','Voucher for your next purchase','Bon pour votre prochain achat','Vale para su próxima compra','Buono per il prossimo acquisto','Gutschein einlösbar beim nächsten Einkauf','Voucher to be used on your next purchase','Bon à utiliser lors de votre prochain achat'])expect(strip(goods,[[label,500]],2345).credits,label).toEqual([]);
  expect(strip(goods,[['Reward',345],['Voucher next visit',500]],2000).credits).toEqual(['Reward']);
 });
 it('stays when it was redeemed here, or when nobody can tell',()=>{
  const label='Voucher next purchase';
  expect(strip(goods,[[label,500]],1845).credits).toEqual([label]);
  // Only the full total is printed, and together with the card the voucher pays it.
  expect(strip(goods,[[label,500],['Card',1845]],2345).credits).toEqual([label]);
  expect(strip(goods,[[label,500]],2300).credits).toEqual([label]);
  expect(strip(goods,[['NEXT Gift Card',500]],2345).credits).toEqual(['NEXT Gift Card']);
  for(const redeemed of ['Next Purchase Coupon redeemed','Voucher next purchase used','Gutschein nächster Einkauf eingelöst','Eingelöster Gutschein nächster Einkauf','Vale próxima compra aplicado','Bon prochain achat déduit','Waardebon volgende aankoop gebruikt','Buono prossimo acquisto utilizzato','Bon prochain achat appliqué','Next purchase coupon deducted','NEXT PURCHASE VOUCHER REDEMPTION','Gutschein nächster Einkauf abgezogen','Gutschein nächster Einkauf eingeloest','Einlösung Gutschein nächster Einkauf','Vale próxima compra descontado','Buono prossima spesa scontato','Rabat næste køb brugt','Kupong neste kjøp brukt','Rabatt nästa köp använd','Bon volgende aankoop ingeleverd'])expect(strip(goods,[[redeemed,500]],2345).credits,redeemed).toEqual([redeemed]);
 });
 it('does not take a real credit with it when only the full total is printed',()=>{
  for(const label of ['Voucher next visit','Rabat næste køb','Kupong neste kjøp','Rabatt nästa köp'])expect(strip(goods,[['Reward',345],[label,500]],2345).credits,label).toEqual(['Reward']);
 });
});

describe('tax that the prices include',()=>{
 it('is no item when the receipt adds up without exactly that',()=>{
  expect(strip([['Pie',780],['Lamington',450],['GST included',112]],[],1230).items).toEqual(['Pie','Lamington']);
  expect(strip([['Bread',649],['PTU 5%',112],['VAT 8%',20]],[],649).items).toEqual(['Bread']);
  expect(strip([['Boots',6400],['MwSt 19%',1022]],[['Gutschein',400]],6000)).toEqual({items:['Boots'],credits:['Gutschein']});
  expect(strip([['Boots',6400],['MwSt 19%',1022]],[['Gutschein',400]],6400)).toEqual({items:['Boots'],credits:['Gutschein']});
 });
 it('is no credit either, unless the receipt needs it to add up',()=>{
  expect(strip([['Pie',780],['Lamington',450]],[['GST included',112]],1230).credits).toEqual([]);
  expect(strip([['Boots',6400]],[['MwSt geschenkt',1022]],5378).credits).toEqual(['MwSt geschenkt']);
 });
 it('stays when it was added, and when the sums prove nothing',()=>{
  expect(strip([['Coffee',1000],['HST 15%',150]],[],1150).items).toHaveLength(2);
  expect(strip([['Coffee',1000],['GST',50]],[],1040).items).toHaveLength(2);
  expect(strip([['Coffee',1000],['GST',50],['Tax',70]],[],1120).items).toHaveLength(3);
  expect(strip([['Coffee',1000],['VAT 20%',150]],[],1100).items).toHaveLength(2);
  // "Tax" alone is added in the US: a difference of the same size may be a credit, so the review asks.
  expect(strip([['Coffee',1000],['Sales Tax',150]],[],1000).items).toHaveLength(2);
  expect(strip([['Coffee',1000],['Ivar beer',150]],[],1000).items).toHaveLength(2);
 });
 it('does not take a credit or a purchase with it that only mentions a tax',()=>{
  for(const label of ['Gutschein (0% MwSt)','Gutschein inkl. MwSt','Gift Card (VAT exempt)','Buono regalo IVA esclusa','Carte cadeau (hors TVA)'])expect(strip([['Kite',5000]],[[label,500]],5000).credits,label).toEqual([label]);
  // The free coffee was missed. The difference has to stay, so that the review asks.
  expect(strip([['Café (TVA 10%)',300],['Tarte',800]],[],800).items).toHaveLength(2);
  expect(strip([['Shirt incl. VAT',2000]],[],0).items).toHaveLength(1);
 });
 it('stays when the receipt adds up with it',()=>{
  expect(strip([['Kite',5000],['GST 10%',500]],[['Reward',500]],5000)).toEqual({items:['Kite','GST 10%'],credits:['Reward']});
  expect(strip([['Café (TVA 10%)',300],['Tarte',800]],[['Fidélité',300]],800)).toEqual({items:['Café (TVA 10%)','Tarte'],credits:['Fidélité']});
 });
});

it('changes nothing about a right reading of any receipt that is measured',()=>{
 for(const {id,expect:e} of FIXTURES)expect([id,withoutStrayLines(e.items,e.credits??[],e.total)]).toEqual([id,{items:e.items,credits:e.credits??[],proven:[]}]);
});
