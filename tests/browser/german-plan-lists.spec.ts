import {test,expect,type Page} from '@playwright/test';
const person=(id:string,name:string,familyId:string,email='')=>({id,name,familyId,email,weight:1,version:0});
const me={id:'u1',name:'Ada',email:'ada@example.com',admin:false,language:'de'};
const base={id:'t',name:'Herbst',currency:'EUR',start:'2030-10-01',end:'2030-10-08',version:0,archived:false,
 families:[{id:'a',name:'Ahorn',version:0},{id:'b',name:'Birke',version:0}],
 people:[person('p1','Ada','a',me.email),person('p2','Ben','b'),person('p3','Clara','b')],
 events:[{id:'e1',title:'Sardinen',date:'2030-10-02',time:'19:00',kind:'dinner',address:'',recipeUrl:'https://www.example.com/rezept',owner:'Ben',notes:'',participants:[{id:'p1',weight:1},{id:'p2',weight:1}],version:0},
  {id:'e2',title:'Tasca',date:'2030-10-02',time:'13:00',kind:'restaurant',address:'',owner:'',notes:'',participants:[],version:0}],
 shopping:[...['Sardinen','Zitronen','Brot','Salz'].map((text,i)=>({id:`s${i}`,text,eventId:'e1',buyerId:'b',done:false,version:0})),{id:'s8',text:'Wasser',eventId:null,buyerId:'a',done:false,version:0},{id:'s9',text:'Eis',eventId:null,buyerId:null,done:true,boughtBy:'b',version:0}],
 transport:[{id:'v1',name:'Auto Ahorn',kind:'car',familyId:'a',note:'',version:0}],
 gear:[{id:'g1',text:'Grill',quantity:1,familyId:'a',transportId:'v1',route:['v1'],note:'',packed:true,visibility:'everyone',version:0},{id:'g2',text:'Reisebett',quantity:2,familyId:null,transportId:null,route:[],note:'',packed:false,visibility:'everyone',version:0}],
 legs:[{id:'l1',transportId:'v1',from:'Porto',to:'Comporta',departDate:'2030-10-02',departTime:'09:00',arriveDate:'2030-10-02',arriveTime:'12:30',people:['p1','p2','p3'],note:'',flightNo:'',version:0}],
 stays:[{id:'st1',name:'Casa',address:'',from:'2030-10-02',to:'2030-10-05',checkIn:'15:00',checkOut:'',note:'',url:'https://example.com/b',guests:[{id:'p1',weight:1}],schedule:[{id:'r1',familyId:'b',personId:null,arriveDate:'',arriveTime:'18:00',departDate:'2030-10-04',departTime:'10:00'}],expenseId:'x1',version:3}],
 files:[{id:'f1',stayId:'st1',name:'buchung.pdf',size:1_600_000,author:'Ben',authorId:'u2'}],photos:[],
 expenses:[{id:'x1',title:'Stay: Casa',date:'2030-10-02',category:'stay',total:18000,payers:[{familyId:'a',amount:18000}],lines:[{id:'xl',label:'Casa',amount:18000,splits:[{amount:18000,eventId:null,weights:[{id:'p1',weight:1}],fixed:[],mode:'shares'}]}],allocations:[{personId:'p1',familyId:'a',amount:18000}],notes:'',receiptIds:[],status:'posted',version:1,authorId:'u1'}],payments:[],receipts:[],activity:[]};
async function open(page:Page,path:string,change:(trip:any)=>void=()=>{}){
 const trip:any=structuredClone(base),sent:any[]=[];change(trip);
 await page.route('**/api/v1/**',async route=>{
  const at=new URL(route.request().url()).pathname.replace('/api/v1','');let data:unknown={ok:true};
  if(at.includes('/photos/'))return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"/>'});
  if(at==='/me')data=me;
  else if(at==='/trips')data=[{id:'t',name:trip.name,currency:'EUR',start:trip.start,end:trip.end,archived:false}];
  else if(at==='/trips/t')data={trip,role:'organizer',members:[]};
  else if(at==='/trips/t/commands'){sent.push(route.request().postDataJSON());data={trip:{...trip,version:1},role:'organizer',members:[]};}
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
 });
 await page.goto(path);return sent;
}
/** Nothing sticks out of the page or its card, and no button, tab or choice cuts off its words. */
const fits=async(page:Page)=>expect(await page.evaluate(()=>[
 ...(document.documentElement.scrollWidth>innerWidth?['page']:[]),
 ...[...document.querySelectorAll<HTMLElement>('.modal,.card:not(.overview),.modal .btn,.card .btn,.segmented button,.modal label,.ov-lane')].filter(e=>e.getClientRects().length&&e.scrollWidth>e.clientWidth+1).map(e=>`${e.className}: ${e.textContent?.slice(0,60)}`),
 ...[...document.querySelectorAll<HTMLElement>('article button,article a,article input')].filter(e=>e.getClientRects().length&&e.getBoundingClientRect().right>e.closest('article')!.getBoundingClientRect().right).map(e=>`outside its card: ${e.textContent}`),
])).toEqual([]);

test.use({locale:'de-DE',viewport:{width:375,height:812}});

