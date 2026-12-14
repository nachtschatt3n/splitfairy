import {test,expect,type Page} from '@playwright/test';
import {allocateExpense} from '../../packages/domain/src/accounting.js';
// A stateful fake API: commands are applied like the server does, so the UI round-trips real trip data.
function fakeApi(){
 const user={id:'u',name:'Andrea Rossi',email:'andrea@example.com',admin:true};
 const trip:any={id:'t',name:'Summer in Liguria',start:'2026-10-01',end:'2026-10-05',version:5,archived:false,
  families:[{id:'A',name:'Rossi',version:1},{id:'B',name:'Weber',version:1}],
  people:[{id:'a1',name:'Andrea',familyId:'A',weight:1,version:1},{id:'a2',name:'Luca',familyId:'A',weight:.5,version:1},{id:'b1',name:'Ben',familyId:'B',weight:1,version:1},{id:'b2',name:'Mia',familyId:'B',weight:1,version:1}],
  events:[{id:'dinner',title:'Pasta night',date:'2026-10-02',kind:'dinner',owner:'Ben',notes:'',participants:[{id:'a1',weight:1},{id:'b1',weight:1},{id:'b2',weight:1}],version:2}],
  shopping:[{id:'s1',text:'Basil',eventId:'dinner',done:false,version:1}],expenses:[],payments:[],activity:[],
  receipts:[{id:'r1',status:'review',merchant:'Coop',date:'2026-10-02',total:1547,items:[{label:'Spaghetti',amount:129},{label:'Passata',amount:99},{label:'Parmigiano',amount:449},{label:'Sunscreen',amount:895},{label:'Deposit',amount:-25}],error:null,version:2,authorId:'u'}]};
 return {user,trip};
}
async function mount(page:Page,options:{trusted?:boolean;manual?:boolean;viewer?:boolean;archived?:boolean;released?:boolean;invalid?:boolean;lostResponse?:unknown[]}={}){
 const {user,trip}=fakeApi();
 if(options.invalid)Object.assign(trip.receipts[0],{total:100_000_001,date:'2026-02-31'});
 if(options.archived)trip.archived=true;
 if(options.released)trip.expenses.push({id:'old',title:'Voided shop',status:'void',receiptIds:['r1'],
  category:'food',total:1547,date:'2026-10-02',lines:[],payers:[],allocations:[],version:2,authorId:'u'});
 if(options.manual){
  trip.currency='USD';
  Object.assign(trip.receipts[0],{status:'failed',merchant:'',items:[],total:null});
 }
 await page.route('**/api/v1/**',async route=>{
  const url=new URL(route.request().url()),path=url.pathname,method=route.request().method();
  let data:any={ok:true};
  if(path.endsWith('/me'))data=user;
  else if(path.endsWith('/trips')&&method==='GET')data=trip.revoked?[]:[{id:trip.id,name:trip.name,start:trip.start,end:trip.end,archived:false}];
  else if(path.endsWith('/trips/t')){
   if(trip.revoked)return route.fulfill({status:403,json:{error:'Access denied',code:'TRIP_ACCESS_DENIED'}});
   data={trip,role:options.viewer?'viewer':'organizer',members:[{email:user.email,role:'organizer'}]};
  }
  else if(path.endsWith('/receipts/r1/manual')){
   trip.receipts[0].status='review';trip.receipts[0].version++;
   data={trip,role:'organizer'};
  }
  else if(path.endsWith('/commands')){
   const command=route.request().postDataJSON();const value=command.value;
   const attempts=options.lostResponse;
   if(attempts){
    attempts.push(command);
    if(attempts.length>1&&command.mutationId===(attempts[0] as typeof command).mutationId)
     return route.fulfill({json:{trip,role:'organizer'}});
   }
   const key=({family:'families',person:'people',event:'events',shopping:'shopping',expense:'expenses',payment:'payments'} as any)[command.entity];
   const list=trip[key],index=list.findIndex((x:any)=>x.id===value.id);
   const saved={...value,version:(index<0?0:list[index].version)+1,authorId:'u'};
   if(command.entity==='expense'){saved.allocations=value.status==='void'?[]:allocateExpense({total:value.total,payers:value.payers,splits:value.lines.flatMap((l:any)=>l.splits)},trip.people);for(const id of value.receiptIds){const r=trip.receipts.find((x:any)=>x.id===id);r.status=value.status==='void'?'review':'posted';r.expenseId=value.status==='void'?undefined:value.id;}}
   if(index<0)list.push(saved);else list[index]=saved;trip.version++;
   if(attempts?.length===1)return route.abort();
   data={trip,role:'organizer'};
  }
  else if(path.includes('/receipts/')&&path.endsWith('/image')){await route.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="500"><rect width="100%" height="100%" fill="#fff"/><text x="20" y="40">COOP</text></svg>'});return;}
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
 });
 if(options.trusted!==false)await page.addInitScript(()=>{if(!localStorage.getItem('test-device-initialized')){localStorage.setItem('splitfairy-personal-device','u');localStorage.setItem('test-device-initialized','yes');}});
 await page.goto('/trips/t');
 return trip;
}
const shot=async(page:Page,name:string)=>{if(process.env.SCREENSHOT_DIR)await page.screenshot({path:`${process.env.SCREENSHOT_DIR}/${name}.png`,fullPage:!name.includes('receipt')});};
for(const viewport of [{name:'mobile',width:390,height:844},{name:'desktop',width:1366,height:900}]){
 test(`${viewport.name}: review a receipt, assign items to a meal, and settle up`,async({page})=>{
  await page.setViewportSize(viewport);
  const trip=await mount(page);
  await expect(page.getByText("Here's what's happening in Summer in Liguria.")).toBeVisible();
  await shot(page,`${viewport.name}-today`);
  await page.getByRole('button',{name:viewport.name==='mobile'?'Spend':'Expenses'}).click();
  await page.getByRole('button',{name:'Review',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await expect(dialog.getByText('Totals match')).toBeVisible();
  // Receipt date matches the only dinner, so food items start assigned to it; sunscreen is for everyone.
  await expect(dialog.getByLabel('Assign item 1')).toHaveValue('dinner');
  await dialog.getByLabel('Assign item 4').selectOption('');
  await dialog.getByLabel('Paid by').selectOption('B');
  const summary=dialog.getByLabel('Totals by meal or activity');
  await expect(summary.getByText('Pasta night')).toBeVisible();
  await expect(summary).toContainText('€6.52');
  await expect(summary).toContainText('€8.95');
  // A misread price blocks confirmation until it reconciles.
  await dialog.getByLabel('Amount for item 3').fill('4.94');
  await expect(dialog.getByRole('status')).toContainText('Difference -€0.45');
  await expect(dialog.getByRole('button',{name:'Confirm expense'})).toBeDisabled();
  await shot(page,`${viewport.name}-receipt-mismatch`);
  await dialog.getByLabel('Amount for item 3').fill('4.49');
  await expect(dialog.getByText('Totals match')).toBeVisible();
  await shot(page,`${viewport.name}-receipt-review`);
  await dialog.getByRole('button',{name:'Confirm expense'}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(()=>trip.expenses.length).toBe(1);
  expect(trip.expenses[0].lines.map((l:any)=>l.splits[0].eventId)).toEqual(['dinner','dinner','dinner',null,'dinner']);
  await expect(page.getByText('Receipt inbox')).toHaveCount(0);
  await shot(page,`${viewport.name}-expenses`);
  await page.getByRole('button',{name:viewport.name==='mobile'?'Settle':'Balances'}).click();
  // Weber paid 15.47. Each item is split separately to the cent: Andrea's dinner items 0.43+0.33+1.50-0.09=2.17, plus Andrea 2.56 and Luca 1.28 of the sunscreen = 6.01.
  await expect(page.getByText('pays Weber')).toBeVisible();
  await expect(page.locator('.transfer-row')).toContainText('€6.01');
  await shot(page,`${viewport.name}-balances`);
 });
}

for(const trusted of [true,false]){
 test(`manual USD review with tax and tip ${trusted?'persists on a personal device':'stays in memory on a shared device'}`,async({page})=>{
  const trip=await mount(page,{trusted,manual:true});
  const dialog=await fillManualLunch(page);
  expect(trip.expenses).toHaveLength(0);
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  await page.getByRole('button',{name:'Review',exact:true}).click();
  await expect(dialog.getByLabel('Name',{exact:true})).toHaveValue(trusted?'Lunch':'Receipt');
  if(trusted){
   await expect(dialog.getByLabel('Item 2',{exact:true})).toHaveValue('Sales tax');
   await expect(dialog.getByLabel('Item 3',{exact:true})).toHaveValue('Tip');
   trip.receipts[0].version++;
   await page.reload();
   await page.getByRole('button',{name:'Review',exact:true}).click();
   await expect(dialog.getByLabel('Name',{exact:true})).toHaveValue('Receipt');
  }
 });
}


test('turning off personal-device access removes receipt drafts',async({page})=>{
 await mount(page);
 await page.getByRole('button',{name:'Expenses'}).click();
 await page.getByRole('button',{name:'Review',exact:true}).click();
 const dialog=page.getByRole('dialog');
 await dialog.getByLabel('Name',{exact:true}).fill('Unsaved review');
 await dialog.getByRole('button',{name:'Close',exact:true}).click();
 await page.getByRole('button',{name:'People & settings'}).click();
 const setting=page.getByLabel('Allow offline access on this personal device');
 await setting.click();
 await expect(setting).not.toBeChecked();
 await setting.click();
 await expect(setting).toBeChecked();
 await page.getByRole('button',{name:'Expenses'}).click();
 await page.getByRole('button',{name:'Review',exact:true}).click();
 await expect(dialog.getByLabel('Name',{exact:true})).toHaveValue('Coop');
});


test('a revoked trip loses its local review drafts',async({page})=>{
 const trip=await mount(page);
 await page.getByRole('button',{name:'Expenses'}).click();
 await page.getByRole('button',{name:'Review',exact:true}).click();
 const dialog=page.getByRole('dialog');
 await dialog.getByLabel('Name',{exact:true}).fill('Unsaved review');
 await dialog.getByRole('button',{name:'Close',exact:true}).click();
 // Reopen first to establish that this draft was actually stored.
 await page.getByRole('button',{name:'Review',exact:true}).click();
 await expect(dialog.getByLabel('Name',{exact:true})).toHaveValue('Unsaved review');
 trip.revoked=true;
 await page.reload();
 await expect(page.getByRole('region',{name:'Your trips'})).toBeVisible();
 trip.revoked=false;
 await page.goto('/trips/t/spend');
 await page.getByRole('button',{name:'Review',exact:true}).click();
 await expect(dialog.getByLabel('Name',{exact:true})).toHaveValue('Coop');
});

async function fillManualLunch(page:Page){
  await page.getByRole('button',{name:'Expenses'}).click();
  await page.getByRole('button',{name:'Edit manually'}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByLabel('Name',{exact:true}).fill('Lunch');
  await dialog.getByLabel('Receipt total').fill('24.10');
  await dialog.getByRole('button',{name:'Add item',exact:true}).click();
  await dialog.getByLabel('Item 1',{exact:true}).fill('Meal');
  await dialog.getByLabel('Amount for item 1').fill('20.00');
  await dialog.getByRole('button',{name:'Add sales tax'}).click();
  await dialog.getByLabel('Amount for item 2').fill('1.10');
  await expect(dialog.getByRole('button',{name:'Confirm expense'})).toBeDisabled();
  await dialog.getByRole('button',{name:'Add tip'}).click();
  await dialog.getByLabel('Amount for item 3').fill('3.00');
  await expect(dialog.getByText('Totals match')).toBeVisible();
  return dialog;
}

test('review regression D07 keeps corrected USD tax and tip after a failed shared-device save',async({page})=>{
 const trip=await mount(page,{trusted:false,manual:true});
 const dialog=await fillManualLunch(page);
 const submissions:{mutationId:string;value:{id:string}}[]=[];
 await page.route('**/commands',route=>{
  submissions.push(route.request().postDataJSON());
  if(submissions.length===1)return route.fulfill({status:503,json:{error:'Temporarily unavailable'}});
  return route.fallback();
 });
 const confirm=dialog.getByRole('button',{name:'Confirm expense'});
 await confirm.click();
 await expect(page.getByText('Temporarily unavailable',{exact:false}).first()).toBeVisible();
 expect(trip.expenses).toHaveLength(0);
 await expect(dialog).toBeVisible();
 await expect(dialog.getByLabel('Name',{exact:true})).toHaveValue('Lunch');
 await expect(dialog.getByLabel('Amount for item 2')).toHaveValue('1.10');
 await expect(dialog.getByLabel('Amount for item 3')).toHaveValue('3.00');
 await confirm.click();
 await expect(dialog).toHaveCount(0);
 await expect.poll(()=>trip.expenses.length).toBe(1);
 expect(trip.expenses[0].total).toBe(2410);
 expect(submissions).toHaveLength(2);
 expect(submissions[1].mutationId).toBe(submissions[0].mutationId);
 expect(submissions[1].value.id).toBe(submissions[0].value.id);
});

test('review regression D11 a void releases its receipt into pending spend',async({page})=>{
 await mount(page,{trusted:false,released:true});
 await page.getByRole('button',{name:'Expenses'}).click();
 await expect(page.getByRole('region',{name:'Receipt inbox'})).toContainText('Coop');
 await expect(page.getByRole('region',{name:'Trip spending'})).toContainText('€15.47 in receipts to check');
 await expect(page.getByRole('button',{name:'Review receipt Coop'})).toBeVisible();
});

for(const mode of ['viewer','archived'] as const){
 test(`review regression A16 ${mode} cannot start a manual receipt write`,async({page})=>{
  await mount(page,{trusted:false,manual:true,[mode]:true});
  await page.getByRole('button',{name:'Expenses'}).click();
  await expect(page.getByRole('region',{name:'Receipt inbox'})).toBeVisible();
  await expect(page.getByRole('button',{name:/Edit manually|Retry scan|Dismiss receipt/}).and(page.locator(':enabled'))).toHaveCount(0);
 });
}

test('review regression E08 keyboard users can dismiss a receipt and return to Review',async({page})=>{
 await mount(page,{trusted:false});
 await page.getByRole('button',{name:'Expenses'}).click();
 const review=page.getByRole('button',{name:'Review',exact:true});
 await review.focus();
 await page.keyboard.press('Enter');
 await expect(page.getByRole('dialog')).toBeVisible();
 const dialog=page.getByRole('dialog');
 const close=dialog.getByRole('button',{name:'Close',exact:true});
 await expect(close).toBeFocused();
 await expect(dialog.getByText('Totals match')).toBeVisible();
 await page.keyboard.press('Shift+Tab');
 await expect(dialog.getByRole('button',{name:'Confirm expense'})).toBeFocused();
 await page.keyboard.press('Tab');
 await expect(close).toBeFocused();
 await page.keyboard.press('Escape');
 await expect(dialog).toHaveCount(0);
 await expect(review).toBeFocused();
});

for(const trusted of [false,true]){
 test(`review regression B19 unchanged manual retry after lost response (trusted=${trusted})`,async({page})=>{
  const attempts:unknown[]=[];
  const trip=await mount(page,{trusted,lostResponse:attempts});
  await page.getByRole('button',{name:'Expenses'}).click();
  await page.getByRole('button',{name:'Add expense'}).first().click();
  const dialog=page.getByRole('dialog');
  await dialog.getByLabel('Amount in EUR').fill('12.34');
  await dialog.getByLabel('What was it?').fill('Bus');
  const save=dialog.getByRole('button',{name:'Save expense'});
  await save.evaluate(button=>{(button as HTMLButtonElement).click();(button as HTMLButtonElement).click();});
  await expect.poll(()=>attempts.length).toBeGreaterThan(0);
  if(trusted){
   await expect(dialog).toHaveCount(0);
   await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  }else{
   await expect(dialog.getByRole('alert')).toBeVisible();
   expect(attempts).toHaveLength(1);
   await expect(dialog.getByLabel('What was it?')).toHaveValue('Bus');
   await save.click();
  }
  await expect.poll(()=>attempts.length).toBe(2);
  expect(attempts[1]).toEqual(attempts[0]);
  await expect(dialog).toHaveCount(0);
  expect(trip.expenses).toHaveLength(1);
 });
}

test('review regression A16 a role change closes receipt writes',async({page})=>{
 const options={viewer:false,trusted:false};
 const trip=await mount(page,options);
 await page.getByRole('button',{name:'Expenses'}).click();
 await page.getByRole('button',{name:'Review',exact:true}).click();
 await expect(page.getByRole('button',{name:'Confirm expense'})).toBeEnabled();
 options.viewer=true;trip.version++;
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect(page.getByRole('button',{name:/Add expense|Scan a receipt|Review/}).and(page.locator(':enabled'))).toHaveCount(0);
 expect(trip.expenses).toHaveLength(0);
});

test('review regression D07 lost confirmation and double tap keep a single posted receipt',async({page})=>{
 const attempts:unknown[]=[];
 const trip=await mount(page,{trusted:false,manual:true,lostResponse:attempts});
 const dialog=await fillManualLunch(page);
 const confirm=dialog.getByRole('button',{name:'Confirm expense'});
 await confirm.evaluate(button=>{(button as HTMLButtonElement).click();(button as HTMLButtonElement).click();});
 await expect(dialog.getByRole('alert')).toBeVisible();
 expect(attempts).toHaveLength(1);
 expect(trip.expenses).toHaveLength(1);
 await confirm.click();
 await expect(dialog).toHaveCount(0);
 expect(attempts).toHaveLength(2);
 expect(attempts[1]).toEqual(attempts[0]);
 expect(trip.expenses).toHaveLength(1);
});

test('review regression D08 correcting the date clears the suggested meal until assigned',async({page})=>{
 await mount(page,{trusted:false});
 await page.getByRole('button',{name:'Expenses'}).click();
 await page.getByRole('button',{name:'Review',exact:true}).click();
 const dialog=page.getByRole('dialog');
 await dialog.getByLabel('Date',{exact:true}).fill('2026-10-04');
 const confirm=dialog.getByRole('button',{name:'Confirm expense'});
 await expect(confirm).toBeDisabled();
 await dialog.getByRole('button',{name:'Apply to all'}).click();
 await expect(confirm).toBeEnabled();
});

test('review regression E08 landscape choices and scanner remain usable on either side of 741px',async({page})=>{
 await mount(page,{trusted:false});
 await page.setViewportSize({width:741,height:390});
 await page.getByRole('button',{name:'Add new'}).click();
 const dialog=page.getByRole('dialog');
 for(const width of [740,741,844]){
  await page.setViewportSize({width,height:390});
  expect(await dialog.locator('.choice-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(2);
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 }
 await dialog.getByRole('button',{name:/Scan a receipt/}).click();
 await dialog.getByLabel('Choose receipt photos or files').setInputFiles({name:'example.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"/>')});
 const button=dialog.getByRole('button',{name:'Remove receipt 1'});
 await expect(button).toHaveCSS('width','44px');
 await expect(button).toHaveCSS('height','44px');
 const preview=await dialog.getByRole('img',{name:'Receipt 1'}).getAttribute('src');
 await page.keyboard.press('Escape');
 await expect(dialog).toHaveCount(0);
 await expect.poll(()=>page.evaluate(async url=>fetch(url!).then(()=>true,()=>false),preview)).toBe(false);
});

test('review regression D11 restoring or reposting removes the pending receipt',async({page})=>{
 await mount(page,{trusted:false});
 await page.getByRole('button',{name:'Expenses'}).click();
 const spend=page.getByRole('region',{name:'Trip spending'});
 const pending=page.getByRole('button',{name:'Review receipt Coop'});
 const post=async()=>{
  await pending.click();
  await page.getByRole('button',{name:'Confirm expense'}).click();
  await expect(spend).not.toContainText('in receipts to check');
  await expect(pending).toHaveCount(0);
 };
 const release=async()=>{
  await page.getByRole('button',{name:'Open Coop'}).click();
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Void expense'}).click();
  await expect(spend).toContainText('€15.47 in receipts to check');
  await expect(pending).toBeVisible();
 };
 await post();await release();
 await page.getByRole('button',{name:/Show voided expenses/}).click();
 await page.getByRole('button',{name:'Open Coop'}).click();
 await page.getByRole('button',{name:'Restore expense'}).click();
 await expect(spend).not.toContainText('in receipts to check');
 await expect(pending).toHaveCount(0);
 await release();await post();
});

test('review regression E08 date controls fit at phone, zoomed and tablet widths',async({page})=>{
 await mount(page,{trusted:false});
 await page.getByRole('button',{name:'Expenses'}).click();
 const dialog=page.getByRole('dialog');
 for(const name of ['Add expense','Review']){
  await page.getByRole('button',{name,exact:true}).first().click();
  const date=dialog.getByLabel('Date',{exact:true});
  for(const width of [320,390,740,741,820]){
   await page.setViewportSize({width,height:640});
   await expect(date).toBeVisible();
   expect(await date.evaluate(el=>el.clientWidth>=140&&el.scrollWidth<=el.clientWidth)).toBe(true);
   expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
 }
});

test('review regression D08 invalid extractions stay out of pending totals',async({page})=>{
 await mount(page,{trusted:false,invalid:true});
 await page.getByRole('button',{name:'Expenses'}).click();
 await expect(page.getByRole('region',{name:'Trip spending'})).not.toContainText('in receipts to check');
 await expect(page.getByText('Date missing')).toBeVisible();
 await page.getByRole('button',{name:'Review',exact:true}).click();
 await expect(page.getByLabel('Date',{exact:true})).toHaveValue('');
 await expect(page.getByLabel('Receipt total')).toHaveValue('');
 await expect(page.getByRole('button',{name:'Confirm expense'})).toBeDisabled();
});

test('German phone receipt keeps comma decimals, original names and exact transfers',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.addInitScript(()=>Object.defineProperty(navigator,'languages',{value:['de-AT','en']}));
 const trip=await mount(page);
 await expect(page.getByText('Das steht für Summer in Liguria an.')).toBeVisible();
 await page.getByRole('button',{name:'Ausgaben',exact:true}).click();
 await page.getByRole('button',{name:'Prüfen',exact:true}).click();
 const dialog=page.getByRole('dialog');
 await expect(dialog.getByText('Summen stimmen überein')).toBeVisible();
 await dialog.getByLabel('Artikel 4 zuordnen').selectOption('');
 await dialog.getByLabel('Bezahlt von').selectOption('B');
 await dialog.getByLabel('Betrag für Artikel 3').fill('4,94');
 await expect(dialog.getByRole('button',{name:'Ausgabe bestätigen'})).toBeDisabled();
 await dialog.getByLabel('Betrag für Artikel 3').fill('4,49');
 await dialog.getByRole('button',{name:'Ausgabe bestätigen'}).click();
 await expect.poll(()=>trip.expenses[0]?.total).toBe(1547);
 await page.getByRole('button',{name:'Abrechnen',exact:true}).click();
 await expect(page.getByText('zahlt an Weber')).toBeVisible();
 await expect(page.locator('.transfer-row').first()).toContainText('6,01 €');
});

for(const [language,spend,review,matched,assign,payer,amount,confirm,settle,recipient] of [
 ['es','Gastos','Revisar','Los totales coinciden','Asignar artículo 4','Pagado por','Importe del artículo 3','Confirmar gasto','Saldar','paga a Weber'],
 ['fr','Frais','Vérifier','Les totaux correspondent','Affecter l’article 4','Payé par','Montant de l’article 3','Confirmer la dépense','Régler','paie Weber'],
 ['it','Spese','Controlla','I totali coincidono','Assegna articolo 4','Pagato da','Importo dell’articolo 3','Conferma spesa','Salda','paga a Weber'],
 ['pt-PT','Despesas','Rever','Os totais coincidem','Atribuir artigo 4','Pago por','Montante do artigo 3','Confirmar despesa','Saldos','paga a Weber'],
]){
 test(language+' receipt entry keeps decimal cents and settlement direction on a phone',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(tag=>Object.defineProperty(navigator,'languages',{value:[tag,'en']}),language);
  const trip=await mount(page);
  await page.getByRole('button',{name:spend,exact:true}).click();
  await page.getByRole('button',{name:review,exact:true}).click();
  const dialog=page.getByRole('dialog');
  await expect(dialog.getByText(matched)).toBeVisible();
  await dialog.getByLabel(assign).selectOption('');
  await dialog.getByLabel(payer).selectOption('B');
  await dialog.getByLabel(amount).fill('4,94');
  const submit=dialog.getByRole('button',{name:confirm,exact:true});
  await expect(submit).toBeDisabled();
  await dialog.getByLabel(amount).fill('4,49');
  await submit.click();
  await expect.poll(()=>trip.expenses[0]?.total).toBe(1547);
  await page.getByRole('button',{name:settle,exact:true}).click();
  const row=page.locator('.transfer-row').first();
  await expect(row).toContainText('Rossi');
  await expect(row).toContainText(recipient);
  await expect(row).toContainText('6,01 €');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 });
}
