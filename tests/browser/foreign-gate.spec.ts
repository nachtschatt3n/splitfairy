import {expect,test,type Page} from '@playwright/test';
import {allocateExpense} from '../../packages/domain/src/accounting.js';
import {foreignEntryClosed,foreignEntryOpen} from '../../packages/domain/src/model.js';

// The trip rate is the switch for foreign entry. These cover what the screens offer while it is off;
// the server's own refusals are in tests/foreign-gate.test.ts, and the fake API below repeats them.
const reading={entryCurrency:'USD',entryTotal:7950,entryRate:.92};
const hotel={id:'hotel',title:'Airport hotel',date:'2026-03-03',category:'stay',total:7314,payers:[{familyId:'cedar',amount:7314}],
 lines:[{id:'one',label:'Airport hotel',amount:7314,splits:[{amount:7314,eventId:null,mode:'shares',weights:[{id:'alex',weight:1}],fixed:[],personFixed:[]}]}],
 allocations:[{familyId:'cedar',personId:'alex',amount:7314}],notes:'',receiptIds:[],status:'posted',authorId:'user',version:1,...reading};
async function mount(page:Page,over:Record<string,unknown>={},trusted=false){
 const state={online:true,writes:[] as any[]};
 const trip:any={id:'trip',name:'Winter road trip',start:'2026-03-02',end:'2026-03-09',version:1,archived:false,currency:'EUR',
  families:[{id:'cedar',name:'Cedar',version:1}],people:[{id:'alex',name:'Alex',familyId:'cedar',weight:1,version:1}],
  events:[],shopping:[],receipts:[],activity:[],expenses:[],payments:[],...over};
 await page.route('**/api/v1/**',async route=>{
  if(!state.online)return route.abort('internetdisconnected');
  const path=new URL(route.request().url()).pathname;
  if(path.endsWith('/me'))return route.fulfill({json:{id:'user',name:'Organizer',email:'organizer@example.invalid',admin:true}});
  if(path.endsWith('/trips'))return route.fulfill({json:[trip]});
  if(path.endsWith('/commands')){
   const {entity,value}=route.request().postDataJSON();state.writes.push(value);
   if(entity==='trip'){if(value.foreignRate===null)delete trip.foreignRate;else trip.foreignRate=value.foreignRate;}
   else{
    const index=trip.expenses.findIndex((e:any)=>e.id===value.id),old=trip.expenses[index];
    if(value.entryCurrency&&!foreignEntryOpen(trip)&&value.entryTotal!==old?.entryTotal)return route.fulfill({status:400,json:{error:foreignEntryClosed(value.entryCurrency)}});
    const saved={...value,authorId:'user',version:(old?.version??0)+1,allocations:allocateExpense({total:value.total,payers:value.payers,splits:value.lines.flatMap((l:any)=>l.splits)},trip.people)};
    if(old)trip.expenses[index]=saved;else trip.expenses.push(saved);
   }
   trip.version++;
  }
  if(path.endsWith('/trip')||path.endsWith('/commands'))return route.fulfill({json:{trip,role:'organizer',members:[]}});
  if(path.endsWith('/events'))return route.fulfill({contentType:'text/event-stream',body:''});
  await route.fulfill({json:{}});
 });
 if(trusted)await page.addInitScript(()=>localStorage.setItem('splitfairy-personal-device','user'));
 await page.goto('/trips/trip/spend');
 const signal=(name:'online'|'offline')=>page.evaluate(event=>window.dispatchEvent(new Event(event)),name);
 return {trip,state,signal,dialog:page.getByRole('dialog')};
}
const openForm=async(page:Page)=>{await page.getByRole('button',{name:'Add expense'}).first().click();await expect(page.locator('#quick-expense')).toBeVisible();};

test('a new expense offers the other currency only while the trip has a rate',async({page})=>{
 const {trip,dialog}=await mount(page);
 await openForm(page);
 await expect(dialog.getByLabel('Amount in EUR')).toBeVisible();
 await expect(dialog.getByLabel('Paid in')).toHaveCount(0);
 trip.foreignRate=.92;
 await page.reload();
 await openForm(page);
 await dialog.getByLabel('Paid in').selectOption('USD');
 await expect(dialog.getByLabel('One USD is worth, in EUR')).toHaveValue('0.92');
});

