import {expect,test,type Page} from '@playwright/test';
import {closeAccount,createTrip,iso,openAccount,openExpenseForm,openSection,operatorCode,signInAsAdmin,switchTrip,unique} from './helpers.js';

test.use({trace:'off',screenshot:'off'});
const card=(page:Page)=>page.getByRole('region',{name:'Entered twice?'}),sheet=(page:Page)=>page.getByRole('dialog',{name:'One payment or two?'});
async function connection(page:Page,on:boolean){
 await page.context().setOffline(!on);await page.evaluate(event=>{window.dispatchEvent(new Event(event));},on?'online':'offline');
}
async function dinner(page:Page,title:string,note:string){
 const form=await openExpenseForm(page);
 await form.getByLabel('Amount in EUR').fill('87.40');await form.getByLabel('What was it?').fill(title);
 await form.getByLabel('Paid by').selectOption({label:'Cedar'});await form.getByLabel('Date',{exact:true}).fill(iso(0));
 await form.getByRole('button',{name:'Add a note'}).click();await form.getByLabel(/^Note/).fill(note);
 await form.getByRole('button',{name:'Save expense'}).click();
}
test('two people enter the same dinner, one of them offline, and one answer settles it for both',async({page:ana,browser},info)=>{
 test.setTimeout(90_000);
 await signInAsAdmin(ana);const name=unique(info,'Lake'),email=`alex-${crypto.randomUUID()}@splitfairy.test`;
 const [created]=await Promise.all([ana.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/trips'),createTrip(ana,name,iso(-1),iso(3))]);
 const {id}=await created.json(),path=`/api/v1/trips/${id}`;
 const save=async(entity:string,value:object)=>expect(await ana.request.post(`${path}/commands`,{data:{mutationId:crypto.randomUUID(),entity,action:'save',expectedVersion:0,value}})).toBeOK();
 for(const [family,person] of [['Cedar','Ana'],['Elm','Alex']]){await save('family',{id:family,name:family});await save('person',{id:person,name:person,familyId:family,weight:1});}
 await expect(await ana.request.post(`${path}/invites`,{data:{email,role:'member'}})).toBeOK();
 const expenses=async()=>(await (await ana.request.get(path)).json()).trip.expenses as {title:string;status:string;notes:string;total:number}[];
 const context=await browser.newContext({...info.project.use});
 try{
  const alex=await context.newPage();
  await expect(await alex.request.post('/api/v1/auth/verify',{data:{email,code:operatorCode(email),name:'Alex'}})).toBeOK();
  await alex.goto('/');await alex.getByRole('button',{name:'Accept invitation'}).click();await switchTrip(alex,name);
  await openAccount(alex);const toggle=alex.getByRole('checkbox',{name:/Allow offline access/});await toggle.click();await expect(toggle).toBeChecked();await closeAccount(alex);
  await openSection(alex,'Spend');await openSection(ana,'Spend');
  // Alex has no connection, so neither can know of the other's entry.
  await connection(alex,false);
  await dinner(alex,'Pizzeria','Tip in cash');await expect(alex.getByRole('button',{name:'Open Pizzeria'})).toBeVisible();
  await dinner(ana,'Dinner','Paid by card');await expect(ana.getByRole('button',{name:'Open Dinner'})).toBeVisible();
  await expect.poll(async()=>(await expenses()).map(e=>e.title)).toEqual(['Dinner']);
  await expect(card(ana)).toHaveCount(0);await expect(card(alex)).toHaveCount(0);
  await connection(alex,true);
  // Both devices ask, without a reload.
  for(const page of [ana,alex])await expect(card(page).getByRole('button')).toHaveText(/Dinner · Pizzeria.*€87\.40/);
  await expect(card(alex)).toBeVisible();
  // Merging would change the dinner too, which is Ana's.
  await card(alex).getByRole('button').click();
  await expect(sheet(alex).getByRole('row',{name:/Entered by/})).toHaveText(/Someone else.*You/s);
  await expect(sheet(alex).locator('.twice-choice')).toHaveText([/Two payments: keep both/,/keep only the left one/]);
  // Meanwhile Ana merges them. Alex's open sheet closes and says why.
  await card(ana).getByRole('button').click();await sheet(ana).getByRole('button',{name:'One payment: merge'}).click();
  await sheet(ana).getByRole('radio',{name:/Dinner/}).check();
  await expect(sheet(ana).getByLabel('Notes of both')).toHaveValue('Paid by card\nTip in cash');
  await sheet(ana).getByRole('button',{name:'Continue'}).click();await sheet(ana).getByRole('button',{name:'Merge the two'}).click();
  for(const page of [ana,alex]){
   await expect(sheet(page)).toHaveCount(0);await expect(card(page)).toHaveCount(0);
   await expect(page.getByRole('button',{name:'Open Pizzeria'})).toHaveCount(0);await expect(page.getByRole('button',{name:'Open Dinner'})).toContainText('€87.40');
  }
  await expect(alex.getByText('There is nothing left to choose.')).toBeVisible();
  expect(await expenses()).toMatchObject([{title:'Dinner',status:'posted',total:8740,notes:'Paid by card\nTip in cash'},{title:'Pizzeria',status:'void'}]);
  await alex.reload();await expect(alex.getByRole('button',{name:'Open Dinner'})).toBeVisible();await expect(card(alex)).toHaveCount(0);
 }finally{await context.close();}
});