test('the plan reads as German and fits a phone',async({page})=>{
 await open(page,'/trips/t/plan/2030-10-02');
 const day=page.getByRole('region',{name:'Programm für Mi 02.10.30'});
 await expect(day.getByRole('article',{name:'Sardinen'})).toContainText('2 dabei · Ben kümmert sich');
 await expect(day.getByRole('article',{name:'Sardinen'}).getByRole('link')).toHaveText('Rezept · example.com');
 await expect(day.getByRole('article',{name:'Tasca'})).toContainText('Wähle zuerst aus, wer dabei ist.');await expect(day.getByRole('button',{name:'Rechnung eintragen'})).toBeDisabled();
 await expect(day.getByRole('article',{name:'Check-in · Casa'})).toContainText('3 Nächte · 1 Gast');
 await expect(day.getByRole('article',{name:'Check-in · Casa'}).getByRole('listitem')).toHaveText('Birke reist um 18:00 an');
 await expect(day.getByRole('article',{name:'Auto Ahorn: Porto → Comporta'})).toContainText('Ada, Ben und Clara');
 const shopping=day.getByRole('button',{name:'Einkauf für Sardinen anzeigen: 4 Zutaten · 4 zu kaufen · Birke kauft alles'});await shopping.click();
 await expect(day.getByRole('button',{name:'Einkauf für Sardinen ausblenden: 4 Zutaten'})).toBeVisible();
 await fits(page);
 await day.getByRole('button',{name:'Essen oder Aktivität planen'}).click();
 const sheet=page.getByRole('dialog',{name:'Essen oder Aktivität planen'});await expect(sheet.getByLabel('Art')).toContainText('Frühstück');await fits(page);
 await sheet.getByLabel('Art').selectOption('restaurant');await expect(sheet.getByLabel('Welches Restaurant?')).toBeVisible();
 await sheet.getByRole('button',{name:'Suchen'}).click();await expect(sheet.getByRole('status')).toHaveText('Gib zuerst den Namen des Restaurants ein.');await fits(page);
 await page.keyboard.press('Escape');
 await day.getByRole('button',{name:'Strecke hinzufügen'}).click();
 const leg=page.getByRole('dialog',{name:'Strecke hinzufügen'});await leg.getByLabel('Auto oder Flug').selectOption('__new');await leg.getByLabel(/^Art/).selectOption('plane');await fits(page);
 await leg.getByLabel('Von').fill('Berlin');await leg.getByLabel('Nach').fill('Porto');await leg.getByLabel('Flugnummer').fill('was');await leg.getByRole('button',{name:'Strecke hinzufügen'}).click();
 await expect(leg.getByRole('alert')).toHaveText('Gib die Flugnummer so ein: LH 1172.');
 await page.keyboard.press('Escape');
 await page.goto('/trips/t/plan/2030-10-04');await expect(page.getByRole('article',{name:'Birke reist ab · Casa'})).toBeVisible();await expect(page.getByRole('article',{name:'Unterkunft · Casa'})).toBeVisible();
 await page.setViewportSize({width:1366,height:900});const all=page.getByRole('region',{name:'Ganze Reise'});await expect(all.getByTitle('Casa: 3 Nächte')).toBeVisible();await fits(page);
 await page.goto('/trips/t/plan/2030-10-07');await expect(page.getByRole('heading',{name:'Noch nichts geplant'})).toBeVisible();
});

test('a stay in German keeps the booking title someone else saved in English',async({page})=>{
 const sent=await open(page,'/trips/t/plan/2030-10-02');
 await page.getByRole('button',{name:'Casa bearbeiten'}).first().click();
 const sheet=page.getByRole('dialog',{name:'Casa bearbeiten'});
 await expect(sheet).toContainText('1,5 MB · hinzugefügt von Ben');await expect(sheet.getByLabel('Buchungskosten (optional) · EUR')).toHaveValue('180,00');await fits(page);
 const cost=async()=>{const before=sent.length;await sheet.getByRole('button',{name:'Änderungen speichern'}).click();await expect.poll(()=>sent.length).toBe(before+1);return sent.at(-1).value.bookingExpense;};
 // Saved without a change, the stay leaves its cost alone. With another amount, the cost keeps its title.
 expect(await cost()).toBeUndefined();
 await page.getByRole('button',{name:'Casa bearbeiten'}).first().click();await sheet.getByLabel('Buchungskosten (optional) · EUR').fill('190');
 expect(await cost()).toMatchObject({title:'Stay: Casa',total:19000});
 await page.getByRole('button',{name:'Casa bearbeiten'}).first().click();await sheet.getByLabel('Name',{exact:true}).fill('Casa Azul');
 expect((await cost()).title).toBe('Unterkunft: Casa Azul');
});