test('a rate turned off while an amount is being typed never relabels that amount',async({page})=>{
 const {trip,state,signal,dialog}=await mount(page,{foreignRate:.92});
 await openForm(page);
 await dialog.getByLabel('Paid in').selectOption('USD');
 await dialog.getByLabel('Amount in USD').fill('79.50');
 await dialog.getByLabel('What was it?').fill('Taxi');
 delete trip.foreignRate;trip.version++;
 await signal('online');
 await expect(dialog.getByRole('alert')).toContainText('not taking USD amounts');
 await expect(dialog.getByLabel('Amount in USD')).toHaveValue('79.50');
 await expect(dialog.getByLabel('Paid in')).toHaveValue('USD');
 await expect(dialog.getByLabel('One USD is worth')).toHaveCount(0);
 await dialog.getByRole('button',{name:'Save expense'}).click();
 await expect(dialog.getByRole('alert')).toHaveCount(2);
 expect(state.writes).toEqual([]);
});

test('a recorded dollar expense keeps its reading through an unrelated edit',async({page})=>{
 const {trip,state,dialog}=await mount(page,{expenses:[structuredClone(hotel)]});
 await page.getByRole('button',{name:'Open Airport hotel'}).click();
 await expect(dialog.getByText('$79.50')).toBeVisible();
 await dialog.getByRole('button',{name:'Edit',exact:true}).click();
 const amount=dialog.getByLabel('Amount in USD'),rate=dialog.getByLabel('One USD is worth, in EUR');
 await expect(amount).not.toBeEditable();
 await expect(rate).not.toBeEditable();
 // Going to euros and back must return to the recorded reading, not to whatever was typed meanwhile.
 await dialog.getByLabel('Paid in').selectOption('EUR');
 await dialog.getByLabel('Amount in EUR').fill('12.00');
 await dialog.getByLabel('Paid in').selectOption('USD');
 await expect(amount).toHaveValue('79.50');
 await dialog.getByLabel('What was it?').fill('Hotel near the airport');
 await dialog.getByRole('button',{name:'Save changes'}).click();
 await expect.poll(()=>state.writes.length).toBe(1);
 expect(state.writes[0]).toMatchObject({title:'Hotel near the airport',total:7314,...reading,payers:hotel.payers,lines:hotel.lines});
 expect(trip.expenses[0].allocations).toEqual(hotel.allocations);
});

test('a euro expense is not offered dollars, and a re-statement under way is stopped',async({page})=>{
 const {entryCurrency:_c,entryTotal:_t,entryRate:_r,...plain}=structuredClone(hotel);
 const {trip,signal,dialog}=await mount(page,{expenses:[plain]});
 const edit=async()=>{await page.getByRole('button',{name:'Open Airport hotel'}).click();await dialog.getByRole('button',{name:'Edit',exact:true}).click();};
 await edit();
 await expect(dialog.getByLabel('Amount in EUR')).toBeEditable();
 await expect(dialog.getByLabel('Paid in')).toHaveCount(0);
 trip.foreignRate=.92;trip.version++;
 await page.reload();await edit();
 await dialog.getByLabel('Paid in').selectOption('USD');
 await expect(dialog.getByRole('button',{name:'Save changes'})).toBeEnabled();
 delete trip.foreignRate;trip.version++;
 await signal('online');
 await expect(dialog.getByRole('alert')).toContainText('not taking USD amounts');
 await expect(dialog.getByRole('button',{name:'Save changes'})).toBeDisabled();
});

test('a euro expense restated in dollars returns to its recorded amount once the rate is gone',async({page})=>{
 const {entryCurrency:_c,entryTotal:_t,entryRate:_r,...plain}=structuredClone(hotel);
 const {trip,state,signal,dialog}=await mount(page,{foreignRate:.92,expenses:[plain]});
 await page.getByRole('button',{name:'Open Airport hotel'}).click();
 await dialog.getByRole('button',{name:'Edit',exact:true}).click();
 await dialog.getByLabel('Paid in').selectOption('USD');
 await dialog.getByLabel('Amount in USD').fill('79.50');
 delete trip.foreignRate;trip.version++;
 await signal('online');
 await expect(dialog.getByRole('alert')).toContainText('not taking USD amounts');
 await dialog.getByLabel('Paid in').selectOption('EUR');
 await expect(dialog.getByLabel('Amount in EUR')).toHaveValue('73.14');
 await dialog.getByLabel('What was it?').fill('Hotel near the airport');
 await dialog.getByRole('button',{name:'Save changes'}).click();
 await expect.poll(()=>state.writes.length).toBe(1);
 expect(state.writes[0]).toMatchObject({title:'Hotel near the airport',total:7314,payers:plain.payers,lines:plain.lines});
 expect(state.writes[0]).not.toHaveProperty('entryCurrency');
});

