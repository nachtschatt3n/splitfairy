import {expect,test} from '@playwright/test';
import type {Expense,Trip} from '../../packages/domain/src/model.js';

test('renaming preserves historical shares and payer amounts until those inputs are edited',async({page})=>{
 let expense:Expense={
  id:'ride',title:'Taxi',date:'2026-10-01',category:'transport',total:10000,
  payers:[{familyId:'cedar',amount:6000},{familyId:'elm',amount:4000}],
  lines:[{id:'one',label:'Airport receipt',amount:10000,splits:[{amount:10000,eventId:null,mode:'shares',
   weights:[{id:'alex',weight:1},{id:'jordan',weight:1}],fixed:[],personFixed:[]}]}],
  allocations:[{familyId:'cedar',personId:'alex',amount:5000},{familyId:'elm',personId:'jordan',amount:5000}],
  notes:'',receiptIds:[],status:'posted',authorId:'user',version:1,
 };
 const original=structuredClone(expense);
 const trip:Trip={id:'trip',name:'Coastal visit',start:'2026-10-01',end:'2026-10-06',version:1,archived:false,currency:'USD',
  families:[{id:'cedar',name:'Cedar',version:1},{id:'elm',name:'Elm',version:1}],
  people:[{id:'alex',name:'Alex',familyId:'cedar',weight:3,version:2},{id:'jordan',name:'Jordan',familyId:'elm',weight:1,version:1}],
  events:[],shopping:[],receipts:[],activity:[],expenses:[expense],payments:[],
 };
 const writes:unknown[]=[];
 await page.route('**/api/v1/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path.endsWith('/me'))return route.fulfill({json:{id:'user',name:'Organizer',email:'organizer@example.invalid',admin:true}});
  if(path.endsWith('/trips'))return route.fulfill({json:[trip]});
  if(path.endsWith('/commands')){
   const {value}=route.request().postDataJSON();
   writes.push(value);
   expense={...expense,...value,version:expense.version+1};
  }
  if(path.endsWith('/trip')||path.endsWith('/commands'))return route.fulfill({json:{trip:{...trip,expenses:[expense]},role:'organizer',members:[]}});
  if(path.endsWith('/events'))return route.fulfill({contentType:'text/event-stream',body:''});
  await route.fulfill({json:{}});
 });
 await page.goto('/trips/trip/spend');
 const dialog=page.getByRole('dialog');
 await page.getByRole('button',{name:'Open Taxi'}).click();
 await dialog.getByRole('button',{name:'Edit',exact:true}).click();
 await dialog.getByLabel('What was it?').fill('Airport taxi');
 await dialog.getByRole('button',{name:'Save changes'}).click();
 await expect.poll(()=>writes.length).toBe(1);
 expect(writes[0]).toMatchObject({title:'Airport taxi',total:10000,payers:original.payers,lines:original.lines,receiptIds:[]});

 await page.getByRole('button',{name:'Open Airport taxi'}).click();
 await dialog.getByRole('button',{name:'Edit',exact:true}).click();
 await dialog.getByLabel('Cedar paid in USD').fill('55.00');
 await expect(dialog.getByRole('button',{name:'Save changes'})).toBeDisabled();
 await dialog.getByLabel('Elm paid in USD').fill('45.00');
 const preview=dialog.getByRole('region',{name:'Preview changes'});
 await expect(preview).toContainText('Paid $60.00 → $55.00');
 await expect(preview).not.toContainText('Share');
 await dialog.getByRole('button',{name:'Save changes'}).click();
 await expect.poll(()=>writes.length).toBe(2);
 const newPayers=[{familyId:'cedar',amount:5500},{familyId:'elm',amount:4500}];
 expect(writes[1]).toMatchObject({total:10000,payers:newPayers,lines:original.lines,receiptIds:[]});

 await page.getByRole('button',{name:'Open Airport taxi'}).click();
 await dialog.getByRole('button',{name:'Edit',exact:true}).click();
 await dialog.getByRole('button',{name:'Use current trip shares'}).click();
 await expect(preview).toContainText('Share $50.00 → $75.00');
 await dialog.getByRole('button',{name:'Save changes'}).click();
 await expect.poll(()=>writes.length).toBe(3);
 expect(writes[2]).toMatchObject({total:10000,payers:newPayers,
  lines:[{splits:[{weights:[{id:'alex',weight:3},{id:'jordan',weight:1}]}]}],receiptIds:[]});
});
