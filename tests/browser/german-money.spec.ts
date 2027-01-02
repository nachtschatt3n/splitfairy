import {expect,test,type Page} from '@playwright/test';
import {allocateExpense} from '../../packages/domain/src/accounting.js';

// Spending, a receipt, repayments and the statement in German, on the narrowest phone we support.
test.use({locale:'de-DE',viewport:{width:375,height:760}});
const plain=(text:string)=>text.replace(/[\u00a0\u202f]/g,' ');
async function mount(page:Page,tab:string,over:Record<string,unknown>={}){
 const writes:any[]=[];
 const trip:any={id:'trip',name:'Herbstreise',start:'2026-10-01',end:'2026-10-08',version:1,archived:false,currency:'EUR',foreignRate:.9375,
  families:[{id:'cedar',name:'Zeder',version:1},{id:'birch',name:'Birke',version:1}],
  people:[{id:'alex',name:'Alex',familyId:'cedar',weight:1,version:1},{id:'sam',name:'Sam',familyId:'cedar',weight:.5,version:1},{id:'robin',name:'Robin',familyId:'birch',weight:1,version:1}],
  events:[],shopping:[],activity:[],expenses:[],payments:[],receipts:[],...structuredClone(over)};
 await page.route('**/api/v1/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path.endsWith('/me'))return route.fulfill({json:{id:'user',name:'Organizer',email:'organizer@example.invalid',admin:true}});
  if(path.endsWith('/trips'))return route.fulfill({json:[trip]});
  if(path.endsWith('/events'))return route.fulfill({contentType:'text/event-stream',body:''});
  if(path.endsWith('/revisions'))return route.fulfill({json:[{expense:{...trip.expenses[0],version:1},changedAt:'2026-10-03T10:00:00Z',changedBy:'Former member'}]});
  if(path.endsWith('/commands')){
   const {entity,value}=route.request().postDataJSON(),rows=entity==='payment'?trip.payments:trip.expenses,at=rows.findIndex((x:any)=>x.id===value.id);writes.push(value);
   const saved={...value,authorId:'user',version:value.version+1,...(entity==='expense'?{allocations:allocateExpense({total:value.total,payers:value.payers,splits:value.lines.flatMap((l:any)=>l.splits)},trip.people)}:{})};
   if(at<0)rows.push(saved);else rows[at]=saved;
   for(const id of value.receiptIds??[])trip.receipts.find((r:any)=>r.id===id).status='posted';trip.version++;
  }
  if(path.endsWith('/trip')||path.endsWith('/commands'))return route.fulfill({json:{trip,role:'organizer',members:[]}});
  await route.fulfill({json:{}});
 });
 await page.goto(`/trips/trip/${tab}`);
 return {trip,writes,dialog:page.getByRole('dialog')};
}
/** Nothing is wider than the screen, and no button cuts its words off. The choices of a receipt's item shorten long names on purpose. */
const fits=async(page:Page,where:string)=>expect(await page.evaluate(()=>{
 const wide=[...document.querySelectorAll<HTMLElement>('main button,main label,main p,[role=dialog] button,[role=dialog] label,[role=dialog] p,[role=dialog] legend')].filter(el=>{
  const box=el.getBoundingClientRect();if(!box.width||el.closest('.filter-chips'))return false;
  return box.right>innerWidth+1||box.left<-1||el.matches('button:not(.receipt-target button)')&&el.scrollWidth>el.clientWidth+1;
 }).map(el=>el.innerText.slice(0,60));
 return document.documentElement.scrollWidth>innerWidth?[...wide,'page']:wide;
}),where).toEqual([]);