test('a dollar expense can still be put into euros without a rate, at the amount shown',async({page})=>{
 const {state,dialog}=await mount(page,{expenses:[structuredClone(hotel)]});
 await page.getByRole('button',{name:'Open Airport hotel'}).click();
 await dialog.getByRole('button',{name:'Edit',exact:true}).click();
 await dialog.getByLabel('Paid in').selectOption('EUR');
 await expect(dialog.getByLabel('Amount in EUR')).toHaveValue('79.50');
 await dialog.getByRole('button',{name:'Save changes'}).click();
 await expect.poll(()=>state.writes.length).toBe(1);
 expect(state.writes[0].total).toBe(7950);
 expect(state.writes[0]).not.toHaveProperty('entryCurrency');
});

test('editing a posted dollar receipt says a rate is needed before it can be reviewed again',async({page})=>{
 const {trip,dialog}=await mount(page,{expenses:[{...structuredClone(hotel),receiptIds:['r1']}]});
 const edit=async()=>{await page.getByRole('button',{name:'Open Airport hotel'}).click();await dialog.getByRole('button',{name:'Edit',exact:true}).click();};
 await edit();
 await expect(dialog.getByText('set an exchange rate in trip settings first')).toBeVisible();
 trip.foreignRate=.92;trip.version++;
 await page.reload();await edit();
 await expect(dialog.getByText('void this expense and review the receipt again')).toBeVisible();
 await expect(dialog.getByText('exchange rate in trip settings')).toHaveCount(0);
});

test('a dollar receipt edited while there is no rate takes the rate set later',async({page})=>{
 const receipt={id:'r1',status:'review',merchant:'Diner',date:'2026-03-03',currency:'USD',total:1000,items:[{label:'Lunch',amount:1000}],error:null,version:1,authorId:'user'};
 // Null is what a rate cleared offline looks like until the server has caught up.
 const {trip,dialog}=await mount(page,{foreignRate:null,receipts:[receipt]},true);
 await page.getByRole('button',{name:'Review',exact:true}).click();
 await dialog.getByLabel('Name',{exact:true}).fill('Lunch stop');
 await expect.poll(()=>page.evaluate(()=>new Promise(done=>{
  const open=indexedDB.open('splitfairy-user-user');
  open.onsuccess=()=>{const all=open.result.transaction('receiptDrafts').objectStore('receiptDrafts').getAll();all.onsuccess=()=>{open.result.close();done(all.result.map((r:any)=>r.state.draft.title));};};
 }))).toEqual(['Lunch stop']);
 trip.foreignRate=.92;trip.version++;
 await page.reload();
 await page.getByRole('button',{name:'Review',exact:true}).click();
 await expect(dialog.getByLabel('Name',{exact:true})).toHaveValue('Lunch stop');
 await expect(dialog.getByLabel('Paid in USD, at a rate of')).toHaveValue('0.92');
});

test('a dollar receipt waits for a rate instead of being posted or read as euros',async({page})=>{
 const receipt={id:'r1',status:'review',merchant:'Diner',date:'2026-03-03',currency:'USD',total:1000,items:[{label:'Lunch',amount:1000}],error:null,version:1,authorId:'user'};
 const {trip,state,dialog}=await mount(page,{receipts:[receipt]});
 const review=async()=>{await page.getByRole('button',{name:'Review',exact:true}).click();await expect(dialog.getByText('Totals match')).toBeVisible();};
 const confirm=dialog.getByRole('button',{name:'Confirm expense'});
 await review();
 await expect(dialog.getByLabel('Receipt total (USD)')).toHaveValue('10.00');
 await expect(dialog.getByText('This trip is not taking USD amounts')).toBeVisible();
 await expect(dialog.getByLabel('Paid in USD, at a rate of')).toHaveCount(0);
 await expect(confirm).toBeDisabled();
 // A misread currency can still be corrected to the trip's own.
 await dialog.getByLabel('Printed in').selectOption('EUR');
 await expect(confirm).toBeEnabled();
 // And undone, because dollars is what the scan read.
 await dialog.getByLabel('Printed in').selectOption('USD');
 await expect(confirm).toBeDisabled();
 trip.foreignRate=.92;
 await page.reload();
 await review();
 await expect(dialog.getByLabel('Paid in USD, at a rate of')).toHaveValue('0.92');
 await confirm.click();
 await expect.poll(()=>state.writes.length).toBe(1);
 expect(state.writes[0]).toMatchObject({total:920,entryCurrency:'USD',entryTotal:1000,entryRate:.92});
});

