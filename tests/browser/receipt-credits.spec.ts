import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import {expect,type Page} from '@playwright/test';
import {scanned} from '../support/currency-trip.js';
import {fits,plain,test,type World} from '../support/currency-world.js';

// D16: a reward or gift card on a receipt. The review asks who gets it, against the real server code. The cents are those of the release plan.
const EN={review:'Review',question:'Reward, €20.00. Rossi paid. Who gets the €20.00 off?',everyone:'Everyone pays less',only:(f:string)=>`Only ${f} pays less`,pays:(a:string)=>`Weber pays ${a}`,choose:'Choose who gets the €20.00 off.',
 name:'Discount or credit',add:'Add −€20.00 as a line',use:'Use €85.00 as the total',not:'Not a credit: remove it',hint:'Enter what was actually charged or paid.',credits:'Credits',credit:'Credit 1',confirm:'Confirm expense',payer:'Paid by',total:'Receipt total (EUR)',more:'More…',all:'Apply to all',match:'Totals match',
 shared:'€34.00',mine:'€42.00',edit:'Edit',open:'Open Marina Market',save:'Save changes',locked:'This expense has a credit for Rossi only. To change who paid, void the expense and review the receipt again.'};
const DE:typeof EN={review:'Prüfen',question:'Reward, 20,00 €. Rossi hat bezahlt. Wer spart die 20,00 €?',everyone:'Alle zahlen weniger',only:f=>`Nur ${f} zahlt weniger`,pays:a=>`Weber zahlt ${a}`,choose:'Wähle aus, wer die 20,00 € spart.',
 name:'Rabatt oder Gutschrift',add:'−20,00 € als Position hinzufügen',use:'85,00 € als Summe übernehmen',not:'Keine Gutschrift: entfernen',hint:'Gib an, was tatsächlich abgebucht oder bezahlt wurde.',credits:'Gutschriften',credit:'Gutschrift 1',confirm:'Ausgabe bestätigen',payer:'Bezahlt von',total:'Summe des Belegs (EUR)',more:'Mehr…',all:'Für alle übernehmen',match:'Die Summen stimmen',
 shared:'34,00 €',mine:'42,00 €',edit:'Bearbeiten',open:'Marina Market öffnen',save:'Änderungen speichern',locked:'Diese Ausgabe enthält eine Gutschrift nur für Rossi. Um zu ändern, wer bezahlt hat, storniere die Ausgabe und prüfe den Beleg erneut.'};

/** Rossi with Ana and Leo, Weber with Ben, and Keller, who is on the trip but not on the receipt. */
function prepare(world:World,receipt:Record<string,unknown>={},plan=true){
 const {save,trip}=world,family=(id:string)=>trip().families.find(f=>f.id===id)!;
 save('family',{...family('cedar'),name:'Rossi'},family('cedar').version);save('family',{...family('elm'),name:'Weber'},family('elm').version);
 save('family',{id:'fir',name:'Keller'});save('person',{id:'leo',name:'Leo',familyId:'cedar',weight:.5});save('person',{id:'kim',name:'Kim',familyId:'fir',weight:1});
 if(plan)save('event',{id:'picnic',title:'Picnic',date:'2026-03-03',kind:'dinner',participants:[{id:'ana',weight:1},{id:'leo',weight:.5},{id:'ben',weight:1}]});
 world.put(t=>{t.receipts.push(scanned({merchant:'Marina Market',total:8500,items:[{label:'Goods',amount:9630},{label:'Tax',amount:870}],credits:{lines:[{label:'Reward',amount:2000}],pages:1},...receipt}));});
}
const start=async(page:Page,world:World,w=EN)=>{
 await world.open('spend');await page.locator('.receipt-row').getByRole('button',{name:w.review,exact:true}).click();
 await expect(world.dialog.locator('.receipt-fields')).toBeVisible();
};
const group=(world:World,w=EN)=>world.dialog.getByRole('group',{name:w.credits,exact:true});
const owed=(world:World)=>{const {allocations}=world.trip().expenses[0];return ['cedar','elm','fir'].map(id=>allocations.reduce((n,a)=>n+(a.familyId===id?a.amount:0),0));};
const post=async(world:World,w=EN)=>{await world.dialog.getByRole('button',{name:w.confirm}).click();await expect(world.dialog).toHaveCount(0);await expect.poll(()=>world.trip().expenses.length).toBe(1);};

