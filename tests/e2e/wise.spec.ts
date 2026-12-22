import {expect,test,type Page} from '@playwright/test';
import {E2E_ENV} from './env.js';
import {openSection,operatorCode,signInAsAdmin,switchTrip,unique,withAdminLock} from './helpers.js';
import {statement} from '../support/wise-statement.js';

test('a link follows its owner to another device and stays invisible to the other family',async({page,browser},info)=>{
 await signInAsAdmin(page);
 const name=unique(info,'Harbour'),email=`other-${crypto.randomUUID()}@splitfairy.test`,api=page.request;
 const {id}=await (await api.post('/api/v1/trips',{data:{name,start:'2026-10-01',end:'2026-10-08'}})).json(),path=`/api/v1/trips/${id}`;
 const save=async(entity:string,value:any)=>expect(await api.post(`${path}/commands`,{data:{mutationId:crypto.randomUUID(),entity,action:'save',expectedVersion:0,value}})).toBeOK();
 await save('family',{id:'cedar',name:'Cedar'});await save('person',{id:'p',name:'Alex',familyId:'cedar',weight:1});
 await save('expense',{id:'dinner',title:'Dinner',date:'2026-10-03',category:'food',total:8400,payers:[{familyId:'cedar',amount:8400}],lines:[{id:'l',label:'Dinner',amount:8400,splits:[{amount:8400,weights:[{id:'p',weight:1}]}]}],status:'posted'});
 expect(await api.post(`${path}/invites`,{data:{email,role:'organizer'}})).toBeOK();
 // A reader signed in through the API, with the trip opened like a person would.
 const device=async(as:string)=>{
  const context=await browser.newContext(info.project.use),other=await context.newPage();
  const signIn=async()=>expect(await other.request.post('/api/v1/auth/verify',{data:{email:as,code:operatorCode(as),name:'Second'}})).toBeOK();
  await(as===E2E_ENV.ADMIN_EMAIL?withAdminLock(signIn):signIn());
  return {context,page:other};
 };
 const second=await device(email),{page:other}=second;
 let own:Awaited<ReturnType<typeof device>>|undefined;
 try{
  const [invite]=await (await other.request.get('/api/v1/invites')).json();
  expect(await other.request.post(`/api/v1/invites/${invite.id}/accept`)).toBeOK();
  const seen=async()=>[await (await other.request.get(path)).text(),await (await other.request.get(`${path}/settlement`)).text()];
  const before=await seen();
  const sheet=(p:Page)=>p.getByRole('dialog',{name:'Wise transactions'});
  const open=async(p:Page)=>{await p.goto('/trips');await switchTrip(p,name);await openSection(p,'Settle');await p.getByRole('button',{name:'Match Wise transactions'}).click();await expect(sheet(p)).toBeVisible();};
  await open(page);
  await sheet(page).getByLabel('Wise statement (CSV)').setInputFiles({name:'statement.csv',mimeType:'text/csv',buffer:Buffer.from(statement({}))});
  await sheet(page).getByRole('button',{name:'Link Harbour Grill to Dinner'}).click();
  await expect(sheet(page).getByRole('button',{name:'Unlink CARD-1001 from Dinner'})).toBeVisible();
  // A browser that never saw the file, as after a reinstall.
  own=await device(E2E_ENV.ADMIN_EMAIL);
  await open(own.page);
  await expect(sheet(own.page).getByRole('button',{name:'Unlink CARD-1001 from Dinner'})).toBeVisible();
  await sheet(own.page).getByRole('button',{name:'Close'}).click();
  await openSection(own.page,'Spend');await own.page.getByRole('button',{name:'Open Dinner'}).click();
  await expect(own.page.getByRole('dialog').getByText('Linked to your Wise transaction')).toBeVisible();
  // The other family, an organizer too, sees the same trip as before and no link.
  expect(await seen()).toEqual(before);
  await open(other);await expect(sheet(other).getByText('Nothing linked in this trip yet.')).toBeVisible();
  await sheet(other).getByRole('button',{name:'Close'}).click();
  await openSection(other,'Spend');await other.getByRole('button',{name:'Open Dinner'}).click();
  await expect(other.getByRole('dialog').getByText('Who pays what')).toBeVisible();await expect(other.getByRole('dialog')).not.toContainText('Wise');
 }finally{await second.context.close();await own?.context.close();}
});
