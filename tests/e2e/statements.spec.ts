import {readFile} from 'node:fs/promises';
import {expect,test,type Page} from '@playwright/test';
import {csvTotals,ledger,ledgerBalances,ledgerCsv,ledgerFile,ledgerShown} from '../support/statement-ledger.js';
import {operatorCode,signInAsAdmin} from './helpers.js';

const reports=(page:Page)=>page.getByRole('region',{name:'Financial reports'});
async function download(page:Page){
 await expect(reports(page)).toBeVisible();
 for(const [index,[name,direction,amount]] of ledgerShown.entries()){
  const row=page.locator('.balance-row').nth(index);
  await expect(row.locator('strong')).toHaveText(name);
  await expect(row.locator('small')).toHaveText(direction);
  await expect(row.locator('b')).toHaveText(amount);
 }
 const [file]=await Promise.all([page.waitForEvent('download'),reports(page).getByRole('button',{name:'Download trip ledger CSV'}).click()]);
 expect(file.suggestedFilename()).toBe(ledgerFile);
 return readFile(await file.path(),'utf8');
}

test('every trip member can export the same exact ledger, and nobody else can',async({page,browser},info)=>{
 test.setTimeout(120_000);
 await signInAsAdmin(page);
 const created=await page.request.post('/api/v1/trips',{data:{name:ledger.name,start:ledger.start,end:ledger.end,currency:'EUR'}});
 expect(created.status(),await created.text()).toBe(201);
 const {id,version}=await created.json(),path='/api/v1/trips/'+id;
 const save=async(entity:string,value:{version:number}&Record<string,unknown>)=>{
  const response=await page.request.post(path+'/commands',{data:{mutationId:crypto.randomUUID(),entity,action:'save',expectedVersion:value.version,value}});
  expect(response.ok(),await response.text()).toBe(true);
  return (await response.json()).trip;
 };
 await save('trip',{id,name:ledger.name,start:ledger.start,end:ledger.end,foreignRate:ledger.foreignRate,version});
 for(const family of ledger.families)await save('family',{...family,version:0});
 for(const person of ledger.people)await save('person',{...person,version:0});
 for(const expense of ledger.expenses){
  const saved=await save('expense',expense);
  if(expense.id===ledger.voided){
   const {allocations:_allocations,authorId:_author,...old}=saved.expenses.find((item:{id:string})=>item.id===expense.id);
   await save('expense',{...old,status:'void'});
  }
 }
 for(const payment of ledger.payments)await save('payment',payment);

 await page.goto(`/trips/${id}/settle`);
 const text=await download(page);
 expect(text).toBe(ledgerCsv);
 expect(csvTotals(text)).toEqual(ledgerBalances);

 for(const role of ['member','viewer'] as const){
  const context=await browser.newContext({...info.project.use});
  try{
   const reader=await context.newPage(),api=reader.request,email=`${role}-${crypto.randomUUID()}@splitfairy.test`;
   expect((await page.request.post(path+'/invites',{data:{email,role}})).ok()).toBe(true);
   expect((await api.post('/api/v1/auth/verify',{data:{email,code:operatorCode(email),name:'Alex'}})).ok()).toBe(true);
   // Invited but not yet a member: neither the record nor the reports open, even with the exact address.
   expect((await api.get(path)).status()).toBe(403);
   await reader.goto(`/trips/${id}/settle`);
   await expect(reader.getByRole('region',{name:'Your trips'})).toBeVisible();
   await expect(reports(reader)).toHaveCount(0);
   const [invitation]=await (await api.get('/api/v1/invites')).json();
   expect((await api.post(`/api/v1/invites/${invitation.id}/accept`)).ok()).toBe(true);
   await reader.goto(`/trips/${id}/settle`);
   expect(await download(reader)).toBe(ledgerCsv);
   // A removed person loses the reports, also from what this device had already loaded.
   expect((await page.request.delete(`${path}/members/${encodeURIComponent(email)}`)).ok()).toBe(true);
   await reader.reload();
   await expect(reader.getByRole('region',{name:'Your trips'})).toBeVisible({timeout:20_000});
   await expect(reports(reader)).toHaveCount(0);
   expect((await api.get(path)).status()).toBe(403);
  }finally{await context.close();}
 }
});