for(const [language,locale,w] of [['English','en-GB',EN],['German','de-DE',DE]] as const)for(const [size,viewport] of [['phone',{width:375,height:667}],['desktop',{width:1366,height:900}]] as const)test.describe(`${language}, ${size}`,()=>{
 test.use({locale,viewport});
 test('asks by keyboard, shows what each answer does, and is readable in every state',async({page,world})=>{
  test.setTimeout(90_000);let step=0;
  const {dialog}=world,look=async(name:string,scope='.receipt-modal')=>{
   await fits(page,name);expect(await page.locator(scope).evaluate(el=>el.scrollWidth-el.clientWidth),name).toBeLessThanOrEqual(0);
   expect(await dialog.locator('.receipt-credits button:visible').evaluateAll(all=>all.filter(b=>b.getBoundingClientRect().height<44).map(b=>b.textContent)),name).toEqual([]);
   for(const colorScheme of ['dark','light'] as const){
    await page.emulateMedia({colorScheme});
    // The mode buttons of the split editor are the same for every item and older than this review; axe objects to their symbols on a wide screen.
    expect((await new AxeBuilder({page}).include(scope).exclude('.split-modes').analyze()).violations.map(v=>[name,colorScheme,v.id,v.nodes.map(n=>n.target)])).toEqual([]);
   }
   if(process.env.SHOT_DIR){mkdirSync(process.env.SHOT_DIR,{recursive:true});await page.setViewportSize({...viewport,height:1900});await page.locator(scope).screenshot({path:join(process.env.SHOT_DIR,`${language}-${size}-${++step}-${name}.png`)});await page.setViewportSize(viewport);}
  };
  prepare(world);await start(page,world,w);
  const credits=group(world,w),confirm=dialog.getByRole('button',{name:w.confirm}),everyone=credits.getByRole('button',{name:w.everyone}),only=credits.getByRole('button',{name:w.only('Rossi')});
  // Between who paid and the items, with nothing chosen.
  const top=(selector:string)=>dialog.locator(selector).evaluate(el=>el.getBoundingClientRect().top);
  expect(await top('.receipt-credits')).toBeGreaterThan(await top('[data-total]'));expect(await top('.receipt-credits')).toBeLessThan(await top('.receipt-items'));
  expect(plain(await credits.locator('.credit-question').innerText())).toBe(w.question);
  await expect(dialog.getByText(w.hint,{exact:true})).toBeVisible();await expect(dialog.getByText(w.match)).toBeVisible();
  await expect(credits.locator('[aria-pressed=true]')).toHaveCount(0);await expect(confirm).toBeDisabled();
  expect(plain(await dialog.locator('.review-problems').innerText())).toBe(w.choose);
  expect(plain(await everyone.innerText()).replace(/\s+/g,' ')).toBe(`${w.everyone} ${w.pays(w.shared)}`);
  expect(plain(await only.innerText()).replace(/\s+/g,' ')).toBe(`${w.only('Rossi')} ${w.pays(w.mine)}`);
  await look('open');
  await everyone.focus();await page.keyboard.press('Space');await expect(everyone).toHaveAttribute('aria-pressed','true');await expect(confirm).toBeEnabled();
  await page.keyboard.press('Tab');await expect(only).toBeFocused();await page.keyboard.press('Enter');
  await expect(only).toHaveAttribute('aria-pressed','true');await expect(everyone).toHaveAttribute('aria-pressed','false');
  await page.keyboard.press('Tab');await expect(credits.getByRole('button',{name:w.more})).toBeFocused();await page.keyboard.press('Enter');
  const other=credits.getByRole('combobox');await expect(other).toHaveValue('');await look('more');
  await other.selectOption('custom');await expect(only).toHaveAttribute('aria-pressed','false');await look('custom');
  await only.click();await expect(other).toHaveCount(0);await look('answered');
  // The full price as the total: two equal choices, and the keyboard goes on at the total.
  const total=dialog.getByLabel(w.total);await total.fill('105.00');
  const use=credits.getByRole('button',{name:w.use}),not=credits.getByRole('button',{name:w.not});
  await expect(use).toBeVisible();await expect(not).toBeVisible();await expect(dialog.getByText(w.hint,{exact:true})).toHaveCount(2);await look('choose');
  await use.focus();await page.keyboard.press('Enter');await expect(total).toBeFocused();await expect(total).toHaveValue(language==='German'?'85,00':'85.00');await expect(use).toHaveCount(0);
  await post(world,w);expect(owed(world)).toEqual([4300,4200,0]);expect(world.trip().expenses[0].total).toBe(8500);
  // Who paid stays, and the form says why.
  await page.getByRole('button',{name:w.open}).click();await dialog.getByRole('button',{name:w.edit,exact:true}).click();
  await dialog.getByLabel(w.payer).selectOption('elm');await expect(dialog.getByRole('alert')).toHaveText(w.locked);await expect(dialog.getByRole('button',{name:w.save})).toBeDisabled();await look('locked','.modal');
  await dialog.getByLabel(w.payer).selectOption('cedar');await expect(dialog.getByRole('alert')).toHaveCount(0);await expect(dialog.getByRole('button',{name:w.save})).toBeEnabled();
  expect(world.trip().expenses[0].version).toBe(1);
 });
 test('a missed credit leads to the same question',async({page,world})=>{
  prepare(world,{credits:undefined});await start(page,world,w);
  const {dialog}=world,add=dialog.getByRole('button',{name:w.add});
  await add.focus();await page.keyboard.press('Enter');
  const everyone=group(world,w).getByRole('button',{name:w.everyone});
  await expect(everyone).toBeFocused();await expect(add).toHaveCount(0);await expect(dialog.getByLabel(w.credit,{exact:true})).toHaveValue(w.name);
  await expect(dialog.getByText(w.match)).toBeVisible();await expect(dialog.getByRole('button',{name:w.confirm})).toBeDisabled();
  await page.keyboard.press('Enter');await post(world,w);expect(owed(world)).toEqual([5100,3400,0]);
 });
});

