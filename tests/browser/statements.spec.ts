import {readFile} from 'node:fs/promises';
import {expect,test,type Page} from '@playwright/test';
import {allocateExpense} from '../../packages/domain/src/accounting.js';
import {csvTotals,ledger,ledgerBalances,ledgerCsv,ledgerFile,ledgerShown} from '../support/statement-ledger.js';

const allocated=(expense:typeof ledger.expenses[number])=>({...expense,authorId:'user',version:1,
 allocations:allocateExpense({total:expense.total,payers:expense.payers,splits:expense.lines.flatMap(line=>line.splits)},ledger.people)});
async function mount(page:Page,{role='organizer',...over}:Record<string,unknown>={}){
 const trip:any={...ledger,id:'trip',version:1,archived:false,currency:'EUR',events:[],shopping:[],receipts:[],activity:[],
  families:ledger.families.map(family=>({...family,version:1})),people:ledger.people.map(person=>({...person,version:1})),
  expenses:ledger.expenses.map(expense=>({...allocated(expense),status:expense.id===ledger.voided?'void':'posted'})),
  payments:ledger.payments.map(payment=>({...payment,authorId:'user',version:1})),...over};
 await page.route('**/api/v1/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path.endsWith('/me'))return route.fulfill({json:{id:'user',name:'Organizer',email:'organizer@example.invalid',admin:true}});
  if(path.endsWith('/trips'))return route.fulfill({json:[trip]});
  if(path.endsWith('/trip'))return route.fulfill({json:{trip,role,members:[]}});
  if(path.endsWith('/events'))return route.fulfill({contentType:'text/event-stream',body:''});
  await route.fulfill({json:{}});
 });
 await page.addInitScript(()=>{(window as any).prints=0;window.print=()=>{(window as any).prints++;};});
 await page.goto('/trips/trip/settle');
 return {trip,reports:page.getByRole('region',{name:'Financial reports'}),sheet:page.locator('.family-statement-print')};
}
/** A4 with Chromium's default margins of 0.4in: the width the printed page really has. */
const A4={width:718,height:1047};

test('the CSV download holds the exact ledger and adds up to the balances on screen',async({page})=>{
 const {reports}=await mount(page);
 const shown=page.locator('.balance-row');
 await expect(shown).toHaveCount(ledgerShown.length);
 for(const [index,[name,direction,amount]] of ledgerShown.entries()){
  await expect(shown.nth(index).locator('strong')).toHaveText(name);
  await expect(shown.nth(index).locator('small')).toHaveText(direction);
  await expect(shown.nth(index).locator('b')).toHaveText(amount);
 }
 const [download]=await Promise.all([page.waitForEvent('download'),reports.getByRole('button',{name:'Download trip ledger CSV'}).click()]);
 expect(download.suggestedFilename()).toBe(ledgerFile);
 const text=await readFile(await download.path(),'utf8');
 expect(text).toBe(ledgerCsv);
 expect(csvTotals(text)).toEqual(ledgerBalances);
});

test('printing shows only the chosen family statement, with its balance',async({page})=>{
 const {reports,sheet}=await mount(page);
 await expect(sheet).toBeHidden();
 await reports.getByLabel('Family statement').selectOption('fir');
 await reports.getByRole('button',{name:'Print family statement'}).click();
 expect(await page.evaluate(()=>(window as any).prints)).toBe(1);
 await page.setViewportSize(A4);
 await page.emulateMedia({media:'print'});
 await expect(sheet).toBeVisible();
 await expect(page.locator('#root')).toBeHidden();
 await expect(sheet.getByRole('heading')).toHaveText('-Fir and Oak · Family statement');
 await expect(sheet.locator('strong')).toHaveText('Owes €40.50');
 const rows=await sheet.locator('tr').evaluateAll(found=>found.map(row=>[...(row as HTMLTableRowElement).cells].map(cell=>cell.innerText)));
 expect(rows).toEqual([
  ['Date','Entry','Paid','Share','Repaid','Received','Net'],
  ['Thu 02.07.26','Villa, "Sea view" second line','€0.00','€25.00','€0.00','€0.00','-€25.00'],
  ['Fri 03.07.26','+Boat tickets','€0.00','€33.00','€0.00','€0.00','-€33.00'],
  ['Sat 04.07.26','-Deposit back','€0.00','-€2.50','€0.00','€0.00','€2.50'],
  ['Mon 06.07.26','Repayment to +Elm','€0.00','€0.00','€15.00','€0.00','€15.00'],
 ]);
 await page.emulateMedia({media:'screen'});
 await expect(sheet).toBeHidden();
 await expect(page.locator('#root')).toBeVisible();
});

