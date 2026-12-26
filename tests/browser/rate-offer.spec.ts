import type {Page,Route} from '@playwright/test';
import {expect} from '@playwright/test';
import {fits,plain,test} from '../support/currency-world.js';

const AT='2026-12-26T06:03:05.000Z';
const WORDS={
 en:{locale:'en-GB',edit:'Edit trip',fetch:'Get today’s rate from Wise',use:'Use this rate',offer:'1 USD = 0.932293 EUR',rate:'0.932293',turned:'1.072624',round:'Enter as 1 EUR = … USD',save:'Save rate',failed:'Wise did not give a rate. Try again later, or type the rate.',
  add:'Add expense',stay:'Add stay',paidIn:'Paid in',one:(c:string)=>`One ${c} is worth, in EUR`},
 de:{locale:'de-DE',edit:'Reise bearbeiten',fetch:'Heutigen Kurs von Wise holen',use:'Diesen Kurs übernehmen',offer:'1 USD = 0,932293 EUR',rate:'0,932293',turned:'1,072624',round:'Als 1 EUR = … USD eingeben',save:'Kurs speichern',failed:'Von Wise kam kein Kurs. Versuch es später noch einmal oder tipp den Kurs ein.',
  add:'Ausgabe hinzufügen',stay:'Unterkunft hinzufügen',paidIn:'Bezahlt in',one:(c:string)=>`Ein ${c} ist so viele EUR wert`},
};
/** Wise as the server would pass it on. Asked for the pair, it answers with `rate`, or fails. */
async function wise(page:Page,rate:number|null=.932293,hold?:Promise<void>){
 const asked:string[]=[];
 await page.route('**/api/v1/rates?*',async(route:Route)=>{
  const query=new URL(route.request().url()).searchParams,from=query.get('from')!,to=query.get('to')!;asked.push(`${from}>${to}`);await hold;
  await (rate===null?route.fulfill({status:502,json:{error:'Wise did not give a rate. Try again later, or type the rate.',code:'RATE_LOOKUP_FAILED'}}):route.fulfill({json:{from,to,rate,at:AT}}));
 });
 return asked;
}