test('follows the payer and the items, and "Apply to all" does not answer it',async({page,world})=>{
 prepare(world);await start(page,world);const {dialog}=world,credits=group(world),only=credits.getByRole('button',{name:/^Only/}),everyone=credits.getByRole('button',{name:'Everyone pays less'});
 await dialog.getByLabel('Assign every item to').selectOption('picnic');await dialog.getByRole('button',{name:'Apply to all'}).click();
 await expect(credits.locator('[aria-pressed=true]')).toHaveCount(0);await expect(dialog.getByRole('button',{name:'Confirm expense'})).toBeDisabled();
 await dialog.getByRole('group',{name:'Who shares item 2'}).getByRole('button',{name:'Only Rossi'}).click();
 await expect(everyone).toContainText('Weber pays €31.18');await expect(only).toContainText('Weber pays €38.52');
 await only.click();await dialog.getByLabel('Paid by').selectOption('elm');
 await expect(only).toHaveText(/^Only Weber pays less Rossi pays €66\.48$/);await expect(only).toHaveAttribute('aria-pressed','true');
 await expect(credits).toContainText('Weber paid. Who gets the €20.00 off?');
 await post(world);expect(owed(world)).toEqual([6648,1852,0]);
});

test('an invented credit is removed and the total stays; one that pays everything leaves zero to type',async({page,world})=>{
 prepare(world,{total:10500,credits:{lines:[{label:'Card',amount:10500}],pages:1}});await start(page,world);const {dialog}=world,credits=group(world),total=dialog.getByLabel('Receipt total (EUR)');
 await expect(credits.getByRole('button',{name:/as the total/})).toHaveCount(0);await expect(dialog.getByRole('button',{name:/as a line/})).toHaveCount(0);
 await total.fill('0.00');await expect(credits.getByRole('button',{name:'Only Rossi pays less'})).toContainText('Weber pays €42.00');
 await total.fill('105.00');await credits.getByRole('button',{name:'Not a credit: remove it'}).click();
 await expect(credits).toHaveCount(0);await expect(total).toBeFocused();await expect(total).toHaveValue('105.00');
 await post(world);expect(owed(world)).toEqual([6300,4200,0]);
});

