import {test,expect} from '@playwright/test';
import sharp from 'sharp';
import {addFamily,addPerson,createTrip,invite,iso,openExpenseForm,openSection,operatorCode,signInAsAdmin,unique} from './helpers.js';

test('a US viewer gets read access only after accepting and cannot write through the API',async({page,browser},info)=>{
 await signInAsAdmin(page);
 const name=unique(info,'West Coast'),email=`reader-${crypto.randomUUID()}@splitfairy.test`;
 // The trip heading can render before WebKit finishes updating history.
 const [created]=await Promise.all([
  page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/trips'),
  createTrip(page,name,iso(-1),iso(3)),
 ]);
 expect(created.status()).toBe(201);
 const {id}=await created.json();
 expect(id).toEqual(expect.any(String));
 await expect(page).toHaveURL('/trips/'+id);
 const path='/api/v1/trips/'+id;
 await openSection(page,'People');
 await invite(page,email,'viewer');
 const context=await browser.newContext({...info.project.use,timezoneId:'America/Los_Angeles'});
 try{
  const reader=await context.newPage();
  const api=reader.request;
  await expect(await api.post('/api/v1/auth/verify',{data:{email,code:operatorCode(email),name:'Alex'}})).toBeOK();
  expect((await api.get(path)).status()).toBe(403);
  await reader.goto('/');
  await reader.getByRole('button',{name:'Accept invitation'}).click();
  await reader.getByRole('button',{name:new RegExp(name)}).click();
  await openSection(reader,'Spend');
  await expect(reader.getByRole('region',{name:'Trip spending'})).toBeVisible();
  await expect(reader.getByRole('button',{name:/Add expense|Scan a receipt/})).toHaveCount(0);
  const accepted=await api.get(path);
  await expect(accepted).toBeOK();
  const view=await accepted.json();
  expect(view.trip.id).toBe(id);
  expect(view.role).toBe('viewer');
  const command={entity:'family',action:'save',mutationId:crypto.randomUUID(),expectedVersion:0,value:{id:'f',version:0,name:'Reader'}};
  expect((await api.post(path+'/commands',{data:command})).status()).toBe(403);
  const image=(await sharp({create:{width:100,height:100,channels:3,background:'#fff'}}).jpeg().toBuffer()).toString('base64');
  expect((await api.post(path+'/receipts',{data:{image}})).status()).toBe(403);
  for(const action of ['manual','retry','dismiss']){
   expect((await api.post(path+'/receipts/missing/'+action)).status()).toBe(403);
  }
  expect((await (await api.get(path)).json()).trip).toEqual(view.trip);
 }finally{await context.close();}
});

test.describe('American browser clock',()=>{
 test.use({timezoneId:'America/Los_Angeles'});
 test('the default expense date follows the traveler across UTC midnight',async({page},info)=>{
  await signInAsAdmin(page);
  const at=Date.parse('2026-07-01T01:00Z');
  await page.clock.setFixedTime(new Date(at));
  await createTrip(page,unique(info,'Pacific time'),'2026-06-29','2026-07-03');
  await openSection(page,'People');
  await addFamily(page,'Example');
  await addPerson(page,'Alex','Example');
  await openSection(page,'Spend');
  const form=await openExpenseForm(page);
  expect(iso(0,'UTC',at)).toBe('2026-07-01');
  await expect(form.getByLabel('Date',{exact:true})).toHaveValue('2026-06-30');
 });
});
