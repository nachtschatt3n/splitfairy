import {expect,type Page} from '@playwright/test';
import sharp from 'sharp';
import {visibleTrip} from '../../apps/server/src/store.js';
import {friend,owner,test,type World} from './support/shared-device.js';

// On a shared device nothing is queued. A change can be stored while its answer is lost, and the form is still there to be sent again.
const dialog=(page:Page)=>page.getByRole('dialog');
/** Presses a button whose change is stored, but not answered. */
async function lost(page:Page,world:World,name:string|RegExp,blind=false){
 world.state.lose=1;world.state.blind=blind;
 await dialog(page).getByRole('button',{name}).last().click();
 await expect.poll(()=>world.state.lose).toBe(0);
 await expect(page.locator('.toast')).toBeVisible();
 await expect(dialog(page).getByRole('button',{name}).last()).toBeEnabled();
}
const again=async(page:Page,name:string|RegExp)=>{await dialog(page).getByRole('button',{name}).last().click();await expect(dialog(page)).toHaveCount(0);};
const PERSON='Add person',PLAN='Add to plan';

test('a person in a new family is added once, whichever answer was lost',async({page,world})=>{
 await world.open('people');
 await page.getByRole('button',{name:'Add person'}).first().click();
 await dialog(page).getByLabel('Name',{exact:true}).fill('Robin');
 await dialog(page).getByLabel('Belongs to').selectOption({label:'A new family…'});
 await dialog(page).getByLabel('Family name').fill('Hazel');
 world.state.only='family';await lost(page,world,PERSON);
 world.state.only='person';await lost(page,world,PERSON);
 expect(world.get().people.filter(p=>p.name==='Robin')).toHaveLength(1);
 await again(page,PERSON);
 const trip=world.get(),[family,...rest]=trip.families.filter(f=>f.name==='Hazel');
 expect(rest).toEqual([]);
 expect(trip.people.filter(p=>p.name==='Robin').map(p=>[p.familyId,p.version])).toEqual([[family.id,1]]);
 expect(world.state.refused).toEqual([]);
});

for(const arrived of [true,false])test(`a person changed after a lost answer is still one person (stored before: ${arrived})`,async({page,world})=>{
 await world.open('people');
 await page.getByRole('button',{name:'Add person'}).first().click();
 await dialog(page).getByLabel('Name',{exact:true}).fill('Robin');
 await dialog(page).getByLabel('Belongs to').selectOption({label:'A new family…'});
 await dialog(page).getByLabel('Family name').fill('Hazel');
 world.state.only='family';await lost(page,world,PERSON,true);
 // The family is there. Now the person goes missing, too, and the form is changed before it is sent again.
 world.state.only='person';
 if(arrived)await lost(page,world,PERSON,true);
 else{
  world.state.drop=1;await dialog(page).getByRole('button',{name:PERSON}).last().click();
  await expect.poll(()=>world.state.drop).toBe(0);await expect(dialog(page).getByRole('button',{name:PERSON}).last()).toBeEnabled();
 }
 await dialog(page).getByLabel('Name',{exact:true}).fill('Robyn');
 await dialog(page).getByLabel('Belongs to').selectOption({label:'Cedar'});
 world.state.blind=false;
 await again(page,PERSON);
 expect(world.get().people.map(p=>[p.name,p.familyId])).toEqual([['Alex','cedar'],['Jordan','elm'],['Kim','fir'],['Robyn','cedar']]);
 // The family made for them is not left behind.
 expect(world.get().families.map(f=>f.name)).toEqual(['Cedar','Elm','Fir']);
 expect(world.state.refused).toEqual([]);
});

test('what someone else changed meanwhile is not overwritten',async({page,world})=>{
 await world.open('people');
 await page.getByRole('button',{name:'Add family'}).click();
 await dialog(page).getByLabel('Family name').fill('Hazel');
 await lost(page,world,'Add family',true);
 const {id}=world.get().families.at(-1)!;
 world.other('family',{id,name:'Hazelwood',solo:false},1);
 world.state.blind=false;
 await dialog(page).getByLabel('Family name').fill('Hazelnut');
 await dialog(page).getByRole('button',{name:'Add family'}).click();
 await expect(page.locator('.toast')).toContainText('changed on another device');
 await expect(dialog(page)).toBeVisible();
 expect(world.get().families.map(f=>f.name)).toEqual(['Cedar','Elm','Fir','Hazelwood']);
});