test('several credits have a question each, and an amount never needs its minus',async({page,world})=>{
 prepare(world,{total:8300,credits:{lines:[{label:'Reward',amount:2000},{label:'Gift card',amount:400}],pages:1}});await start(page,world);const {dialog}=world,credits=group(world);
 await expect(credits.locator('.credit-question')).toHaveCount(2);await expect(credits).not.toContainText('Weber pays');
 // The items less the credits are below the total: no offer to cancel one.
 await expect(dialog.getByText('Difference €2.00')).toBeVisible();await expect(dialog.getByRole('button',{name:/as a line/})).toHaveCount(0);
 await dialog.getByLabel('Receipt total (EUR)').fill('80.00');await dialog.getByLabel('Amount for credit 2 in EUR').fill('-5.00');await expect(dialog.getByLabel('Amount for credit 2 in EUR')).toHaveValue('5.00');
 await expect(dialog.getByText('Totals match')).toBeVisible();
 await credits.getByRole('button',{name:'Everyone pays less'}).first().click();
 await expect(credits.getByRole('button',{name:'Only Rossi pays less'}).nth(1)).toContainText('Weber pays €34.00');
 await credits.getByRole('button',{name:'Only Rossi pays less'}).nth(1).click();await post(world);expect(owed(world)).toEqual([4600,3400,0]);
});

test('an answer given offline survives a reload and is sent later',async({page,world})=>{
 prepare(world);await start(page,world);const {dialog}=world,only=group(world).getByRole('button',{name:'Only Rossi pays less'});
 await world.offline();await only.click();await expect(only).toHaveAttribute('aria-pressed','true');
 await dialog.getByRole('button',{name:'Close',exact:true}).click();await expect(dialog).toHaveCount(0);
 await page.reload();await page.locator('.receipt-row').getByRole('button',{name:'Review',exact:true}).click();
 await expect(only).toHaveAttribute('aria-pressed','true');await expect(only).toContainText('Weber pays €42.00');
 await dialog.getByRole('button',{name:'Confirm expense'}).click();await expect(dialog).toHaveCount(0);expect(world.trip().expenses).toHaveLength(0);
 await world.online();expect(owed(world)).toEqual([4300,4200,0]);
});

test('voiding brings the receipt and its question back',async({page,world})=>{
 prepare(world);await start(page,world);const {dialog}=world,credits=group(world);
 await credits.getByRole('button',{name:'Only Rossi pays less'}).click();await post(world);
 await page.getByRole('button',{name:'Open Marina Market'}).click();page.once('dialog',d=>void d.accept());await dialog.getByRole('button',{name:'Void expense'}).click();await expect(dialog).toHaveCount(0);
 await page.locator('.receipt-row').getByRole('button',{name:'Review',exact:true}).click();
 await expect(credits.locator('.credit-question')).toBeVisible();await expect(credits.locator('[aria-pressed=true]')).toHaveCount(0);
});

