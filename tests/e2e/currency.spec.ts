import {expect,test} from '@playwright/test';
import sharp from 'sharp';
import {addFamily,addPerson,createTrip,iso,openExpenseForm,openSection,signInAsAdmin,unique} from './helpers.js';

test('USD is used for expense entry, splits, settlement and receipt review',async({page},testInfo)=>{
 const name=unique(testInfo,'US vacation');
 await page.addInitScript(()=>{
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async(value:string)=>{sessionStorage.setItem('test-clipboard',value);}}});
 });
 await signInAsAdmin(page);
 await page.getByRole('button',{name:'Create a vacation'}).click();
 const dialog=page.getByRole('dialog');
 await dialog.getByLabel('Where are we going?').fill(name);
 await dialog.getByLabel('First day').fill(iso(0));
 await dialog.getByLabel('Last day').fill(iso(8));
 await expect(dialog.getByLabel('Trip currency')).toHaveValue('EUR');
 await dialog.getByLabel('Trip currency').selectOption('USD');
 const creation=page.waitForResponse(response=>response.url().endsWith('/api/v1/trips')&&response.request().method()==='POST');
 await dialog.getByRole('button',{name:'Create vacation'}).click();
 const created=await creation;
 expect(created.status()).toBe(201);
 const trip=await created.json();
 expect(trip.currency).toBe('USD');
 await expect(page.getByText(`Here's what's happening in ${name}.`)).toBeVisible();

 await openSection(page,'People');
 await addFamily(page,'Cedar');
 await addFamily(page,'Elm');
 await addPerson(page,'Alex','Cedar');
 await addPerson(page,'Jordan','Elm');
 await openSection(page,'Spend');
 const expense=await openExpenseForm(page);
 await expense.getByLabel('Amount in USD').fill('40.50');
 await expense.getByLabel('What was it?').fill('Airport shuttle');
 await expense.getByLabel('Paid by').selectOption({label:'Cedar'});
 await expect(expense.getByText('$20.25 each',{exact:false})).toBeVisible();
 await expense.getByRole('button',{name:'Save expense'}).click();
 await expect(page.getByRole('button',{name:'Open Airport shuttle'})).toContainText('$40.50');
 await page.getByRole('button',{name:'Open Airport shuttle'}).click();
 await expect(dialog.getByText('$40.50',{exact:true})).toBeVisible();
 await dialog.getByRole('button',{name:'Close',exact:true}).click();

 await openSection(page,'Settle');
 await expect(page.locator('.transfer-row')).toContainText('$20.25');
 await expect(page.getByLabel('Amount in USD')).toBeVisible();
 await page.getByRole('button',{name:'Copy summary'}).click();
 await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem('test-clipboard'))).toContain('Elm pays Cedar $20.25 USD');

 const image=await sharp({create:{width:160,height:200,channels:3,background:'#fafafa'}}).jpeg().toBuffer();
 const scan=await page.request.post(`/api/v1/trips/${trip.id}/receipts`,{data:{image:image.toString('base64')}});
 expect(scan.status()).toBe(201);
 await openSection(page,'Spend');
 await page.getByRole('region',{name:'Receipt inbox'}).getByRole('button',{name:'Review',exact:true}).click({timeout:25_000});
 await expect(dialog.getByText('Receipt total (USD)')).toBeVisible();
 await dialog.getByLabel('Receipt total').fill('25.10');
 await expect(dialog.getByRole('status')).toContainText('Difference $2.00');
 await expect(dialog.getByText('Items are $2.00 below the receipt total.')).toBeVisible();
});

test('the UI falls back to EUR for a mocked legacy response without currency',async({page},testInfo)=>{
 const name=unique(testInfo,'Legacy vacation');
 await signInAsAdmin(page);
 await createTrip(page,name);
 await page.route('**/api/v1/trips/*',async route=>{
  const response=await route.fetch();
  const view=await response.json();
  delete view.trip.currency;
  await route.fulfill({response,json:view});
 });
 await page.reload();
 await openSection(page,'Spend');
 await expect(page.getByRole('region',{name:'Trip spending'})).toContainText('€0.00');
});