test('a family is added once',async({page,world})=>{
 await world.open('people');
 await page.getByRole('button',{name:'Add family'}).click();
 await dialog(page).getByLabel('Family name').fill('Hazel');
 await lost(page,world,'Add family');await again(page,'Add family');
 expect(world.get().families.filter(f=>f.name==='Hazel')).toHaveLength(1);
});

test('a plan and travel in a new vehicle are added once',async({page,world})=>{
 await world.open('plan');
 await page.getByRole('button',{name:'Plan a meal or activity'}).click();
 await dialog(page).getByLabel('What is it?').fill('Soup');
 await lost(page,world,PLAN);
 await dialog(page).getByLabel('What is it?').fill('Fish soup');
 await again(page,PLAN);
 expect(world.get().events.map(e=>[e.title,e.version])).toEqual([['Fish soup',2]]);

 await page.getByRole('button',{name:'Add travel'}).click();
 await dialog(page).getByLabel('Name',{exact:true}).fill('Red van');
 await dialog(page).getByLabel('From',{exact:true}).fill('Harbour');await dialog(page).getByLabel('To',{exact:true}).fill('Cabin');
 world.state.only='transport';await lost(page,world,'Add travel');
 world.state.only='leg';await lost(page,world,'Add travel');world.state.only=null;await again(page,'Add travel');
 expect(world.get().transport!.map(v=>v.name)).toEqual(['Red van']);
 expect(world.get().legs!.map(l=>l.transportId)).toEqual([world.get().transport![0].id]);
 expect(world.state.refused).toEqual([]);
});

test('a vehicle is added once',async({page,world})=>{
 await world.open('pack');
 await page.locator('.transport-chip.add').click();
 await dialog(page).getByLabel('Name',{exact:true}).fill('Night train');
 await lost(page,world,/^Add/);await again(page,/^Add/);
 expect(world.get().transport!.map(v=>v.name)).toEqual(['Night train']);
 expect(world.state.refused).toEqual([]);
});

const LISTS={shopping:{path:'shop',label:'Add to the list',items:(w:World)=>w.get().shopping},packing:{path:'pack',label:'Add something to bring',items:(w:World)=>w.get().gear!},
 meal:{path:'plan',label:'Add to shopping for Soup',items:(w:World)=>w.get().shopping}};
for(const [name,list] of Object.entries(LISTS))test(`quick add keeps one item after a lost answer (${name})`,async({page,world})=>{
 if(name==='meal')world.other('event',{id:'soup',title:'Soup',kind:'dinner',date:'2026-05-01',time:'',owner:'',notes:'',address:'',recipeUrl:'',participants:[]});
 await world.open(list.path);
 const field=page.getByLabel(list.label);
 await expect(field).toBeVisible();
 world.state.lose=1;world.state.blind=true;
 await field.fill('Butter');await field.press('Enter');
 // The app cannot see yet that it was stored, so the text comes back. Sending it again does not add it again.
 await expect(field).toHaveValue('Butter');
 await field.press('Enter');
 await expect(field).toHaveValue('');
 await expect.poll(()=>world.state.sent.length).toBe(2);
 expect(list.items(world).map(i=>i.text)).toEqual(['Butter']);
 world.state.blind=false;
 // Once the list shows that it was stored, the field does not ask for it again.
 world.state.lose=1;
 await field.fill('Bread');await field.press('Enter');
 await expect(page.locator('.toast')).toBeVisible();
 await expect(page.locator('.shop-row,.pack-row').filter({hasText:'Bread'})).toBeVisible();
 await expect(field).toHaveValue('');
 // The same word on purpose is a second item.
 await field.fill('Bread');await field.press('Enter');
 await expect.poll(()=>list.items(world).map(i=>i.text)).toEqual(['Butter','Bread','Bread']);
 expect(world.state.refused).toEqual([]);
});