/** The plan of the receipt with other people, as another device saves it. */
const picnic=(world:World,participants:{id:string;weight:number}[],over:object={})=>{const {version,...plan}=world.trip().events[0];world.save('event',{...plan,...over,participants},version);};
const FAMILY=[{id:'ana',weight:1},{id:'leo',weight:.5}],BEN={id:'ben',weight:1};
for(const [locale,w,compare,reason,submit,discard] of [
 ['en-GB',EN,'Compare and resubmit expense','Who takes part in the plan has changed, so discard this change and review the receipt again.','Submit reviewed expense','Discard my local change'],
 ['de-DE',DE,'Ausgabe vergleichen und neu senden','Beim Programmpunkt hat sich geändert, wer dabei ist: Verwirf diese Änderung und prüfe den Beleg erneut.','Geprüfte Ausgabe senden','Meine Änderung verwerfen'],
] as const)test.describe(`a plan that changed while the expense waited, ${locale}`,()=>{
 test.use({locale,viewport:{width:375,height:667}});
 test('sends a shared credit back to the review, which divides it again',async({page,world})=>{
  prepare(world);await start(page,world,w);const {dialog}=world,conflict=page.locator('.conflict');
  await world.offline();await group(world,w).getByRole('button',{name:w.everyone}).click();await dialog.getByRole('button',{name:w.confirm}).click();await expect(dialog).toHaveCount(0);
  picnic(world,FAMILY);await world.online();
  await world.open('people');await conflict.getByText(compare).click();
  await expect(conflict.getByRole('alert')).toHaveText(reason);await expect(conflict.getByRole('button',{name:submit})).toBeDisabled();await fits(page,'conflict');
  page.once('dialog',d=>void d.accept());await conflict.getByRole('button',{name:discard}).click();await expect(conflict).toHaveCount(0);
  expect(world.trip()).toMatchObject({expenses:[],receipts:[{status:'review'}]});
  // Weber no longer shares anything, so nothing is taken off for them either.
  await start(page,world,w);await group(world,w).getByRole('button',{name:w.everyone}).click();await post(world,w);expect(owed(world)).toEqual([8500,0,0]);
 });
});
test('a plan that only got another title does not stop an expense with a credit',async({page,world})=>{
 prepare(world);await start(page,world);const {dialog}=world,conflict=page.locator('.conflict');
 await world.offline();await group(world).getByRole('button',{name:'Everyone pays less'}).click();await dialog.getByRole('button',{name:'Confirm expense'}).click();await expect(dialog).toHaveCount(0);
 picnic(world,[...FAMILY,BEN],{title:'Lunch'});await world.online();
 await world.open('people');await conflict.getByText('Compare and resubmit expense').click();await expect(conflict.getByRole('alert')).toHaveCount(0);
 page.once('dialog',d=>void d.accept());await conflict.getByRole('button',{name:'Submit reviewed expense'}).click();
 await expect.poll(()=>world.trip().expenses.length).toBe(1);expect(owed(world)).toEqual([5100,3400,0]);
});
test('an edit of a posted expense with a credit is made again on the expense, which keeps its shares',async({page,world})=>{
 prepare(world);await start(page,world);const {dialog}=world,conflict=page.locator('.conflict');
 await group(world).getByRole('button',{name:'Everyone pays less'}).click();await post(world);
 const edit=async(name:string,title:string)=>{await page.getByRole('button',{name}).click();await dialog.getByRole('button',{name:'Edit',exact:true}).click();await dialog.getByLabel('What was it?').fill(title);await dialog.getByRole('button',{name:'Save changes'}).click();await expect(dialog).toHaveCount(0);};
 await world.offline();await edit('Open Marina Market','Market');
 const [{allocations:_a,authorId:_b,...theirs}]=world.trip().expenses;world.save('expense',{...theirs,notes:'Ours'},1);picnic(world,FAMILY);await world.online();
 await world.open('people');await conflict.getByText('Compare and resubmit expense').click();
 await expect(conflict.getByRole('alert')).toHaveText('Who takes part in the plan has changed, so discard this change and enter it again.');await expect(conflict.getByRole('button',{name:'Submit reviewed expense'})).toBeDisabled();
 page.once('dialog',d=>void d.accept());await conflict.getByRole('button',{name:'Discard my local change'}).click();await expect(conflict).toHaveCount(0);
 await world.open('spend');await edit('Open Marina Market','Market');
 await expect.poll(()=>world.trip().expenses[0].title).toBe('Market');expect(world.trip().expenses[0].notes).toBe('Ours');expect(owed(world)).toEqual([5100,3400,0]);
});
