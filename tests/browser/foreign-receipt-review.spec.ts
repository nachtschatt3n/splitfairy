import {expect,test,type Page} from '@playwright/test';
import {allocateExpense} from '../../packages/domain/src/accounting.js';

// H17: a dollar receipt on a euro trip, through the review screen to the command it posts. The
// expected cents are written out rather than computed with the code under test. They are chosen so
// that rounding each item by itself gives 20.25 instead of 20.26, and the payer is not the default.
const RECEIPT={id:'r1',status:'review',merchant:'Bluebird Diner',date:'2026-03-03',currency:'USD',total:2161,error:null,version:3,authorId:'user',
 items:[{label:'Burger',amount:1850},{label:'Soda',amount:333},{label:'Coupon',amount:-200},{label:'Sales tax',amount:178}]};
const EVERYONE=[{id:'alex',weight:1},{id:'sam',weight:.5},{id:'robin',weight:1}],BIRCH=[{id:'robin',weight:1}];
async function review(page:Page,over:Record<string,unknown>={}){
 const writes:any[]=[];
 const trip:any={id:'trip',name:'Winter road trip',start:'2026-03-02',end:'2026-03-09',version:1,archived:false,currency:'EUR',foreignRate:.9375,
  families:[{id:'cedar',name:'Cedar',version:1},{id:'birch',name:'Birch',version:1}],
  people:[{id:'alex',name:'Alex',familyId:'cedar',weight:1,version:1},{id:'sam',name:'Sam',familyId:'cedar',weight:.5,version:1},{id:'robin',name:'Robin',familyId:'birch',weight:1,version:1}],
  events:[],shopping:[],activity:[],expenses:[],payments:[],receipts:[{...structuredClone(RECEIPT),...over}]};
 await page.route('**/api/v1/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path.endsWith('/me'))return route.fulfill({json:{id:'user',name:'Organizer',email:'organizer@example.invalid',admin:true}});
  if(path.endsWith('/trips'))return route.fulfill({json:[trip]});
  if(path.endsWith('/events'))return route.fulfill({contentType:'text/event-stream',body:''});
  if(path.endsWith('/commands')){
   const body=route.request().postDataJSON(),value=body.value;writes.push(body);
   trip.expenses.push({...value,authorId:'user',version:1,allocations:allocateExpense({total:value.total,payers:value.payers,splits:value.lines.flatMap((l:any)=>l.splits)},trip.people)});
   trip.receipts[0].status='posted';trip.version++;
  }
  if(path.endsWith('/trip')||path.endsWith('/commands'))return route.fulfill({json:{trip,role:'organizer',members:[]}});
  await route.fulfill({json:{}});
 });
 await page.goto('/trips/trip/spend');
 await page.getByRole('button',{name:'Review',exact:true}).click();
 const dialog=page.getByRole('dialog');
 await expect(dialog.getByText('Totals match')).toBeVisible();
 return {trip,writes,dialog,rate:dialog.getByLabel('Paid in USD, at a rate of'),confirm:dialog.getByRole('button',{name:'Confirm expense'}),
  // Birch paid, the families share equally, except the soda, which was Birch's own.
  assign:async()=>{
   await dialog.getByLabel('Paid by').selectOption('birch');
   await dialog.getByRole('group',{name:'Who shares item 2'}).getByRole('button',{name:'Only Birch'}).click();
  }};
}
const line=(label:string,amount:number,weights:unknown[])=>({id:expect.any(String),label,amount,splits:[{amount,eventId:null,weights,fixed:[],personFixed:[]}]});
/** An item that follows the receipt. Its parts are checked for all of them together. */
const follows=(label:string,amount:number)=>({id:expect.any(String),label,amount,whole:true,splits:[{amount,eventId:null,weights:[],fixed:expect.any(Array),personFixed:[]}]});
/** The whole command, so a field that is added, dropped or changed fails the test. */
const posted=(total:number,[burger,soda,coupon,tax]:number[],reading={})=>[{mutationId:expect.any(String),entity:'expense',action:'save',expectedVersion:0,value:{
 id:expect.any(String),title:'Bluebird Diner',date:'2026-03-03',category:'food',total,payers:[{familyId:'birch',amount:total}],
 lines:[follows('Burger',burger),line('Soda',soda,BIRCH),follows('Coupon',coupon),follows('Sales tax',tax)],
 split:{amount:burger+coupon+tax,eventId:null,mode:'families',weights:[],fixed:expect.any(Array),personFixed:[]},
 notes:'',receiptIds:['r1'],status:'posted',version:0,...reading}}];

test('H17 a dollar receipt on a euro trip is prefilled, shown converted and posted to the cent',async({page})=>{
 const {writes,dialog,rate,confirm,assign,trip}=await review(page);
 await expect(dialog.getByLabel('Printed in')).toHaveValue('USD');
 await expect(dialog.getByLabel('Receipt total (USD)')).toHaveValue('21.61');
 await expect(rate).toHaveValue('0.9375');
 await expect(dialog.getByText('That is €20.26 at 0.9375.')).toBeVisible();
 await expect(dialog.getByText('Items $21.61 · Receipt $21.61')).toBeVisible();
 await expect(confirm).toBeEnabled();
 await assign();
 await confirm.click();
 await expect.poll(()=>writes.length).toBe(1);
 expect(writes).toEqual(posted(2026,[1734,312,-187,167],{entryCurrency:'USD',entryTotal:2161,entryRate:.9375}));
 await expect(dialog).toHaveCount(0);
 expect(trip.expenses).toHaveLength(1);
});

test('H17 a dollar receipt read as euros is corrected, at a rate changed for this receipt',async({page})=>{
 const {writes,dialog,rate,confirm,assign}=await review(page,{currency:'EUR'});
 await expect(dialog.getByLabel('Receipt total (EUR)')).toHaveValue('21.61');
 await expect(rate).toHaveCount(0);
 await expect(dialog.getByText('That is')).toHaveCount(0);
 await assign();
 await dialog.getByLabel('Printed in').selectOption('USD');
 // The figures are what was printed: correcting the currency relabels them and converts nothing yet.
 await expect(dialog.getByLabel('Receipt total (USD)')).toHaveValue('21.61');
 await expect(dialog.getByLabel('Amount for item 1 in USD')).toHaveValue('18.50');
 await expect(rate).toHaveValue('0.9375');
 await rate.fill('');
 await expect(dialog.getByText('Enter the rate used to turn USD into EUR.')).toBeVisible();
 await expect(confirm).toBeDisabled();
 await rate.fill('0,8');
 await expect(dialog.getByText('That is €17.29 at 0.8.')).toBeVisible();
 await confirm.click();
 await expect.poll(()=>writes.length).toBe(1);
 expect(writes).toEqual(posted(1729,[1480,267,-160,142],{entryCurrency:'USD',entryTotal:2161,entryRate:.8}));
});

test('H17 a euro receipt read as dollars is posted as printed, with no reading left behind',async({page})=>{
 const {writes,dialog,rate,confirm,assign}=await review(page);
 await assign();
 await dialog.getByLabel('Printed in').selectOption('EUR');
 await expect(dialog.getByLabel('Receipt total (EUR)')).toHaveValue('21.61');
 await expect(rate).toHaveCount(0);
 await expect(dialog.getByText('That is')).toHaveCount(0);
 await expect(dialog.getByText('Items €21.61 · Receipt €21.61')).toBeVisible();
 await confirm.click();
 await expect.poll(()=>writes.length).toBe(1);
 expect(writes).toEqual(posted(2161,[1850,333,-200,178]));
});