test('photos and files chosen again after a lost answer are there once',async({page,world})=>{
 const picture=(r:number)=>sharp({create:{width:40,height:30,channels:3,background:{r,g:90,b:60}}}).png().toBuffer();
 world.other('stay',{id:'cabin',name:'Cabin',from:'2026-05-01',to:'2026-05-03',guests:[]});
 await world.open('plan');
 await page.getByRole('button',{name:'Edit Cabin'}).first().click();
 const photos=[{name:'one.png',mimeType:'image/png',buffer:await picture(20)},{name:'two.png',mimeType:'image/png',buffer:await picture(200)}];
 const choose=page.locator('.stay-photos input[type=file]'),files=page.locator('.stay-files input[type=file]');
 world.state.lose=1;
 await choose.setInputFiles(photos);
 await expect(page.locator('.stay-photos .form-error')).toBeVisible();
 expect(world.get().photos).toHaveLength(1);
 // A phone gives a photo another name each time.
 await choose.setInputFiles(photos.map((p,i)=>({...p,name:`again-${i}.png`})));
 await expect(page.locator('.photo-tile')).toHaveCount(2);
 expect(world.get().photos).toHaveLength(2);

 const notes=[{name:'booking.txt',mimeType:'text/plain',buffer:Buffer.from('Arrive after three')},{name:'map.txt',mimeType:'text/plain',buffer:Buffer.from('Left at the mill')}];
 world.state.lose=1;
 await files.setInputFiles(notes);
 await expect(page.locator('.stay-files .form-error')).toBeVisible();
 await files.setInputFiles(notes);
 await expect(page.locator('.file-list li')).toHaveCount(2);
 expect(world.get().files!.map(f=>f.name)).toEqual(['booking.txt','map.txt']);
});

for(const arrived of [true,false])test(`a packing item made private is not sent to everyone again (stored before: ${arrived})`,async({page,world})=>{
 await world.open('pack');
 const field=page.getByLabel('Add something to bring');
 await field.fill('Gift');
 world.state.blind=true;world.state[arrived?'lose':'drop']=1;
 await field.press('Enter');
 await expect(page.locator('.toast')).toBeVisible();await expect(field).toHaveValue('Gift');
 const seen=()=>visibleTrip(world.get(),friend).gear!.map(g=>g.text),before=world.state.sent.length;
 expect(seen()).toEqual(arrived?['Gift']:[]);
 await page.getByRole('button',{name:'Everyone',exact:true}).click();
 // The first try with the new choice does not get through either.
 world.state.drop=1;await field.press('Enter');
 await expect.poll(()=>world.state.drop).toBe(0);await expect(field).toHaveValue('Gift');
 // The list may show the item as it was. The text stays, as the choice is not saved yet.
 world.state.blind=false;
 if(arrived)await expect(page.locator('.pack-row').filter({hasText:'Gift'})).toBeVisible();
 await expect(field).toHaveValue('Gift');
 await field.press('Enter');
 await expect(page.locator('.pack-row').filter({hasText:'Gift'}).getByLabel(/only/i)).toBeVisible();
 await expect(field).toHaveValue('');
 await expect.poll(()=>world.get().gear!.map(g=>[g.text,g.visibility,g.familyId])).toEqual([['Gift','family','cedar']]);
 expect(world.state.sent.slice(before).map(c=>(c.value as {visibility:string}).visibility)).not.toContain('everyone');
 expect(seen()).toEqual([]);expect(world.state.refused).toEqual([]);
});

for(const arrived of [true,false])test(`a stay changed after a lost answer can be saved (stored before: ${arrived})`,async({page,world})=>{
 await world.open('plan');
 await page.getByRole('button',{name:'Add stay'}).first().click();
 const form=dialog(page),press=()=>form.getByRole('button',{name:'Add stay'}).last().click();
 await form.getByLabel('Name',{exact:true}).fill('Cabin');
 await form.getByLabel(/Booking cost/).fill('200');await form.getByLabel('Paid by').selectOption({label:'Cedar'});
 world.state.blind=true;world.state[arrived?'lose':'drop']=1;
 await press();await expect(form.getByRole('alert')).toBeVisible();
 await form.getByLabel('Name',{exact:true}).fill('Lake cabin');await form.getByLabel(/Booking cost/).fill('210');
 world.state.blind=false;
 await press();await expect(form).toHaveCount(0);
 const trip=world.get();
 expect(trip.stays!.map(s=>[s.name,s.expenseId])).toEqual([['Lake cabin',trip.expenses[0].id]]);
 expect(trip.expenses.map(e=>[e.total,e.status])).toEqual([[21000,'posted']]);
});