test('an expense is added, split, edited and voided in German',async({page})=>{
 const {writes,dialog}=await mount(page,'spend');
 await expect(page.getByRole('heading',{name:'Noch keine Ausgaben'})).toBeVisible();await fits(page,'empty list');
 await page.getByRole('button',{name:'Ausgabe hinzufügen'}).first().click();
 await dialog.getByLabel('Betrag in EUR').fill('1.234,56');
 await dialog.getByLabel('Wofür war das?').fill('Markt');
 await expect(dialog.getByText(/2 Familien · je 617,28/)).toBeVisible();
 await dialog.getByText('Mehrere Zahler oder eine Erstattung').click();await dialog.getByLabel('Mehrere Familien haben bezahlt').check();
 await dialog.getByRole('button',{name:'Anders aufteilen'}).click();
 for(const mode of ['Gleichmäßig','Genaue Beträge','Prozente','Anteile','Anpassungen','Nach Familie']){await dialog.getByRole('button',{name:mode,exact:true}).click();await fits(page,mode);}
 await dialog.getByRole('button',{name:'Ausgabe speichern'}).click();
 await expect(dialog.getByRole('alert')).toContainText('Die bezahlten Beträge müssen zusammen 1.234,56');
 await dialog.getByLabel('Mehrere Familien haben bezahlt').uncheck();await dialog.getByRole('button',{name:'Ausgabe speichern'}).click();
 await expect(dialog).toHaveCount(0);expect(writes[0]).toMatchObject({title:'Markt',total:123456,category:'food'});
 await expect(page.getByRole('button',{name:'Markt öffnen'})).toContainText('Zeder hat bezahlt · gleichmäßig nach Familie · 2 Familien');await fits(page,'list');

 await page.getByRole('button',{name:'Markt öffnen'}).click();await fits(page,'expense');
 await dialog.getByRole('button',{name:'Bearbeiten',exact:true}).click();
 await dialog.getByLabel('Betrag in EUR').fill('100');
 await expect(dialog.getByRole('region',{name:'Das ändert sich'})).toContainText('Summe 1.234,56');await fits(page,'edit');
 await dialog.getByRole('button',{name:'Beiträge bearbeiten'}).click();await fits(page,'contributions');
 await dialog.getByRole('button',{name:'Änderungen speichern'}).click();await expect(dialog).toHaveCount(0);expect(writes[1]).toMatchObject({total:10000});

 await page.getByRole('button',{name:'Markt öffnen'}).click();
 await dialog.getByRole('button',{name:'Verlauf anzeigen'}).click();await dialog.getByText(/^Version 1 · eingetragen/).click();
 await expect(dialog.getByText(/^Ersetzt von Ehemaliges Mitglied am 3\.10\.2026/)).toBeVisible();await fits(page,'history');
 let asked='';page.once('dialog',d=>{asked=d.message();void d.accept();});
 await dialog.getByRole('button',{name:'Ausgabe stornieren'}).click();await expect(dialog).toHaveCount(0);
 expect(asked).toMatch(/^Markt stornieren\?/);expect(writes[2]).toMatchObject({status:'void'});
 await expect(page.getByRole('button',{name:'Stornierte Ausgaben anzeigen (1)'})).toBeVisible();
});

