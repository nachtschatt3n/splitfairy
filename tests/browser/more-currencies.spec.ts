import type {Page} from '@playwright/test';
import {expect} from '@playwright/test';
import type {PaidCurrency} from '../../packages/domain/src/model.js';
import {entryOf} from '../../packages/domain/src/model.js';
import {expense,scanned,sent} from '../support/currency-trip.js';
import {fits,plain,test,type World} from '../support/currency-world.js';

// The browser part of docs/testing/currency-cases.md. Expected cents are written out there, not computed here.
const EN={
 add:'Add expense',amount:(c:string)=>`Amount in ${c}`,paidIn:'Paid in',one:(c:string,own:string)=>`One ${c} is worth, in ${own}`,what:'What was it?',payer:'Paid by',save:'Save expense',open:(x:string)=>`Open ${x}`,edit:'Edit',saveChanges:'Save changes',
 several:'Several payers or a refund',multi:'More than one family paid',refund:'This is a refund received by the payer',familyPaid:(f:string,c:string)=>`${f} paid in ${c}`,invalid:'Enter a valid amount and who paid.',close:'Close',
 editTrip:'Edit trip',saveRate:'Save rate',turnOff:'Turn off',another:'Add another currency',which:'Which currency?',round:(one:string,worth:string)=>`Enter as 1 ${one} = … ${worth}`,paying:(c:string)=>`Paying in ${c}`,payingOthers:'Paying in other currencies',badRate:'Enter how many EUR one CZK is worth, for example 0.04.',
 closed:(c:string)=>`This trip is not taking ${c} amounts`,noRate:'This trip has no exchange rate for GBP',history:'View history',version:'Version 1 · posted · €119.93 · paid in GBP',
 stay:'Add stay',stayPayer:'Paid by (optional)',stayName:'Name',cost:(c:string)=>`Booking cost (optional) · ${c}`,recorded:'Booking cost: €50.78 (paid in CHF: CHF 47.35)',
 review:'Review',question:(sign:string)=>`The receipt shows “${sign}”. Which currency is this?`,typedBefore:'These amounts were typed in an older version. Which currency are they in?',noSign:'The receipt does not show a currency. Which one is it?',other:'Another currency',unclear:'currency unclear',readAs:'The scan read GBP (British Pound).',chose:(c:string)=>`You chose ${c}.`,chooseIt:'Choose the currency of the receipt.',
 total:(c:string)=>`Receipt total (${c})`,printed:'Printed in',rate:(c:string)=>`Paid in ${c}, at a rate of`,all:'Apply to all',confirm:'Confirm expense',match:'Totals match',date:'Date',
 name:'What was it?',clash:'Your expense change clashed with a newer edit',compare:'Compare and resubmit expense',submit:'Submit reviewed expense',refused:'Your expense change was not accepted',retry:'Retry unchanged',compareServer:'Compare with the server',saveMine:'Save my version',settingsClash:'Your trip change clashed with a newer edit',
 paidUnknown:'your change does not say how much',changed:['Changed amount paid','Changed exchange rate'],
};
const DE:typeof EN={
 add:'Ausgabe hinzufügen',amount:c=>`Betrag in ${c}`,paidIn:'Bezahlt in',one:(c,own)=>`Ein ${c} ist so viele ${own} wert`,what:'Wofür war das?',payer:'Bezahlt von',save:'Ausgabe speichern',open:x=>`${x} öffnen`,edit:'Bearbeiten',saveChanges:'Änderungen speichern',
 several:'Mehrere Zahler oder eine Erstattung',multi:'Mehrere Familien haben bezahlt',refund:'Das ist eine Erstattung, die der Zahler bekommen hat',familyPaid:(f,c)=>`Von ${f} bezahlt, in ${c}`,invalid:'Gib einen gültigen Betrag ein und wer bezahlt hat.',close:'Schließen',
 editTrip:'Reise bearbeiten',saveRate:'Kurs speichern',turnOff:'Ausschalten',another:'Weitere Währung hinzufügen',which:'Welche Währung?',round:(one,worth)=>`Als 1 ${one} = … ${worth} eingeben`,paying:c=>`In ${c} bezahlen`,payingOthers:'In anderen Währungen bezahlen',badRate:'Gib ein, wie viele EUR ein CZK wert ist, zum Beispiel 0,04.',
 closed:c=>`Diese Reise nimmt keine Beträge in ${c} an`,noRate:'Für GBP ist auf dieser Reise kein Wechselkurs hinterlegt',history:'Verlauf anzeigen',version:'Version 1 · eingetragen · 119,93 € · bezahlt in GBP',
 stay:'Unterkunft hinzufügen',stayPayer:'Bezahlt von (optional)',stayName:'Name',cost:c=>`Buchungskosten (optional) · ${c}`,recorded:'Buchungskosten: 50,78 € (bezahlt in CHF: 47,35 CHF)',
 review:'Prüfen',question:sign=>`Auf dem Beleg steht „${sign}“. Welche Währung ist das?`,typedBefore:'Diese Beträge wurden in einer älteren Version eingegeben. In welcher Währung sind sie?',noSign:'Auf dem Beleg steht keine Währung. Welche ist es?',other:'Andere Währung',unclear:'Währung unklar',readAs:'Gelesen als GBP (Britisches Pfund).',chose:c=>`Du hast ${c} gewählt.`,chooseIt:'Wähle die Währung des Belegs.',
 total:c=>`Summe des Belegs (${c})`,printed:'Währung auf dem Beleg',rate:c=>`Bezahlt in ${c}, zum Kurs`,all:'Für alle übernehmen',confirm:'Ausgabe bestätigen',match:'Die Summen stimmen',date:'Datum',
 name:'Wofür war das?',clash:'Ausgabe: Jemand anderes hat inzwischen auch etwas geändert',compare:'Ausgabe vergleichen und neu senden',submit:'Geprüfte Ausgabe senden',refused:'Ausgabe: Deine Änderung wurde nicht angenommen',retry:'Unverändert noch einmal senden',compareServer:'Mit dem Server vergleichen',saveMine:'Meine Version speichern',settingsClash:'Reiseeinstellungen: Jemand anderes hat inzwischen auch etwas geändert',
 paidUnknown:'deine Änderung sagt nicht, wie viel',changed:['Bezahlter Betrag geändert','Wechselkurs geändert'],
};
/** [currency, typed, rate, ledger currency, ledger cents, paid cents] */
const AMOUNTS:[PaidCurrency,string,string,number,number][]=[
 ['GBP','102.50','1.17',11993,10250],['CHF','47.35','1.0725',5078,4735],['CAD','105.44','0.62',6537,10544],['AUD','86.40','0.61',5270,8640],['SEK','249.00','0.0873',2174,24900],
 ['NOK','399.00','0.0851',3395,39900],['DKK','746.00','0.134',9996,74600],['PLN','189.99','0.2347',4459,18999],['CZK','1000.00','0.0404',4040,100000],['CZK','10000.00','0.040404',40404,1000000],['CZK','1000000.00','0.0404',4040000,100000000]];