const ROWS=(world:World)=>world.get().payments.map(p=>[p.from,p.to,p.amount]);
for(const arrived of [true,false])test(`a repayment corrected after a lost answer is recorded once (stored before: ${arrived})`,async({page,world})=>{
 world.other('expense',{id:'dinner',title:'Dinner',date:'2026-05-01',category:'food',total:6000,payers:[{familyId:'cedar',amount:6000}],notes:'',receiptIds:[],status:'posted',version:0,
  lines:[{id:'l',label:'Dinner',amount:6000,splits:[{amount:6000,eventId:null,weights:[{id:'alex',weight:1},{id:'jordan',weight:1}],fixed:[],excludedFamilyIds:[]}]}]});
 await world.open('settle');
 await page.getByRole('button',{name:'Mark Elm to Cedar as paid'}).first().click();
 const form=dialog(page),press=()=>form.getByRole('button',{name:/^Record/}).last().click();
 world.state.blind=true;world.state[arrived?'lose':'drop']=1;
 await press();await expect(form.getByRole('alert')).toBeVisible();
 await form.getByLabel(/Amount/).fill('25');
 world.state.blind=false;
 await press();await expect(form).toHaveCount(0);
 expect(ROWS(world)).toEqual([['elm','cedar',2500]]);

 // The form under the balances stays open. Another amount may be a correction or one more repayment …
 const card=page.locator('.narrow-card form'),record=card.getByRole('button');
 await card.getByLabel('From').selectOption({label:'Elm'});await card.getByLabel('To').selectOption({label:'Cedar'});
 await card.getByLabel(/Amount/).fill('3');
 world.state.blind=true;world.state[arrived?'lose':'drop']=1;
 await record.click();await expect(card.getByRole('alert')).toBeVisible();
 await card.getByLabel(/Amount/).fill('4');
 // Pressed before anybody can know.
 await record.click();world.state.blind=false;
 if(arrived){
  // … so a stored one is never replaced, and the person decides.
  await expect(card.getByRole('alert')).toHaveText('The first repayment of €3.00 is recorded. To correct it, open it in the list. Press again only to record another one.');
  expect(ROWS(world)).toEqual([['elm','cedar',2500],['elm','cedar',300]]);await expect(card.getByLabel(/Amount/)).toHaveValue('4');
  await record.click();
 }
 await expect(card.getByLabel(/Amount/)).toHaveValue('');
 const first=[['elm','cedar',2500],...(arrived?[['elm','cedar',300]]:[]),['elm','cedar',400]];
 await expect.poll(()=>ROWS(world)).toEqual(first);
 // … and once the list shows it, the form is empty and the next one is another.
 world.state.lose=1;world.state.blind=true;
 await card.getByLabel(/Amount/).fill('1');await record.click();
 await expect(card.getByRole('alert')).toBeVisible();await expect(card.getByLabel(/Amount/)).toHaveValue('1');
 world.state.blind=false;
 await expect(card.getByLabel(/Amount/)).toHaveValue('');await expect(card.getByRole('alert')).toHaveCount(0);
 await card.getByLabel(/Amount/).fill('1');await record.click();
 await expect.poll(()=>ROWS(world).map(r=>r[2])).toEqual([...first.map(r=>r[2]),100,100]);
});
for(const arrived of [true,false])test(`a repayment between other families never replaces an unconfirmed one (stored before: ${arrived})`,async({page,world})=>{
 world.other('expense',{id:'dinner',title:'Dinner',date:'2026-05-01',category:'food',total:9000,payers:[{familyId:'elm',amount:9000}],notes:'',receiptIds:[],status:'posted',version:0,
  lines:[{id:'l',label:'Dinner',amount:9000,splits:[{amount:9000,eventId:null,weights:['alex','jordan','kim'].map(id=>({id,weight:1})),fixed:[],excludedFamilyIds:[]}]}]});
 await world.open('settle');
 const card=page.locator('.narrow-card form'),record=card.getByRole('button');
 await expect(card).toBeVisible();
 const enter=async(from:string,amount:string)=>{await card.getByLabel('From').selectOption({label:from});await card.getByLabel('To').selectOption({label:'Elm'});await card.getByLabel(/Amount/).fill(amount);};
 world.state.blind=true;world.state[arrived?'lose':'drop']=1;
 await enter('Cedar','25');await record.click();await expect(card.getByRole('alert')).toBeVisible();
 await enter('Fir','10');await record.click();await expect(card.getByLabel(/Amount/)).toHaveValue('');
 expect(ROWS(world)).toEqual([...(arrived?[['cedar','elm',2500]]:[]),['fir','elm',1000]]);
});
test('the list shows an unconfirmed repayment soon, and leaves the next one being typed alone',async({page,world})=>{
 await world.open('settle');
 const card=page.locator('.narrow-card form');await expect(card).toBeVisible();
 world.state.blind=true;world.state.lose=1;
 await card.getByLabel('From').selectOption({label:'Cedar'});await card.getByLabel('To').selectOption({label:'Elm'});await card.getByLabel(/Amount/).fill('25');
 await card.getByRole('button').click();await expect(card.getByRole('alert')).toBeVisible();
 await card.getByLabel('From').selectOption({label:'Fir'});await card.getByLabel(/Amount/).fill('10');
 world.state.blind=false;
 // Well before the regular check every 15 seconds.
 await expect(page.getByRole('button',{name:/Cedar.*Elm/}).filter({hasText:'€25.00'}).last()).toBeVisible({timeout:5000});
 await expect(card.getByLabel(/Amount/)).toHaveValue('10');await expect(card.getByRole('alert')).toHaveCount(0);
 await card.getByRole('button').click();await expect(card.getByLabel(/Amount/)).toHaveValue('');
 expect(ROWS(world)).toEqual([['cedar','elm',2500],['fir','elm',1000]]);
});