const RECEIPT={id:'r1',status:'review',merchant:'',date:'2026-10-03',currency:'USD',total:2161,error:null,version:3,authorId:'user',items:[{label:'Burger',amount:1850},{label:'Soda',amount:333},{label:'Coupon',amount:-200}]};
test('a dollar receipt is checked in German, and proposed names are stored in German',async({page})=>{
 const {writes,dialog}=await mount(page,'spend',{receipts:[RECEIPT,{...RECEIPT,id:'r2',status:'failed'},{...RECEIPT,id:'r3',status:'queued'}]});
 await fits(page,'inbox');await page.getByRole('button',{name:'Fotos zusammenfügen'}).click();await fits(page,'combining');await page.getByRole('button',{name:'Abbrechen'}).click();
 await page.getByRole('button',{name:'Prüfen',exact:true}).click();
 await expect(dialog.getByRole('heading',{name:'Beleg prüfen'})).toBeVisible();await expect(dialog.getByLabel('Name')).toHaveValue('Beleg');
 await expect(dialog.getByText('Differenz 1,78')).toBeVisible();await fits(page,'receipt');
 await dialog.getByRole('button',{name:'Verkaufssteuer hinzufügen'}).click();await dialog.getByLabel('Betrag für Position 4 in USD').fill('1,78');
 await expect(dialog.getByText('Die Summen stimmen')).toBeVisible();await expect(dialog.getByRole('button',{name:'Ausgabe bestätigen'})).toBeEnabled();
 // A custom split is not finished yet; what is missing follows the language while the receipt is open.
 await dialog.getByRole('group',{name:'Wer teilt Position 2'}).getByRole('button',{name:'Mehr…'}).click();await dialog.getByLabel('Position 2 zuordnen').selectOption('custom');
 await dialog.locator('.receipt-item-split').getByRole('button',{name:'Gleichmäßig',exact:true}).click();await dialog.getByRole('button',{name:'Niemand',exact:true}).first().click();
 const missing=dialog.locator('.review-problems');await expect(missing).toHaveText('Soda: Wähle mindestens eine Person.');await fits(page,'custom split');
 const speak=(language:string)=>page.evaluate(async language=>{const path='/apps/web/src/language.ts';(await import(path)).setLanguage(language);},language);
 await speak('en');await expect(missing).toHaveText('Soda: Choose at least one person.');await speak('de');await expect(missing).toHaveText('Soda: Wähle mindestens eine Person.');
 await dialog.getByRole('button',{name:'Alle',exact:true}).last().click();await dialog.getByLabel('Position 2 zuordnen').selectOption('family:cedar');
 await expect(dialog.getByRole('button',{name:'Ausgabe bestätigen'})).toBeEnabled();await dialog.getByRole('button',{name:'Ausgabe bestätigen'}).click();
 await expect(dialog).toHaveCount(0);
 expect(writes[0]).toMatchObject({title:'Beleg',total:2026,entryCurrency:'USD',entryTotal:2161,entryRate:.9375,lines:[{label:'Burger'},{label:'Soda'},{label:'Coupon'},{label:'Verkaufssteuer'}]});
});

test('a closed trip refuses the currency once, without asking for a rate',async({page})=>{
 const {dialog}=await mount(page,'spend',{foreignRate:null,receipts:[RECEIPT]});
 await page.getByRole('button',{name:'Prüfen',exact:true}).click();
 await expect(dialog.locator('.review-problems')).toContainText('Diese Reise nimmt keine Beträge in USD an');await expect(dialog.locator('.review-problems')).not.toContainText('Gib den Kurs');
});

test('repayments and the printed statement are German',async({page})=>{
 const {writes,dialog}=await mount(page,'settle',{payments:[{id:'p',from:'birch',to:'cedar',amount:123456,date:'2026-10-03',authorId:'user',version:1}]});
 await fits(page,'balances');
 await page.getByRole('button',{name:'Rückzahlung von Birke an Zeder bearbeiten'}).click();await fits(page,'repayment');
 await dialog.getByLabel('Betrag in EUR').fill('1.000,50');await dialog.getByRole('button',{name:'Änderungen speichern'}).click();await expect(dialog).toHaveCount(0);expect(writes[0]).toMatchObject({amount:100050});
 const reports=page.getByRole('region',{name:'Abrechnungen',exact:true}),sheet=page.locator('.family-statement-print');
 await reports.getByLabel('Familienabrechnung').selectOption('birch');await fits(page,'reports');
 await page.emulateMedia({media:'print'});
 await expect(sheet.getByRole('heading')).toHaveText('Birke · Familienabrechnung');
 expect(plain(await sheet.innerText())).toContain('Bekommt 1.000,50 €');await expect(sheet.getByRole('cell',{name:'Rückzahlung an Zeder'})).toBeVisible();
 await expect(sheet.getByRole('columnheader')).toHaveText(['Datum','Eintrag','Bezahlt','Anteil','Zurückgezahlt','Erhalten','Saldo']);
});