const RATES={GBP:1.17,CHF:1.0725,CAD:.62,AUD:.61,SEK:.0873,NOK:.0851,DKK:.134,PLN:.2347,CZK:.0404};
const SCREENS={phone:{width:375,height:812},desktop:{width:1280,height:900}};
const accept=(page:Page)=>page.once('dialog',d=>void d.accept());

for(const [language,locale,w] of [['English','en-GB',EN],['German','de-DE',DE]] as const)for(const [screen,viewport] of Object.entries(SCREENS))test.describe(`${language}, ${screen}`,()=>{
 test.use({locale,viewport,timezoneId:'Europe/Berlin'});
 test.setTimeout(90_000);
 const german=language==='German',local=(text:string)=>german?text.replace('.',','):text;
 /** €1,234.50 or 1.234,50 € */
 const euro=(cents:number)=>german?`${(cents/100).toLocaleString('de-DE',{minimumFractionDigits:2})} €`:`€${(cents/100).toLocaleString('en-GB',{minimumFractionDigits:2})}`;
 const form=(world:World)=>({
  start:async(page:Page)=>{await page.getByRole('button',{name:w.add}).first().click();await expect(world.dialog.getByLabel(w.what)).toBeVisible();},
  fill:async(currency:PaidCurrency,amount:string,title:string,payer='elm')=>{
   await world.dialog.getByRole('combobox',{name:w.paidIn,exact:true}).selectOption(currency);
   await world.dialog.getByLabel(w.amount(currency)).fill(local(amount));await world.dialog.getByLabel(w.what).fill(title);await world.dialog.getByRole('combobox',{name:w.payer,exact:true}).selectOption(payer);
  },
  save:async()=>{await world.dialog.getByRole('button',{name:w.save}).click();await expect(world.dialog).toHaveCount(0);},
 });

 test('every worked amount is shown converted before it is saved, and stored to the cent',async({page,world})=>{
  world.settings({rates:RATES});await world.open('spend');
  const f=form(world);
  for(const [i,[currency,amount,rate,total,paid]] of AMOUNTS.entries()){
   await f.start(page);await f.fill(currency,amount,`Case ${i}`);
   const field=world.dialog.getByLabel(w.one(currency,'EUR'));
   // The trip's rate for exactly this currency.
   await expect(field).toHaveValue(local(String(RATES[currency as keyof typeof RATES])));
   await field.fill(local(rate));
   expect(plain(await world.dialog.locator('form strong').first().innerText())).toBe(euro(total));
   if(i===0)await fits(page,'expense form');
   await f.save();
   await expect.poll(()=>world.trip().expenses.length).toBe(i+1);
   expect(world.trip().expenses[i]).toMatchObject({total,paid:{currency,total:paid,rate:Number(rate)}});
  }
  // Too small to count, or over the limit: nothing is stored.
  await f.start(page);
  for(const amount of ['0.12','1000000.01']){await f.fill('CZK',amount,'Nothing');await world.dialog.getByRole('button',{name:w.save}).click();await expect(world.dialog.getByRole('alert')).toContainText(w.invalid);}
  expect(world.trip().expenses).toHaveLength(AMOUNTS.length);
  await world.dialog.getByRole('button',{name:w.close}).click();
  expect(plain(await page.getByRole('button',{name:w.open('Case 0')}).innerText())).toContain(german?'102,50 £ bezahlt':'£102.50 paid');
  await fits(page,'spend list');
 });

 test('a rate is set, turned round, changed and removed in the trip settings',async({page,world})=>{
  await world.open('people');await page.getByRole('button',{name:w.editTrip}).click();
  const {dialog}=world,rate=(c:string)=>dialog.getByRole('form',{name:c,exact:true}),stored=()=>world.trip().rates;
  // A trip that uses one currency sees one field and no list.
  await expect(dialog.getByRole('form')).toHaveCount(1);await expect(dialog.getByRole('heading',{name:w.paying('USD')})).toBeVisible();await expect(dialog.getByLabel(w.which)).toHaveCount(0);
  const add=async(c:string)=>{await dialog.getByRole('button',{name:w.another}).click();await dialog.getByLabel(w.which).selectOption(c);};
  // One other currency takes the place of the dollar.
  await add('CZK');await expect(dialog.getByRole('form')).toHaveCount(1);await expect(dialog.getByRole('heading',{name:w.paying('CZK')})).toBeVisible();
  const field=rate('CZK').getByRole('textbox'),example=rate('CZK').getByRole('status');
  await field.fill('0');await rate('CZK').getByRole('button',{name:w.saveRate}).click();await expect(rate('CZK').getByRole('alert')).toHaveText(w.badRate);
  // Typed the wrong way round: the example shows it, and turning it round keeps the number.
  await field.fill(local('24.75'));expect(plain(await example.innerText())).toBe(`100 CZK = ${euro(247500)}`);
  await rate('CZK').getByRole('button',{name:w.round('EUR','CZK')}).click();await expect(rate('CZK').getByRole('alert')).toHaveCount(0);
  await expect(rate('CZK').getByLabel(w.one('EUR','CZK'))).toHaveValue(local('24.75'));expect(plain(await example.innerText())).toBe(`100 CZK = ${euro(404)}`);
  await fits(page,'one rate');
  await rate('CZK').getByRole('button',{name:w.saveRate}).click();await expect.poll(stored).toEqual({CZK:.040404});
  await expect(field).toHaveValue(local('24.75'));
  await rate('CZK').getByRole('button',{name:w.round('CZK','EUR')}).click();await expect(field).toHaveValue(local('0.040404'));

  await add('GBP');await expect(dialog.getByRole('heading',{name:w.payingOthers})).toBeVisible();
  await rate('GBP').getByRole('textbox').fill(local('1.17'));await rate('GBP').getByRole('textbox').press('Enter');await expect.poll(stored).toEqual({CZK:.040404,GBP:1.17});
  await fits(page,'two rates');
  await rate('GBP').getByRole('textbox').fill(local('1.2'));await rate('GBP').getByRole('button',{name:w.saveRate}).click();await expect.poll(stored).toEqual({CZK:.040404,GBP:1.2});
  await rate('CZK').getByRole('button',{name:w.turnOff}).click();await expect.poll(stored).toEqual({GBP:1.2});await expect(rate('CZK')).toHaveCount(0);
  await rate('GBP').getByRole('textbox').fill('');await rate('GBP').getByRole('button',{name:w.turnOff}).click();await expect.poll(stored).toBeUndefined();
  await expect(rate('USD')).toBeVisible();
  expect(world.state.sent.map(c=>c.value)).toEqual([{rates:{CZK:.040404}},{rates:{GBP:1.17}},{rates:{GBP:1.2}},{rates:{CZK:null}},{rates:{GBP:null}}]);
 });

 test('one ledger through a trip: two payers, a receipt, changed rates, edits and a refund',async({page,world})=>{
  world.settings({rates:{GBP:1.17,SEK:.0873}});
  world.put(trip=>{trip.receipts.push(scanned({merchant:'Fjordmarkt',reading:{printed:'SEK',currency:'SEK',total:24900,items:[{label:'Fisk',amount:15950},{label:'Bröd',amount:8975},{label:'Öresavrundning',amount:-25}],pages:1}}));});
  await world.open('spend');const {dialog,balance}=world,f=form(world);
  await f.start(page);await f.fill('GBP','102.50','Dinner','cedar');
  await dialog.getByText(w.several).click();await dialog.getByLabel(w.multi).check();
  await dialog.getByLabel(w.familyPaid('cedar','GBP')).fill('60');await dialog.getByLabel(w.familyPaid('elm','GBP')).fill(local('42.50'));await fits(page,'two payers');
  await f.save();await expect.poll(()=>world.trip().expenses[0]?.payers).toEqual([{familyId:'cedar',amount:7020},{familyId:'elm',amount:4973}]);expect(balance()).toBe(1023);

  await expect(page.locator('.receipt-row')).toContainText(german?/249,00\sSEK/:/SEK\s249\.00/);
  await page.getByRole('button',{name:w.review,exact:true}).click();
  await expect(dialog.getByLabel(w.total('SEK'))).toHaveValue(local('249.00'));await dialog.getByRole('combobox',{name:w.payer,exact:true}).selectOption('elm');await dialog.getByRole('button',{name:w.all}).click();
  await expect(dialog.getByText(w.match)).toBeVisible();await expect(dialog.getByText(german?/^Das sind 21,74\s€ zum Kurs 0,0873\.$/:'That is €21.74 at 0.0873.')).toBeVisible();await fits(page,'receipt');
  await dialog.getByRole('button',{name:w.confirm}).click();await expect(dialog).toHaveCount(0);
  await expect.poll(()=>world.trip().expenses[1]?.lines.map(l=>l.amount)).toEqual([1392,784,-2]);expect(world.trip().expenses[1]).toMatchObject({total:2174,paid:{currency:'SEK',total:24900,rate:.0873}});expect(balance()).toBe(-64);

  world.settings({rates:{GBP:1.2,SEK:null}});await world.online();expect(balance()).toBe(-64);
  for(const [title,next] of [['Dinner','Supper'],['Fjordmarkt','Fish market']]){
   await page.getByRole('button',{name:w.open(title)}).click();await dialog.getByRole('button',{name:w.edit,exact:true}).click();await dialog.getByLabel(w.name).fill(next);
   await fits(page,`editing ${title}`);await dialog.getByRole('button',{name:w.saveChanges}).click();await expect(dialog).toHaveCount(0);
   await expect(page.getByRole('button',{name:w.open(next)})).toBeVisible();
  }
  await expect.poll(()=>world.trip().expenses.map(e=>[e.title,entryOf(e)])).toEqual([['Supper',{currency:'GBP',total:10250,rate:1.17}],['Fish market',{currency:'SEK',total:24900,rate:.0873}]]);expect(balance()).toBe(-64);

  await f.start(page);await f.fill('GBP','10','Refund','cedar');await dialog.getByLabel(w.one('GBP','EUR')).fill(local('1.17'));
  await dialog.getByText(w.several).click();await dialog.getByLabel(w.refund).check();await f.save();
  await expect.poll(()=>world.trip().expenses[2]?.paid).toEqual({currency:'GBP',total:-1000,rate:1.17});expect(balance()).toBe(-649);
 });

 test('what was paid is on the expense and in its history, and can be restated or cleared',async({page,world})=>{
  world.settings({foreignRate:.92,rates:{GBP:1.17,CHF:1.0725}});world.save('expense',expense(11993,{paid:{currency:'GBP',total:10250,rate:1.17}}));
  await world.open('spend');const {dialog}=world,open=async()=>{await page.getByRole('button',{name:w.open('Dinner')}).click();},edit=async()=>{await open();await dialog.getByRole('button',{name:w.edit,exact:true}).click();};
  await open();await expect(dialog.locator('.facts')).toContainText(german?/Bezahlt in GBP\s*102,50\s£ zum Kurs 1,17/:/Paid in GBP\s*£102\.50 at 1\.17/);await fits(page,'expense');
  await dialog.getByRole('button',{name:w.edit,exact:true}).click();
  await expect(dialog.getByLabel(w.amount('GBP'))).toHaveValue(local('102.50'));
  // Each currency brings its own rate, never the one before it.
  for(const [c,rate] of [['CHF','1.0725'],['USD','0.92'],['GBP','1.17']]){await dialog.getByRole('combobox',{name:w.paidIn,exact:true}).selectOption(c);await expect(dialog.getByLabel(w.one(c,'EUR'))).toHaveValue(local(rate));}
  await dialog.getByRole('combobox',{name:w.paidIn,exact:true}).selectOption('CHF');await dialog.getByLabel(w.amount('CHF')).fill(local('47.35'));await fits(page,'restating');
  await dialog.getByRole('button',{name:w.saveChanges}).click();await expect(dialog).toHaveCount(0);await expect.poll(()=>world.find()).toMatchObject({total:5078,version:2,paid:{currency:'CHF',total:4735,rate:1.0725}});
  await edit();await dialog.getByRole('combobox',{name:w.paidIn,exact:true}).selectOption('USD');await dialog.getByLabel(w.amount('USD')).fill(local('79.50'));
  await dialog.getByRole('button',{name:w.saveChanges}).click();await expect(dialog).toHaveCount(0);await expect.poll(()=>world.find()).toMatchObject({total:7314,version:3,entryCurrency:'USD',entryTotal:7950});expect(world.find()).not.toHaveProperty('paid');
  world.save('expense',{...sent(world.find()),...expense(11993,{paid:{currency:'GBP',total:10250,rate:1.17},version:3}),entryCurrency:undefined,entryTotal:undefined,entryRate:undefined},3);await world.online();
  await edit();await dialog.getByRole('combobox',{name:w.paidIn,exact:true}).selectOption('EUR');await dialog.getByLabel(w.amount('EUR')).fill('50');
  await dialog.getByRole('button',{name:w.saveChanges}).click();await expect(dialog).toHaveCount(0);await expect.poll(()=>world.find()).toMatchObject({total:5000,version:5});expect(entryOf(world.find())).toBeUndefined();
  await open();await dialog.getByRole('button',{name:w.history}).click();const first=dialog.locator('details').last();await expect(first.locator('summary')).toHaveText(new RegExp(`^${w.version.replaceAll(' ','\\s')}$`));
  await first.locator('summary').click();await expect(first).toContainText(german?/102,50\s£ zum Kurs 1,17/:'£102.50 at 1.17');await fits(page,'history');
 });

 test('without its rate a paid amount stays, and only that amount',async({page,world})=>{
  world.settings({rates:{GBP:1.17,CHF:1.0725}});world.save('expense',expense(11993,{paid:{currency:'GBP',total:10250,rate:1.17}}));world.settings({rates:{GBP:null}});
  await world.open('spend');const {dialog}=world;
  await page.getByRole('button',{name:w.open('Dinner')}).click();await dialog.getByRole('button',{name:w.edit,exact:true}).click();
  const amount=dialog.getByLabel(w.amount('GBP'));
  await expect(amount).not.toBeEditable();await expect(dialog.getByText(w.noRate)).toBeVisible();await fits(page,'closed currency');
  // Through another currency and back, it is the recorded amount again, not what was typed meanwhile.
  await dialog.getByRole('combobox',{name:w.paidIn,exact:true}).selectOption('CHF');await dialog.getByLabel(w.amount('CHF')).fill('12');await dialog.getByRole('combobox',{name:w.paidIn,exact:true}).selectOption('GBP');
  await expect(amount).toHaveValue(local('102.50'));await expect(dialog.getByLabel(w.one('GBP','EUR'))).toHaveValue(local('1.17'));
  await dialog.getByLabel(w.name).fill('Supper');await dialog.getByRole('button',{name:w.saveChanges}).click();
  await expect.poll(()=>world.find()).toMatchObject({title:'Supper',total:11993,paid:{currency:'GBP',total:10250,rate:1.17}});
  // It is offered on no new expense.
  await page.getByRole('button',{name:w.add}).first().click();await expect(dialog.getByRole('combobox',{name:w.paidIn,exact:true}).locator('option')).toHaveCount(2);
 });

 test('a stay cost is entered in francs, and later points to Spend',async({page,world})=>{
  world.settings({rates:{CHF:1.0725}});await world.open('plan');const {dialog}=world;
  await page.getByRole('button',{name:w.stay}).first().click();
  await dialog.getByLabel(w.stayName,{exact:true}).fill('Chalet');await dialog.getByLabel(w.cost('EUR')).fill(local('47.35'));await dialog.getByRole('combobox',{name:w.stayPayer,exact:true}).selectOption('cedar');
  await dialog.getByRole('combobox',{name:w.paidIn,exact:true}).selectOption('CHF');await expect(dialog.getByLabel(w.cost('CHF'))).toHaveValue(local('47.35'));
  await expect(dialog.locator('.helper strong').filter({hasText:german?/^50,78\s€$/:'€50.78'})).toBeVisible();await fits(page,'stay');
  await dialog.locator('button[type=submit]').click();await expect(dialog).toHaveCount(0);
  await expect.poll(()=>world.trip().expenses[0]).toMatchObject({total:5078,category:'stay',paid:{currency:'CHF',total:4735,rate:1.0725}});
  await page.getByRole('button',{name:/Chalet/}).first().click();await expect(dialog.getByText(new RegExp(w.recorded.replace(/[()]/g,'\\$&').replaceAll(' ','\\s')))).toBeVisible();await fits(page,'recorded cost');
  await dialog.getByLabel(w.stayName,{exact:true}).fill('Cabin');await dialog.locator('button[type=submit]').click();await expect(dialog).toHaveCount(0);
  await expect.poll(()=>world.trip().stays![0].name).toBe('Cabin');expect(world.trip().expenses[0]).toMatchObject({version:1,paid:{total:4735}});
 });

 test('a receipt with an unclear sign asks first, and nothing is chosen for you',async({page,world})=>{
  world.settings({foreignRate:.92,rates:{CAD:.62}});
  world.put(trip=>{trip.receipts.push(scanned({merchant:'Lakeside',reading:{printed:'$',total:10544,items:[{label:'Pancakes',amount:10544}],pages:1}}));});
  await world.open('spend');const {dialog}=world,confirm=dialog.getByRole('button',{name:w.confirm}),row=page.locator('.receipt-row');
  await expect(row).toContainText(local('105.44'));await expect(row).toContainText(w.unclear);await expect(row).not.toContainText(/[€$]/);await fits(page,'inbox');
  await page.getByRole('button',{name:w.review,exact:true}).click();
  const question=dialog.getByRole('group',{name:w.question('$')});
  await expect(question.getByRole('button')).toHaveText([/^USD/,/^CAD/,/^AUD/]);await expect(question.getByLabel(w.other)).toHaveValue('');
  await expect(dialog.getByLabel(w.printed)).toHaveCount(0);await expect(dialog.getByText(w.chooseIt)).toBeVisible();await dialog.getByRole('button',{name:w.all}).click();await expect(confirm).toBeDisabled();
  expect(await dialog.innerText()).not.toMatch(/€\d|\d\s€|\(\)/);await fits(page,'question');
  await question.getByRole('button',{name:/^CAD/}).press('Enter');await expect(question).toHaveCount(0);
  await expect(dialog.getByLabel(w.printed)).toHaveValue('CAD');await expect(dialog.getByLabel(w.printed)).toBeFocused();
  await expect(dialog.getByText(w.chose('CAD'))).toBeVisible();await expect(dialog.getByLabel(w.rate('CAD'))).toHaveValue(local('0.62'));
  // The answer can still be changed, and brings the other rate with it.
  await dialog.getByLabel(w.printed).selectOption('USD');await expect(dialog.getByLabel(w.rate('USD'))).toHaveValue(local('0.92'));await dialog.getByLabel(w.printed).selectOption('CAD');await fits(page,'answered');
  await confirm.click();await expect(dialog).toHaveCount(0);await expect.poll(()=>world.trip().expenses[0]).toMatchObject({total:6537,paid:{currency:'CAD',total:10544,rate:.62}});
 });

 test('a receipt without a sign can be answered with the trip currency, on purpose',async({page,world})=>{
  world.settings({rates:{SEK:.0873}});world.put(trip=>{trip.receipts.push(scanned({date:'',reading:{printed:'none',total:2000,items:[{label:'Bread',amount:2000}],pages:1}}));});
  await world.open('spend');const {dialog}=world;await page.getByRole('button',{name:w.review,exact:true}).click();
  const question=dialog.getByRole('group',{name:w.noSign});await expect(question.getByRole('button')).toHaveText([/^EUR/,/^SEK/]);
  await question.getByRole('button',{name:/^EUR/}).click();await dialog.getByLabel(w.date,{exact:true}).fill('2026-03-04');await dialog.getByRole('button',{name:w.all}).click();
  await dialog.getByRole('button',{name:w.confirm}).click();await expect(dialog).toHaveCount(0);
  await expect.poll(()=>world.trip().expenses[0]?.total).toBe(2000);expect(entryOf(world.trip().expenses[0])).toBeUndefined();expect(world.state.sent.at(-1)!.value).toMatchObject({paid:null});
 });

 test('pounds without a rate are shown in pounds and wait; the draft on the device survives an update',async({page,world})=>{
  const reading={printed:'£',currency:'GBP',total:8765,items:[{label:'Pie',amount:8765}],pages:1};
  world.put(trip=>{trip.receipts.push(scanned({merchant:'Harbour Inn',reading}));});
  await world.open('spend');const {dialog,id}=world,confirm=dialog.getByRole('button',{name:w.confirm});
  const review=async()=>{await page.getByRole('button',{name:w.review,exact:true}).click();await expect(dialog.getByText(w.match)).toBeVisible();};
  const stored=()=>page.evaluate(async id=>{const path='/apps/web/src/offline.ts';return (await import(path)).receiptDraftStorage(id,'r1',1).load();},id) as Promise<any>;
  await review();await expect(dialog.getByLabel(w.total('GBP'))).toHaveValue(local('87.65'));await expect(dialog.getByText(w.readAs)).toBeVisible();
  await expect(dialog.locator('.review-problems')).toContainText(w.closed('GBP'));await dialog.getByRole('button',{name:w.all}).click();await expect(confirm).toBeDisabled();
  await dialog.getByLabel('Name',{exact:true}).fill('Pie night');await fits(page,'closed receipt');
  // v0.19.0 reads `draft` alone and would call the pounds euros, so it finds an empty one there.
  await expect.poll(async()=>(await stored())?.foreign?.title).toBe('Pie night');
  expect(await stored()).toMatchObject({draft:{currency:'EUR',total:'',items:[]},foreign:{currency:'GBP',items:[{label:'Pie'}]}});
  world.settings({rates:{GBP:1.17}});await page.reload();await review();
  await expect(dialog.getByLabel('Name',{exact:true})).toHaveValue('Pie night');await expect(dialog.getByLabel(w.rate('GBP'))).toHaveValue(local('1.17'));await dialog.getByRole('button',{name:w.close}).click();
 });

 test('amounts typed in an older version, which called them euros, are asked about',async({page,world})=>{
  world.settings({rates:{GBP:1.17}});
  const read={printed:'£',currency:'GBP',total:4000,items:[{label:'Pie',amount:4000}],pages:1};world.put(trip=>{for(const id of ['r1','r2'])trip.receipts.push(scanned({id,reading:read}));});
  await world.open('spend');const {dialog,id}=world,confirm=dialog.getByRole('button',{name:w.confirm}),question=dialog.getByRole('group',{name:w.typedBefore});
  await expect(page.locator('.receipt-row')).toHaveCount(2);
  for(const receipt of ['r1','r2'])await page.evaluate(async([trip,receipt])=>{const path='/apps/web/src/offline.ts';
   await (await import(path)).receiptDraftStorage(trip,receipt,1).save({draft:{title:'Old pie',date:'2026-03-03',category:'food',payer:'cedar',currency:'EUR',rate:'',total:'46.80',items:[{key:'k',label:'Pie',amount:'46.80',target:''}]},splits:{}});},[id,receipt]);
  // Converted by hand back then, or copied off the paper: the same number, and only the person knows.
  for(const [i,[currency,stored]] of ([['EUR',{total:4680}],['GBP',{total:5476,paid:{currency:'GBP',total:4680,rate:1.17}}]] as const).entries()){
   await page.getByRole('button',{name:w.review,exact:true}).first().click();
   await expect(question.getByRole('button')).toHaveText([/^EUR/,/^GBP/]);await expect(question.getByLabel(w.other)).toHaveValue('');await expect(dialog.getByLabel(w.printed)).toHaveCount(0);
   await expect(dialog.getByText(w.chooseIt)).toBeVisible();await expect(confirm).toBeDisabled();await fits(page,'typed in an older version');
   await question.getByRole('button',{name:new RegExp('^'+currency)}).click();await expect(dialog.getByLabel(w.total(currency))).toHaveValue('46.80');
   await confirm.click();await expect(dialog).toHaveCount(0);await expect.poll(()=>world.trip().expenses[i]).toMatchObject({title:'Old pie',...stored});
  }
  expect(entryOf(world.trip().expenses[0])).toBeUndefined();
 });

 test('a rate typed for one currency is not taken for the next, and comes back with its own',async({page,world})=>{
  world.settings({rates:{GBP:1.17,CHF:1.0725}});world.save('expense',expense(5000));await world.open('spend');const {dialog}=world,f=form(world);
  const total=dialog.locator('form strong').first(),paidIn=dialog.getByRole('combobox',{name:w.paidIn,exact:true}),rate=(c:string)=>dialog.getByLabel(w.one(c,'EUR'));
  const check=async(amounts:()=>Promise<string>)=>{
   await rate('GBP').fill(local('1.3'));expect(await amounts()).toContain(euro(13000));
   await paidIn.selectOption('CHF');await expect(rate('CHF')).toHaveValue(local('1.0725'));expect(await amounts()).toContain(euro(10725));
   await paidIn.selectOption('GBP');await expect(rate('GBP')).toHaveValue(local('1.3'));expect(await amounts()).toContain(euro(13000));
  };
  await f.start(page);await f.fill('GBP','100','Tickets','cedar');await check(async()=>plain(await total.innerText()));
  await paidIn.selectOption('CHF');await dialog.getByLabel(w.amount('CHF')).fill('100');await f.save();
  await expect.poll(()=>world.trip().expenses[1]).toMatchObject({total:10725,paid:{currency:'CHF',total:10000,rate:1.0725}});
  await page.getByRole('button',{name:w.open('Dinner')}).click();await dialog.getByRole('button',{name:w.edit,exact:true}).click();
  await paidIn.selectOption('GBP');await dialog.getByLabel(w.amount('GBP')).fill('100');
  await check(async()=>{for(const c of ['CHF','GBP']){const field=dialog.getByLabel(w.amount(c));if(await field.count()&&await field.inputValue()!=='100')await field.fill('100');}return plain(await dialog.locator('form').innerText());});
  await paidIn.selectOption('CHF');await dialog.getByLabel(w.amount('CHF')).fill('100');await dialog.getByRole('button',{name:w.saveChanges}).click();await expect(dialog).toHaveCount(0);
  await expect.poll(()=>world.find()).toMatchObject({total:10725,paid:{currency:'CHF',total:10000,rate:1.0725}});
 });

 test('an open review follows a corrected trip rate until someone types one',async({page,world})=>{
  world.settings({rates:{GBP:1.7}});world.put(trip=>{trip.receipts.push(scanned({reading:{printed:'£',currency:'GBP',total:4000,items:[{label:'Pie',amount:4000}],pages:1}}));});
  await world.open('spend');const {dialog}=world,rate=dialog.getByLabel(w.rate('GBP')),open=()=>page.getByRole('button',{name:w.review,exact:true}).click();
  await open();await dialog.getByRole('button',{name:w.all}).click();await expect(rate).toHaveValue(local('1.7'));
  world.settings({rates:{GBP:1.17}});await world.online();await expect(rate).toHaveValue(local('1.17'));
  // The same for the one kept on the device.
  world.settings({rates:{GBP:1.18}});await page.reload();await open();await expect(rate).toHaveValue(local('1.18'));
  await rate.fill(local('1.2'));world.settings({rates:{GBP:1.19}});
  await expect.poll(()=>page.evaluate(async id=>{const path='/apps/web/src/offline.ts';return (await (await import(path)).receiptDraftStorage(id,'r1',1).load())?.foreign?.rate;},world.id)).toBe(local('1.2'));
  await page.reload();await open();await expect(rate).toHaveValue(local('1.2'));
  await dialog.getByRole('button',{name:w.confirm}).click();await expect(dialog).toHaveCount(0);await expect.poll(()=>world.trip().expenses[0]).toMatchObject({total:4800,paid:{total:4000,rate:1.2}});
 });

 test('offline, an amount and a rate are shown as they will be, and go through once online',async({page,world})=>{
  world.settings({rates:{GBP:1.17,CZK:.0404}});await world.open('spend');const {dialog}=world,f=form(world);
  await expect(page.getByRole('button',{name:w.add}).first()).toBeVisible();await world.offline();
  // Changing one rate offline leaves the others open.
  await page.locator('nav:visible button').last().click();await page.getByRole('button',{name:w.editTrip}).click();
  const crowns=dialog.getByRole('form',{name:'CZK'});await crowns.getByRole('button',{name:w.turnOff}).click();await expect(crowns).toHaveCount(0);await expect(dialog.getByRole('form',{name:'GBP'}).getByRole('textbox')).toHaveValue(local('1.17'));
  await dialog.getByRole('button',{name:w.close}).click();
  await page.locator('nav:visible button').nth(3).click();
  await f.start(page);await expect(dialog.getByRole('combobox',{name:w.paidIn,exact:true}).locator('option')).toHaveCount(2);await f.fill('GBP','102.50','Dinner','cedar');await f.save();
  const row=page.getByRole('button',{name:w.open('Dinner')});await expect(row).toContainText(german?/119,93\s€/:'€119.93');await expect(row).toContainText(german?/102,50\s£ bezahlt/:'£102.50 paid');
  expect(world.trip()).toMatchObject({expenses:[],rates:{CZK:.0404}});
  await world.online();expect(await world.outbox()).toEqual([]);expect(world.trip().rates).toEqual({GBP:1.17});expect(world.trip().expenses[0]).toMatchObject({total:11993,paid:{currency:'GBP',total:10250,rate:1.17}});
 });

 test('an amount queued offline is refused without its rate, kept with the reason, and goes through later',async({page,world})=>{
  world.settings({rates:{GBP:1.17}});await world.open('spend');const f=form(world);
  await expect(page.getByRole('button',{name:w.add}).first()).toBeVisible();await world.offline();await f.start(page);await f.fill('GBP','102.50','Dinner','cedar');await f.save();
  world.settings({rates:{GBP:null}});await world.online();expect(world.trip().expenses).toEqual([]);
  await world.open('people');const parked=page.locator('.conflict');await expect(parked).toContainText(w.refused);await expect(parked).toContainText(w.closed('GBP'));await fits(page,'refused');
  // Another rate now does not convert it again.
  world.settings({rates:{GBP:1.3}});await page.reload();await parked.getByRole('button',{name:w.retry}).click();
  await expect.poll(()=>world.trip().expenses[0]).toMatchObject({total:11993,paid:{rate:1.17}});await expect(parked).toHaveCount(0);
 });

 test('two people change what was paid, and a rate: both are compared in words',async({page,world})=>{
  world.settings({rates:{GBP:1.17,CHF:1.07}});const paid=(total:number,ledger:number,over={})=>expense(ledger,{paid:{currency:'GBP',total,rate:1.17},...over});
  world.save('expense',paid(10250,11993));await world.open('spend');const {dialog}=world;
  await expect(page.getByRole('button',{name:w.open('Dinner')})).toBeVisible();await world.offline();
  await page.getByRole('button',{name:w.open('Dinner')}).click();await dialog.getByRole('button',{name:w.edit,exact:true}).click();await dialog.getByLabel(w.amount('GBP')).fill('60');await dialog.getByRole('button',{name:w.saveChanges}).click();await expect(dialog).toHaveCount(0);
  world.save('expense',expense(5078,{paid:{currency:'CHF',total:4735,rate:1.0725},version:1}),1);
  await world.online();await world.open('people');const parked=page.locator('.conflict');await expect(parked).toContainText(w.clash);
  await parked.getByText(w.compare).click();for(const label of w.changed)await parked.getByText(label).click();
  const words=plain(await parked.innerText());for(const text of german?['50,78 € (47,35 CHF zum Kurs 1,0725)','70,20 € (60,00 £ zum Kurs 1,17)']:['€50.78 (CHF 47.35 at 1.0725)','€70.20 (£60.00 at 1.17)'])expect(words).toContain(text);
  await fits(page,'comparison');accept(page);await parked.getByRole('button',{name:w.submit}).click();
  await expect.poll(()=>world.find()).toMatchObject({version:3,total:7020,paid:{currency:'GBP',total:6000,rate:1.17}});await expect(parked).toHaveCount(0);

  await world.offline();await page.getByRole('button',{name:w.editTrip}).click();const field=dialog.getByRole('form',{name:'GBP'}).getByRole('textbox');await field.fill(local('1.2'));await field.press('Enter');await dialog.getByRole('button',{name:w.close}).click();
  world.settings({rates:{GBP:1.15}});await world.online();await expect(parked).toContainText(w.settingsClash);await parked.getByText(w.compareServer).click();
  await expect(parked.locator('dl > div')).toHaveText([new RegExp(`GBP.*${local('1.15')}.*${local('1.2')}`,'s')]);
  accept(page);await parked.getByRole('button',{name:w.saveMine}).click();await expect.poll(()=>world.trip().rates).toEqual({GBP:1.2,CHF:1.07});
 });

 test('a change from an app that did not know the currency keeps it, or says why it cannot',async({page,world})=>{
  world.settings({rates:{GBP:1.17}});world.save('expense',expense(11993,{paid:{currency:'GBP',total:10250,rate:1.17}}));await world.open('people');await expect(page.getByRole('button',{name:w.editTrip})).toBeVisible();await world.offline();
  const queue=(value:unknown,version:number)=>page.evaluate(async({id,value,version})=>{const path='/apps/web/src/offline.ts';await (await import(path)).queue(id,{mutationId:crypto.randomUUID(),entity:'expense',action:'save',value,expectedVersion:version});},{id:world.id,value,version});
  await queue(expense(11993,{title:'Supper',version:1}),1);await queue(expense(12000,{title:'Supper',version:2}),2);
  await world.online();await world.open('people');expect(world.find()).toMatchObject({title:'Supper',total:11993,paid:{total:10250}});
  const parked=page.locator('.conflict');await expect(parked).toContainText(w.refused);await parked.getByText(w.compare).click();
  await expect(parked.getByRole('alert')).toContainText(w.paidUnknown);await expect(parked.getByRole('button',{name:w.submit})).toBeDisabled();await fits(page,'unknown amount');
 });
});

