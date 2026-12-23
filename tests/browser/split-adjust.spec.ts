import {expect} from '@playwright/test';
import {test} from './support/shared-device.js';

const guests=['alex','jordan'].map(id=>({id,weight:1}));
test('an amount corrected under Spend charges nobody who did not stay',async({page,world})=>{
 world.other('stay',{id:'cabin',name:'Cabin',from:'2026-05-01',to:'2026-05-03',guests,expenseId:'cost',bookingExpense:{id:'cost',title:'Cabin',date:'2026-05-01',category:'stay',total:20000,
  payers:[{familyId:'cedar',amount:20000}],lines:[{id:'line',label:'Cabin',amount:20000,splits:[{amount:20000,eventId:null,mode:'adjust',weights:guests,fixed:[],personFixed:[{personId:'alex',amount:2000}]}]}],
  notes:'',receiptIds:[],status:'posted',version:0}});
 const owed=()=>Object.fromEntries(world.get().people.map(p=>[p.id,world.get().expenses[0].allocations.filter(a=>a.personId===p.id).reduce((n,a)=>n+a.amount,0)]));
 expect(owed()).toEqual({alex:11000,jordan:9000,kim:0});
 await world.open('spend');
 const dialog=page.getByRole('dialog'),box=(name:string)=>dialog.getByRole('checkbox',{name:`${name} shares the rest`});
 const edit=async()=>{await page.getByRole('button',{name:'Open Cabin'}).click();await dialog.getByRole('button',{name:'Edit',exact:true}).click();};
 const save=async()=>{await dialog.getByRole('button',{name:'Save changes'}).click();await expect(dialog).toHaveCount(0);};
 await edit();
 await expect(box('Alex')).toBeChecked();await expect(box('Jordan')).toBeChecked();await expect(box('Kim')).not.toBeChecked();
 await dialog.getByLabel('Amount in EUR').fill('210.00');
 await expect(dialog.getByRole('region',{name:'Preview changes'})).not.toContainText('Kim');
 await save();
 expect(owed()).toEqual({alex:11500,jordan:9500,kim:0});
 // Only on purpose.
 await edit();await box('Kim').check();
 await expect(dialog.locator('.split-footer')).toHaveText('€190.00 shared equally (3 people), €20.00 in adjustments');
 await save();
 expect(owed()).toEqual({alex:8334,jordan:6333,kim:6333});
 await edit();await box('Kim').uncheck();await save();
 expect(owed()).toEqual({alex:11500,jordan:9500,kim:0});
 // The stay still edits this cost, and keeps it so.
 await world.open('plan');
 await page.getByRole('button',{name:'Edit Cabin'}).first().click();
 await expect(box('Alex')).toBeChecked();await expect(box('Kim')).toHaveCount(0);
 await dialog.getByLabel(/cost/i).first().fill('190.00');
 await save();
 expect(owed()).toEqual({alex:10500,jordan:8500,kim:0});
});