test('the packing list reads as German and proposes German names',async({page})=>{
 const sent=await open(page,'/trips/t/pack');
 const list=page.getByRole('region',{name:'Packliste'});
 await expect(list).toContainText('1 von 2 eingepackt · 1 noch nicht verteilt');await expect(list.getByRole('button',{name:'Bringen wir mit'})).toBeVisible();await fits(page);
 await list.getByRole('button',{name:'Nach Fahrzeug'}).click();await expect(list.getByRole('heading',{name:'Noch kein Fahrzeug'})).toBeVisible();
 await list.getByRole('button',{name:'Reisebett bearbeiten'}).click();await expect(page.getByRole('dialog').getByLabel('Wer bringt es mit?')).toHaveValue('');await fits(page);await page.keyboard.press('Escape');
 await list.getByRole('button',{name:'Auto oder Flug',exact:true}).click();
 const sheet=page.getByRole('dialog',{name:'Auto oder Flug hinzufügen'});await expect(sheet.getByLabel('Name')).toHaveValue('Auto');
 await sheet.getByLabel('Von wem').selectOption('b');await expect(sheet.getByLabel('Name')).toHaveValue('Auto Birke');
 await sheet.getByLabel('Art').selectOption('plane');await expect(sheet.getByLabel('Name')).toHaveValue('Flug Birke');await fits(page);
 await sheet.getByRole('button',{name:'Hinzufügen'}).click();await expect.poll(()=>sent.at(-1)?.value).toMatchObject({name:'Flug Birke',kind:'plane'});
 await list.getByRole('button',{name:'Auto Ahorn bearbeiten'}).click();
 const asked=page.waitForEvent('dialog');void page.getByRole('dialog').getByRole('button',{name:'Entfernen'}).click();
 const dialog=await asked;expect(dialog.message()).toBe('1 Sache reist mit Auto Ahorn. Trotzdem entfernen? Auf der Liste bleibt sie stehen.');await dialog.dismiss();
});

test('the shopping list reads as German, also in the store',async({page})=>{
 await open(page,'/trips/t/shop');
 const list=page.getByRole('region',{name:'Einkaufsliste'});
 await expect(list).toContainText('5 zu kaufen · 1 für Ahorn · 1 gekauft');await expect(list).toContainText('für Sardinen · Mi');await expect(list).toContainText('Birke hat es');await fits(page);
 await list.getByRole('button',{name:'Wir sind im Laden'}).click();
 await expect(list.getByRole('heading',{name:'Einkaufswagen von Birke 1'})).toBeVisible();await fits(page);
 await list.getByRole('button',{name:'Fertig eingekauft'}).click();await list.getByRole('button',{name:'Wasser bearbeiten'}).click();
 await expect(page.getByRole('dialog',{name:'Einkauf bearbeiten'}).getByLabel('Wer kauft es?')).toHaveValue('a');await fits(page);
});

test('a long meal name shortens in the shopping list instead of widening the page',async({page})=>{
 await open(page,'/trips/t/shop',trip=>{trip.events[0].title='Gegrillte Sardinen mit Zitronen auf der Terrasse';for(const item of trip.shopping)item.buyerId=null;});
 const list=page.getByRole('region',{name:'Einkaufsliste'});await expect(list.getByRole('button',{name:'Kaufen wir'}).first()).toBeVisible();
 expect(await list.getByRole('button',{name:/bearbeiten$/}).evaluateAll(buttons=>buttons.filter(b=>b.getBoundingClientRect().right>b.closest('.card')!.getBoundingClientRect().right).length)).toBe(0);await fits(page);
 // In the narrow card of the plan, the item keeps clear of the button next to it.
 await page.goto('/trips/t/plan/2030-10-02');await page.getByRole('button',{name:/^Einkauf für Gegrillte .* anzeigen/}).click();
 const rows=page.locator('.event-card .shop-row');await expect(rows.filter({hasText:'Zitronen'}).getByRole('button',{name:'Kaufen wir'})).toBeVisible();
 expect(await rows.evaluateAll(rows=>rows.filter(row=>{const words=document.createRange();words.selectNodeContents(row.querySelector('.shop-check span')!);const claim=row.querySelector('.claim');return claim&&words.getBoundingClientRect().right>claim.getBoundingClientRect().left||row.lastElementChild!.getBoundingClientRect().right>row.closest('.event-card')!.getBoundingClientRect().right;}).length)).toBe(0);await fits(page);
});

test('empty lists and photos are German',async({page})=>{
 await open(page,'/trips/t/shop',trip=>{trip.shopping=[];trip.gear=[];trip.photos=[{id:'ph1',stayId:'st1',author:'Ben',authorId:'u2'},{id:'ph2',stayId:'st1',author:'Ben',authorId:'u2'}];});
 await expect(page.getByRole('heading',{name:'Deine Liste ist leer'})).toBeVisible();
 await page.goto('/trips/t/pack');await expect(page.getByRole('heading',{name:'Noch nichts zu packen'})).toBeVisible();
 await page.goto('/trips/t/plan/2030-10-02');await page.getByRole('button',{name:'Fotos von Casa (2)'}).click();
 const viewer=page.getByRole('dialog',{name:'Casa'});await expect(viewer).toContainText('Foto 1 von 2');await viewer.getByRole('button',{name:'Nächstes Foto'}).click();
 await expect(viewer).toContainText('Foto 2 von 2');await expect(viewer).toContainText('Hinzugefügt von Ben');await fits(page);
});