test.describe('a trip in dollars',()=>{
 test.use({ledger:'USD',viewport:SCREENS.phone});
 test('takes pounds at its own rate, and shows nothing about currencies before it has one',async({page,world})=>{
  await world.open('spend');const {dialog}=world;
  await page.getByRole('button',{name:EN.add}).first().click();await expect(dialog.getByLabel(EN.amount('USD'))).toBeVisible();await expect(dialog.getByRole('combobox',{name:EN.paidIn,exact:true})).toHaveCount(0);await dialog.getByRole('button',{name:EN.close}).click();
  world.settings({rates:{GBP:1.2715}});await world.online();
  await page.getByRole('button',{name:EN.add}).first().click();await dialog.getByRole('combobox',{name:EN.paidIn,exact:true}).selectOption('GBP');await dialog.getByLabel(EN.amount('GBP')).fill('102.50');await dialog.getByLabel(EN.what).fill('Dinner');
  await expect(dialog.getByText('$130.33',{exact:true})).toBeVisible();await dialog.getByRole('button',{name:EN.save}).click();await expect(dialog).toHaveCount(0);
  await expect.poll(()=>world.trip().expenses[0]?.total).toBe(13033);
  // The example says what one euro is worth in dollars, not the other way round.
  await world.open('people');await page.getByRole('button',{name:EN.editTrip}).click();await dialog.getByRole('button',{name:EN.another}).click();await dialog.getByLabel(EN.which).selectOption('EUR');
  await expect(dialog.getByLabel(EN.one('EUR','USD'))).toHaveAttribute('placeholder','1.09');
 });
});