test('a rate turned off during a receipt review stops the confirmation, whatever rate the draft holds',async({page})=>{
 const receipt={id:'r1',status:'review',merchant:'Diner',date:'2026-03-03',currency:'USD',total:1000,items:[{label:'Lunch',amount:1000}],error:null,version:1,authorId:'user'};
 const {trip,signal,dialog}=await mount(page,{foreignRate:.92,receipts:[receipt]});
 await page.getByRole('button',{name:'Review',exact:true}).click();
 await expect(dialog.getByRole('button',{name:'Confirm expense'})).toBeEnabled();
 delete trip.foreignRate;trip.version++;
 await signal('online');
 await expect(dialog.getByText('This trip is not taking USD amounts')).toBeVisible();
 await expect(dialog.getByRole('button',{name:'Confirm expense'})).toBeDisabled();
});

test('a euro receipt is not offered dollars without a rate',async({page})=>{
 const receipt={id:'r1',status:'review',merchant:'Diner',date:'2026-03-03',total:1000,items:[{label:'Lunch',amount:1000}],error:null,version:1,authorId:'user'};
 const {dialog}=await mount(page,{receipts:[receipt]});
 await page.getByRole('button',{name:'Review',exact:true}).click();
 await expect(dialog.getByLabel('Printed in').locator('option')).toHaveText(['EUR']);
});

test('a dollar expense queued offline is kept with the reason when the rate went meanwhile',async({page,context})=>{
 const {trip,state,signal,dialog}=await mount(page,{foreignRate:.92},true);
 await openForm(page);
 state.online=false;await context.setOffline(true);await signal('offline');
 await dialog.getByLabel('Paid in').selectOption('USD');
 await dialog.getByLabel('Amount in USD').fill('79.50');
 await dialog.getByLabel('What was it?').fill('Taxi');
 await dialog.getByRole('button',{name:'Save expense'}).click();
 await expect(page.getByText('Saved on this device')).toBeVisible();
 delete trip.foreignRate;trip.version++;
 state.online=true;await context.setOffline(false);await signal('online');
 await expect.poll(()=>state.writes.length).toBe(1);
 expect(trip.expenses).toEqual([]);
 await page.goto('/trips/trip/people');
 const parked=page.locator('.conflict');
 await expect(parked).toContainText('Your expense change was not accepted');
 await expect(parked).toContainText('not taking USD amounts');
 for(const line of ['Title: Taxi','Total: €73.14','Amount paid: $79.50','Exchange rate: 0.92'])await expect(parked.locator('pre').first()).toContainText(line);
 // Nothing is dropped and nothing is re-converted: with a rate back, the same record goes through.
 trip.foreignRate=.8;trip.version++;
 await page.getByRole('button',{name:'Check for updates'}).click();
 await parked.getByRole('button',{name:'Retry unchanged'}).click();
 await expect.poll(()=>trip.expenses.length).toBe(1);
 expect(trip.expenses[0]).toMatchObject({total:7314,...reading});
 await expect(parked).toHaveCount(0);
});

for(const [currency,other] of [['EUR','USD'],['USD','EUR']] as const)test(`the settings of a ${currency} trip name ${other} and turn it off`,async({page})=>{
 const {trip,state,dialog}=await mount(page,{currency,foreignRate:.92});
 await page.goto('/trips/trip/people');
 await page.getByRole('button',{name:'Edit trip'}).click();
 await expect(dialog.getByRole('heading',{name:`Paying in ${other}`,exact:true})).toBeVisible();
 await expect(dialog.getByText(`new expenses can only be entered in ${currency}`)).toBeVisible();
 await dialog.getByLabel(`One ${other} is worth, in ${currency}`).fill('');
 await dialog.getByRole('button',{name:'Turn off'}).click();
 await expect.poll(()=>state.writes).toEqual([{foreignRate:null}]);
 expect(trip.foreignRate).toBeUndefined();
});