const repay=async(page:Page,world:World)=>{
 world.other('expense',{id:'dinner',title:'Dinner',date:'2026-05-01',category:'food',total:9000,payers:[{familyId:'elm',amount:9000}],notes:'',receiptIds:[],status:'posted',version:0,
  lines:[{id:'l',label:'Dinner',amount:9000,splits:[{amount:9000,eventId:null,weights:['alex','jordan','kim'].map(id=>({id,weight:1})),fixed:[],excludedFamilyIds:[]}]}]});
 await world.open('settle');
 const card=page.locator('.narrow-card form');await expect(card).toBeVisible();
 return {card,alert:card.getByRole('alert'),amount:card.getByLabel(/Amount/),record:card.getByRole('button'),
  fill:async(from:string,value:string)=>{await card.getByLabel('From').selectOption({label:from});await card.getByLabel('To').selectOption({label:'Elm'});await card.getByLabel(/Amount/).fill(value);}};
};
test('a repayment typed while an earlier one is being checked is not lost',async({page,world})=>{
 const {alert,amount,record,fill}=await repay(page,world);
 world.state.blind=true;world.state.drop=1;
 await fill('Cedar','25');await record.click();await expect(alert).toBeVisible();
 await fill('Cedar','30');await record.click();
 await expect(record).toBeDisabled();await expect(record).toContainText('Saving');
 await fill('Fir','10');world.state.blind=false;
 await expect.poll(()=>ROWS(world)).toEqual([['cedar','elm',3000]]);
 await expect(record).toBeEnabled();await expect(amount).toHaveValue('10');await expect(alert).toHaveCount(0);
 await record.click();await expect(amount).toHaveValue('');
 expect(ROWS(world)).toEqual([['cedar','elm',3000],['fir','elm',1000]]);
});
test('two unconfirmed repayments are both known when the first is entered again',async({page,world})=>{
 const {alert,amount,record,fill}=await repay(page,world);
 world.state.blind=true;world.state.lose=1;
 await fill('Cedar','25');await record.click();await expect(alert).toBeVisible();
 world.state.lose=1;await fill('Fir','10');await record.click();await expect.poll(()=>world.state.lose).toBe(0);await expect(alert).toBeVisible();
 await fill('Cedar','25');await record.click();await expect(amount).toHaveValue('');
 expect(ROWS(world)).toEqual([['cedar','elm',2500],['fir','elm',1000]]);
});
test('a repayment that arrives late is not replaced by the amount entered after it',async({page,world})=>{
 const {alert,record,fill}=await repay(page,world);
 world.state.blind=true;world.state.drop=1;
 await fill('Cedar','25');await record.click();await expect(alert).toBeVisible();
 world.state.blind=false;world.state.drop=1;
 // The first one is not there yet, so the next amount goes out, and does not get through either.
 const lost=page.waitForEvent('requestfailed');await fill('Cedar','30');await record.click();const attempt=(await lost).postDataJSON();
 await expect(alert).toHaveText(/Could not confirm/);
 world.state.blind=true;
 world.store.mutate(owner,world.id,{...attempt,value:{...attempt.value,amount:2500}});
 await record.click();world.state.blind=false;
 await expect(alert).toContainText('The first repayment of €25.00 is recorded.');
 expect(ROWS(world)).toEqual([['cedar','elm',2500]]);
});
test('the notice about a recorded repayment stays when another one turns up as well',async({page,world})=>{
 const {alert,amount,record,fill}=await repay(page,world);
 world.state.blind=true;world.state.lose=1;
 await fill('Cedar','25');await record.click();await expect(alert).toBeVisible();
 world.state.lose=1;await fill('Fir','10');await record.click();await expect.poll(()=>world.state.lose).toBe(0);await expect(alert).toBeVisible();
 await fill('Cedar','30');world.state.blind=false;
 await expect(page.getByRole('button',{name:/Fir.*Elm/}).filter({hasText:'€10.00'}).last()).toBeVisible();
 await expect(alert).toContainText('The first repayment of €25.00 is recorded.');await expect(amount).toHaveValue('30');
 expect(ROWS(world)).toEqual([['cedar','elm',2500],['fir','elm',1000]]);
});
test('an unconfirmed repayment is still the same one after another page was opened',async({page,world})=>{
 const {card,alert,amount,record,fill}=await repay(page,world);
 world.state.blind=true;world.state.lose=1;
 await fill('Cedar','25');await record.click();await expect(alert).toBeVisible();
 await page.getByRole('button',{name:'Expenses',exact:true}).first().click();await expect(card).toHaveCount(0);
 await page.getByRole('button',{name:'Balances',exact:true}).first().click();await expect(card).toBeVisible();
 await fill('Cedar','25');await record.click();await expect(amount).toHaveValue('');
 expect(ROWS(world)).toEqual([['cedar','elm',2500]]);
});
test('a repayment the list shows before its answer is lost is not called unconfirmed',async({page,world})=>{
 const {alert,amount,record,fill}=await repay(page,world);
 let answer=()=>{};const waiting=new Promise<void>(done=>{answer=done;});
 await page.route('**/commands',async route=>{world.store.mutate(owner,world.id,route.request().postDataJSON());await waiting;await route.abort('connectionreset');});
 await fill('Cedar','25');const lost=page.waitForEvent('requestfailed');await record.click();
 await expect.poll(()=>ROWS(world)).toEqual([['cedar','elm',2500]]);
 await expect(amount).toHaveValue('',{timeout:20_000});
 answer();await lost;await expect(record).toContainText('Record');await expect(alert).toHaveCount(0);
});
test('another amount can be recorded after somebody removed the unconfirmed repayment',async({page,world})=>{
 const {alert,amount,record,fill}=await repay(page,world);
 world.state.blind=true;world.state.lose=1;
 await fill('Cedar','25');await record.click();await expect(alert).toBeVisible();
 const [first]=world.get().payments;world.other('payment',{id:first.id},first.version,'delete');world.state.blind=false;
 await fill('Cedar','30');await record.click();await expect(alert).toHaveText(/Could not confirm/);await expect(record).toBeEnabled();
 await record.click();await expect(amount).toHaveValue('');
 expect(ROWS(world)).toEqual([['cedar','elm',3000]]);
});
test('an unconfirmed repayment that was removed meanwhile is not called saved when it is entered again',async({page,world})=>{
 const {card,alert,amount,record,fill}=await repay(page,world);
 world.state.blind=true;world.state.lose=1;
 await fill('Cedar','25');await record.click();await expect(alert).toBeVisible();
 await page.getByRole('button',{name:'Expenses',exact:true}).first().click();await expect(card).toHaveCount(0);
 const [first]=world.get().payments;world.other('payment',{id:first.id},first.version,'delete');world.state.blind=false;
 await page.getByRole('button',{name:'Balances',exact:true}).first().click();
 await fill('Cedar','25');await record.click();
 await expect(alert).toContainText('somebody has removed it since');await expect(amount).toHaveValue('25');expect(ROWS(world)).toEqual([]);
 await record.click();await expect(amount).toHaveValue('');await expect(alert).toHaveCount(0);
 expect(ROWS(world)).toEqual([['cedar','elm',2500]]);
});
