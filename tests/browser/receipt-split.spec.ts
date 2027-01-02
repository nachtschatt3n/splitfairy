import AxeBuilder from '@axe-core/playwright';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {scanned} from '../support/currency-trip';
import {expect,type Page} from '@playwright/test';
import {fits,plain,test,type World} from '../support/currency-world.js';
// D18 and D19: a receipt is split like any other expense, in the review and afterwards, against the real server code.
const EN={review:'Review',even:'Split equally between families',other:'Other split options',percent:'Percentages',families:'By family',above:'As above',all:'Split every item as above',confirm:'Confirm expense',edit:'Edit',save:'Save changes',open:'Open Market',more:'More…',who:(n:number)=>`Who shares item ${n}`,assign:(n:number)=>`Assign item ${n}`,field:(p:string)=>`${p}: percentages`};
const DE:typeof EN={review:'Prüfen',even:'Gleichmäßig auf die Familien aufgeteilt',other:'Anders aufteilen',percent:'Prozente',families:'Nach Familie',above:'Wie oben',all:'Alle Positionen wie oben aufteilen',confirm:'Ausgabe bestätigen',edit:'Bearbeiten',save:'Änderungen speichern',open:'Market öffnen',more:'Mehr…',who:n=>`Wer teilt Position ${n}`,assign:n=>`Position ${n} zuordnen`,field:p=>`${p}: Prozentsatz`};
/** Cedar with Ana and Leo, Elm with Ben: three people, two families. */
function prepare(world:World){
 world.save('person',{id:'leo',name:'Leo',familyId:'cedar',weight:1});
 world.put(t=>{t.receipts.push(scanned({merchant:'Market',total:12001,items:[{label:'Groceries',amount:9001},{label:'Snacks',amount:3500},{label:'Discount',amount:-500}]}));});
}
const owed=(world:World)=>['cedar','elm'].map(id=>world.trip().expenses[0].allocations.reduce((n,a)=>n+(a.familyId===id?a.amount:0),0));
for(const [language,locale,w] of [['English','en-GB',EN],['German','de-DE',DE]] as const)for(const [size,viewport] of [['phone',{width:375,height:667}],['landscape',{width:812,height:375}]] as const)test.describe(`${language}, ${size}`,()=>{
 test.use({locale,viewport});
 test('splits the whole receipt, lets an item differ, and changes both after confirming',async({page,world})=>{
  test.setTimeout(90_000);let step=0;const {dialog}=world;
  const look=async(name:string)=>{
   await fits(page,name);expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth),name).toBeLessThanOrEqual(0);
   expect(await dialog.locator('.receipt-whole button:visible,.receipt-target button:visible').evaluateAll(all=>all.filter(b=>b.getBoundingClientRect().height<43.5).map(b=>b.textContent)),name).toEqual([]);
   for(const colorScheme of ['dark','light'] as const){await page.emulateMedia({colorScheme});expect((await new AxeBuilder({page}).include('[role=dialog]').analyze()).violations.map(v=>[name,colorScheme,v.id,v.nodes.map(n=>n.target)])).toEqual([]);}
   if(process.env.SHOT_DIR){mkdirSync(process.env.SHOT_DIR,{recursive:true});await page.setViewportSize({...viewport,height:1900});await dialog.screenshot({path:join(process.env.SHOT_DIR,`${language}-${size}-${++step}-${name}.png`)});await page.setViewportSize(viewport);}
  };
  prepare(world);await world.open('spend');await page.locator('.receipt-row').getByRole('button',{name:w.review,exact:true}).click();
  const confirm=dialog.getByRole('button',{name:w.confirm}),item=(n:number)=>dialog.getByRole('group',{name:w.who(n)});
  // As a typed expense: nothing to answer, each family the same.
  await expect(dialog.getByText(w.even)).toBeVisible();await expect(confirm).toBeEnabled();await look('start');
  await item(2).getByRole('button').nth(1).click();await expect(dialog.getByRole('button',{name:w.all})).toBeVisible();await look('differs');
  await dialog.getByRole('button',{name:w.all}).focus();await page.keyboard.press('Enter');await expect(item(2).getByRole('button',{name:w.above})).toHaveAttribute('aria-pressed','true');
  await dialog.getByRole('button',{name:w.other}).focus();await page.keyboard.press('Enter');
  await dialog.getByRole('button',{name:w.percent}).click();await expect(confirm).toBeDisabled();
  await dialog.getByLabel(w.field('Ana')).fill('75');await dialog.getByLabel(w.field('Ben')).fill('25');await expect(confirm).toBeEnabled();await look('percent');
  await confirm.click();await expect(dialog).toHaveCount(0);await expect.poll(()=>world.trip().expenses.length).toBe(1);
  expect(owed(world)).toEqual([9001,3000]);expect(world.trip().expenses[0].split).toMatchObject({mode:'percent',amount:12001});

  // Afterwards: the same split opens, and another one is saved without voiding.
  const edit=async()=>{await page.getByRole('button',{name:w.open}).click();await dialog.getByRole('button',{name:w.edit,exact:true}).click();};
  await edit();await dialog.getByRole('button',{name:w.other}).click();await expect(dialog.getByLabel(w.field('Ana'))).toHaveValue('75');
  await dialog.getByRole('button',{name:w.families}).click();await look('edit');await dialog.getByRole('button',{name:w.save}).click();
  await expect(dialog).toHaveCount(0);await expect.poll(()=>world.trip().expenses[0].version).toBe(2);expect(owed(world)).toEqual([6001,6000]);
  await edit();await item(2).getByRole('button',{name:w.more}).click();await dialog.getByLabel(w.assign(2)).selectOption('person:ben');await look('edit-item');
  await dialog.getByRole('button',{name:w.save}).click();await expect.poll(()=>world.trip().expenses[0].version).toBe(3);
  expect(owed(world)).toEqual([4251,7750]);expect(world.trip().receipts[0].status).toBe('posted');
  // Renaming alone moves nothing.
  const before=world.trip().expenses[0];
  await edit();await dialog.locator('form input').first().fill('Shop');await dialog.getByRole('button',{name:w.save}).click();await expect.poll(()=>world.trip().expenses[0].version).toBe(4);
  const after=world.trip().expenses[0];expect([after.allocations,after.lines,after.split]).toEqual([before.allocations,before.lines,before.split]);
 });
});