test.describe('in German',()=>{
 test.use({locale:'de-DE'});
 test('the printed statement has no English left but what people typed',async({page})=>{
  await mount(page);const sheet=page.locator('.family-statement-print'),reports=page.getByRole('region',{name:'Abrechnungen',exact:true}),plain=(text:string)=>text.replace(/[\u00a0\u202f]/g,' ');
  await reports.getByLabel('Familienabrechnung').selectOption('fir');await reports.getByRole('button',{name:'Familienabrechnung drucken'}).click();
  expect(await page.evaluate(()=>(window as any).prints)).toBe(1);
  await page.setViewportSize(A4);await page.emulateMedia({media:'print'});await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('heading')).toHaveText('-Fir and Oak · Familienabrechnung');
  expect(plain(await sheet.locator('strong').innerText())).toBe('Schuldet 40,50 €');
  const rows=await sheet.locator('tr').evaluateAll(found=>found.map(row=>[...(row as HTMLTableRowElement).cells].map(cell=>cell.innerText)));
  expect(rows.map(row=>row.map(plain))).toEqual([
   ['Datum','Eintrag','Bezahlt','Anteil','Zurückgezahlt','Erhalten','Saldo'],
   ['Do 02.07.26','Villa, "Sea view" second line','0,00 €','25,00 €','0,00 €','0,00 €','-25,00 €'],
   ['Fr 03.07.26','+Boat tickets','0,00 €','33,00 €','0,00 €','0,00 €','-33,00 €'],
   ['Sa 04.07.26','-Deposit back','0,00 €','-2,50 €','0,00 €','0,00 €','2,50 €'],
   ['Mo 06.07.26','Rückzahlung an +Elm','0,00 €','0,00 €','15,00 €','0,00 €','15,00 €'],
  ]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBe(0);
 });
});

test('a long statement stays inside the paper and runs over several pages in dark ink',async({page})=>{
 test.setTimeout(60_000);
 const base=allocated(ledger.expenses[0]);
 const expenses=Array.from({length:90},(_,index)=>({...base,id:`e${String(index).padStart(3,'0')}`,title:index?`Groceries ${index}`:'x'.repeat(160)}));
 // The largest entry the ledger accepts, refunded, has the widest amounts.
 expenses.push({...allocated({...ledger.expenses[2],total:-100_000_000,payers:[{familyId:'cedar',amount:-100_000_000}],
  lines:ledger.expenses[2].lines.map(line=>({...line,amount:-100_000_000,splits:line.splits.map(split=>({...split,amount:-100_000_000}))}))}),id:'widest'});
 await page.emulateMedia({colorScheme:'dark'});
 const {sheet}=await mount(page,{expenses,payments:[],families:ledger.families.map((family,index)=>({...family,name:index?family.name:'W'.repeat(80),version:1}))});
 await expect(sheet).toHaveCount(1);
 await page.setViewportSize(A4);
 await page.emulateMedia({media:'print',colorScheme:'dark'});
 await expect(sheet).toBeVisible();
 const layout=await sheet.evaluate(element=>({
  overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
  right:Math.max(...[...element.querySelectorAll('td,th,h1,p')].map(cell=>cell.getBoundingClientRect().right)),
  inks:[...new Set([element,...element.querySelectorAll('*:not(style)')].map(node=>getComputedStyle(node).color))],
  header:getComputedStyle(element.querySelector('thead')!).display,
  split:getComputedStyle(element.querySelector('tbody tr')!).breakInside,
 }));
 expect(layout.overflow).toBe(0);
 expect(layout.right).toBeLessThanOrEqual(A4.width);
 expect(layout).toMatchObject({inks:['rgb(0, 0, 0)'],header:'table-header-group',split:'avoid'});
 const pdf=await page.pdf({format:'A4'});
 expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)!.length).toBeGreaterThan(1);
});

test('reports are withheld while the ledger is incomplete or cannot be reconciled',async({page})=>{
 const {trip,reports,sheet}=await mount(page);
 await expect(reports).toBeVisible();
 const balances=page.getByRole('heading',{name:'Family balances'});
 trip.expenses[0].status='draft';trip.version++;
 await page.reload();
 await expect(balances).toBeVisible();
 await expect(reports).toHaveCount(0);await expect(sheet).toHaveCount(0);
 trip.expenses[0].status='posted';trip.expenses[0].allocations=[];trip.version++;
 await page.reload();
 await expect(page.getByText('Balances can’t be calculated right now')).toBeVisible();
 await expect(reports).toHaveCount(0);await expect(sheet).toHaveCount(0);
});