for(const w of Object.values(WORDS))test.describe(w.locale,()=>{
 test.use({locale:w.locale,viewport:{width:375,height:812},timezoneId:'Europe/Berlin'});
 test('the trip takes a rate from Wise only when somebody takes it and saves it',async({page,world})=>{
  const asked=await wise(page);await world.open('people');await page.getByRole('button',{name:w.edit}).click();
  const form=world.dialog.getByRole('form',{name:'USD'}),field=form.getByRole('textbox'),before=await field.inputValue();
  // Nothing is asked before somebody presses.
  expect(asked).toEqual([]);
  await form.getByRole('button',{name:w.fetch}).click();await expect(form.locator('.rate-offer')).toContainText(w.offer);
  expect(plain(await form.locator('.rate-offer').innerText())).toMatch(/Wise, .*26.*0?7:03/);await expect(field).toHaveValue(before);expect(asked).toEqual(['USD>EUR']);await fits(page,'offer');
  await form.getByRole('button',{name:w.use}).click();await expect(field).toHaveValue(w.rate);expect(world.state.sent).toEqual([]);
  await form.getByRole('button',{name:w.save}).click();await expect.poll(()=>world.trip().foreignRate).toBe(.932293);
  // The other way round, what is stored stays the rate Wise gave.
  await form.getByRole('button',{name:w.round}).click();await form.getByRole('button',{name:w.fetch}).click();await form.getByRole('button',{name:w.use}).click();
  await expect(field).toHaveValue(w.turned);await form.getByRole('button',{name:w.save}).click();await expect(form.getByRole('button',{name:w.save})).toBeEnabled();expect(world.trip().foreignRate).toBe(.932293);
 });
 test('a rate above one stays the one Wise gave, whichever way round it is taken',async({page,world})=>{
  await wise(page,1.147);world.settings({rates:{GBP:1.17}});await world.open('people');await page.getByRole('button',{name:w.edit}).click();
  const form=world.dialog.getByRole('form',{name:'GBP'}),field=form.getByRole('textbox'),round=(one:string,worth:string)=>form.getByRole('button',{name:w.round.replace('EUR',one).replace('USD',worth)});
  await round('EUR','GBP').click();await form.getByRole('button',{name:w.fetch}).click();await form.getByRole('button',{name:w.use}).click();
  const turned=await field.inputValue();expect(turned).toMatch(/^0[.,]871/);
  await round('GBP','EUR').click();await expect(field).toHaveValue(w.locale==='de-DE'?'1,147':'1.147');await round('EUR','GBP').click();await expect(field).toHaveValue(turned);
  await form.getByRole('button',{name:w.save}).click();await expect.poll(()=>world.trip().rates?.GBP).toBe(1.147);
  // Typing over it counts again.
  await form.getByRole('button',{name:w.fetch}).click();await form.getByRole('button',{name:w.use}).click();await field.fill('0.8');await form.getByRole('button',{name:w.save}).click();await expect.poll(()=>world.trip().rates?.GBP).toBe(1.25);
 });
 test('a double click asks but takes nothing, and the keyboard stays on the button',async({page,world})=>{
  await wise(page);await world.open('people');await page.getByRole('button',{name:w.edit}).click();
  const form=world.dialog.getByRole('form',{name:'USD'}),field=form.getByRole('textbox'),before=await field.inputValue(),button=form.locator('.rate-offer button');
  await button.dblclick({delay:40});
  await expect(button).toHaveText(w.use);await button.dispatchEvent('click');await expect(button).toHaveText(w.use);await expect(field).toHaveValue(before);
  await page.reload();await page.getByRole('button',{name:w.edit}).click();await button.focus();await page.keyboard.press('Enter');
  await expect(button).toHaveText(w.use);await expect(button).toBeFocused();await expect(button).toHaveAttribute('aria-disabled','false');await page.keyboard.press('Enter');
  await expect(field).toHaveValue(w.rate);await expect(button).toBeFocused();
 });
 test('without a rate from Wise the typed one stays, and nothing else is offered',async({page,world})=>{
  await wise(page,null);await world.open('people');await page.getByRole('button',{name:w.edit}).click();
  const form=world.dialog.getByRole('form',{name:'USD'}),field=form.getByRole('textbox');await field.fill('0.9');
  await form.getByRole('button',{name:w.fetch}).click();await expect(form.locator('.rate-offer')).toContainText(w.failed);await expect(field).toHaveValue('0.9');await expect(form.getByRole('button',{name:w.use})).toHaveCount(0);await fits(page,'failure');
 });
 test('an expense takes the rate for its own currency, and a late answer never lands on another one',async({page,world})=>{
  let answer=()=>{};const asked=await wise(page,.932293,new Promise(done=>{answer=done;}));
  world.settings({foreignRate:.9,rates:{GBP:1.17}});await world.open('spend');await page.getByRole('button',{name:w.add}).first().click();
  const currency=world.dialog.getByRole('combobox',{name:w.paidIn,exact:true}),offer=world.dialog.locator('.rate-offer');
  await expect(currency).toBeVisible();await expect(offer).toHaveCount(0);
  await currency.selectOption('USD');await offer.getByRole('button',{name:w.fetch}).click();await expect.poll(()=>asked).toEqual(['USD>EUR']);
  await currency.selectOption('GBP');answer();await page.waitForTimeout(200);
  await expect(offer.getByRole('button',{name:w.use})).toHaveCount(0);await expect(world.dialog.getByLabel(w.one('GBP'))).toHaveValue(w.locale==='de-DE'?'1,17':'1.17');
  await currency.selectOption('USD');await offer.getByRole('button',{name:w.fetch}).click();await offer.getByRole('button',{name:w.use}).click();
  await expect(world.dialog.getByLabel(w.one('USD'))).toHaveValue(w.rate);expect(world.trip().foreignRate).toBe(.9);await fits(page,'expense');
 });
 test('the cost of a stay takes it too',async({page,world})=>{
  await wise(page,1.0725);world.settings({rates:{CHF:1.05}});await world.open('plan');await page.getByRole('button',{name:w.stay}).first().click();
  await world.dialog.getByRole('combobox',{name:w.paidIn,exact:true}).selectOption('CHF');const offer=world.dialog.locator('.rate-offer');
  await offer.getByRole('button',{name:w.fetch}).click();await offer.getByRole('button',{name:w.use}).click();
  await expect(world.dialog.getByLabel(w.one('CHF'))).toHaveValue(w.locale==='de-DE'?'1,0725':'1.0725');await fits(page,'stay');
 });
});
