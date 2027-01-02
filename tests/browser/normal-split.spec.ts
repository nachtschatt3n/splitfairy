import AxeBuilder from '@axe-core/playwright';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {expect} from '@playwright/test';
import {scanned} from '../support/currency-trip';
import {fits,test} from '../support/currency-world.js';
// B26: the normal split of a trip, in the settings, a typed expense and a receipt, against the real server code.
const EN={edit:'Edit trip',label:'Normal split',save:'Save trip',add:'Add expense',even:'Split equally between families',equal:'Split equally · 3 people',shares:'By shares · 3 people',amount:'Amount in EUR',what:'What was it?',saveExpense:'Save expense',review:'Review',confirm:'Confirm expense',close:'Close'};
const DE:typeof EN={edit:'Reise bearbeiten',label:'Übliche Aufteilung',save:'Reise speichern',add:'Ausgabe hinzufügen',even:'Gleichmäßig auf die Familien aufgeteilt',equal:'Gleichmäßig · 3 Personen',shares:'Nach Anteilen · 3 Personen',amount:'Betrag in EUR',what:'Wofür war das?',saveExpense:'Ausgabe speichern',review:'Prüfen',confirm:'Ausgabe bestätigen',close:'Schließen'};
for(const [language,locale,w] of [['English','en-GB',EN],['German','de-DE',DE]] as const)for(const [size,viewport] of [['phone',{width:375,height:667}],['landscape',{width:812,height:375}]] as const)test.describe(`${language}, ${size}`,()=>{
 test.use({locale,viewport});
 test('new expenses and receipts start with the normal split, and saved ones stay',async({page,world})=>{
  test.setTimeout(60_000);const {dialog}=world;
  world.save('person',{id:'leo',name:'Leo',familyId:'cedar',weight:.5});
  world.put(t=>{t.receipts.push(scanned({merchant:'Market',total:12000,items:[{label:'Groceries',amount:12000}]}));});
  const set=async(mode:string)=>{
   await world.open('people');await page.getByRole('button',{name:w.edit}).click();await dialog.getByLabel(w.label).selectOption(mode);await fits(page,'settings');
   expect((await new AxeBuilder({page}).include('[role=dialog]').analyze()).violations.map(v=>v.id)).toEqual([]);
   if(process.env.SHOT_DIR){mkdirSync(process.env.SHOT_DIR,{recursive:true});await page.setViewportSize({...viewport,height:1300});await dialog.screenshot({path:join(process.env.SHOT_DIR,`normal-${language}-${size}.png`)});await page.setViewportSize(viewport);}
   await dialog.getByRole('button',{name:w.save}).click();await expect(dialog).toHaveCount(0);await expect.poll(()=>world.trip().normalSplit??'families').toBe(mode);
  };
  const type=async(title:string,line:string,amount:string)=>{
   await world.open('spend');await page.getByRole('button',{name:w.add}).first().click();await expect(dialog.getByText(line)).toBeVisible();
   await dialog.getByLabel(w.amount).fill(amount);await dialog.getByLabel(w.what).fill(title);await dialog.getByRole('button',{name:w.saveExpense}).click();await expect(dialog).toHaveCount(0);
   await expect.poll(()=>world.trip().expenses.some(e=>e.title===title)).toBe(true);
  };
  const cedar=(title:string)=>world.trip().expenses.find(e=>e.title===title)!.allocations.reduce((n,a)=>n+(a.familyId==='cedar'?a.amount:0),0);
  await type('First',w.even,'30');await set('equal');await type('Second',w.equal,'60');await set('shares');await type('Third',w.shares,'90');
  expect([cedar('First'),cedar('Second'),cedar('Third')]).toEqual([1500,4000,5400]);
  await page.locator('.receipt-row').getByRole('button',{name:w.review,exact:true}).click();await expect(dialog.getByText(w.shares)).toBeVisible();
  await dialog.getByRole('button',{name:w.confirm}).click();await expect(dialog).toHaveCount(0);await expect.poll(()=>world.trip().expenses.length).toBe(4);expect(cedar('Market')).toBe(7200);
 });
});
