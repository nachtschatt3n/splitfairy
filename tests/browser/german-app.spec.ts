import {test,expect,type Page} from '@playwright/test';
/** In the time zone of the browser: in UTC it is still yesterday just after midnight. */
const day=(n:number)=>{const at=new Date();at.setDate(at.getDate()+n);return new Intl.DateTimeFormat('en-CA').format(at);};
const user={id:'u',name:'Clara',email:'clara@example.com',admin:true,language:'de'};
const people=[{id:'p1',name:'Clara',familyId:'a',weight:1,email:user.email,version:1},{id:'p2',name:'Ben',familyId:'b',weight:.6,email:'ben@example.com',version:1}];
const expense={id:'x',title:'Kaffee',total:1000,category:'food',date:day(-5),status:'posted',authorId:'u',version:1,payers:[{familyId:'a',amount:1000}],
 lines:[{id:'l',title:'Kaffee',amount:1000,splits:[{amount:1000,mode:'weighted',fixed:[],weights:people.map(p=>({id:p.id,weight:1}))}]}],allocations:[{personId:'p1',familyId:'a',amount:500},{personId:'p2',familyId:'b',amount:500}]};
const trip={id:'t',name:'Herbst am See',currency:'EUR',start:day(-9),end:day(-3),version:1,archived:false,families:[{id:'a',name:'Familie Sonnenschein',version:1},{id:'b',name:'Familie Berg',version:1}],people,events:[],shopping:[],
 expenses:[expense],payments:[],receipts:[],activity:[{id:'1',at:'2026-10-01T10:00:00Z',actor:'Ben',description:'combined 2 receipt photos into one receipt'}]};
async function open(page:Page,path:string,change={}){
 const sent:{path:string;body:any}[]=[];
 await page.route('**/api/v1/**',async route=>{
  const path=new URL(route.request().url()).pathname.replace('/api/v1',''),method=route.request().method();
  if(method!=='GET')sent.push({path,body:route.request().postDataJSON()});
  const view={trip:{...trip,...change},role:'organizer',members:[{email:user.email,role:'organizer',joined:true},{email:'ben@example.com',role:'viewer',joined:false}]};
  if(path==='/trips/t/events')return route.fulfill({contentType:'text/event-stream',body:''});
  await route.fulfill({json:path==='/me'?user:path==='/config'||path==='/admin/settings'?{signupOpen:false}:path==='/trips'?[trip]:path==='/invites'||path==='/me/tokens'&&method==='GET'?[]:path==='/me/tokens'?{id:'k',name:'Assistent',prefix:'sf_x',token:'sf_xyz',createdAt:'2026-10-01T00:00:00Z',lastUsedAt:null}:view});
 });
 await page.goto(path);
 return sent;
}
/** Nothing sticks out sideways, and no button cuts its own text. */
const fits=async(page:Page)=>expect(await page.evaluate(()=>{
 const wide=document.documentElement.clientWidth;
 return [...document.querySelectorAll<HTMLElement>('button,.btn,.overdue-badge')].filter(e=>e.getClientRects().length&&!e.matches('.trip-chip')&&(e.getBoundingClientRect().right>wide+1||e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).display!=='inline')).map(e=>e.textContent);
})).toEqual([]);

test.use({locale:'de-DE',viewport:{width:375,height:812}});
test('Today and the balances speak German and fit a small phone',async({page})=>{
 await open(page,'/trips/t');
 await expect(page.getByRole('heading',{name:'Hallo, Clara.'})).toBeVisible();
 await expect(page.getByText('Abrechnen: seit 3 Tagen überfällig')).toBeVisible();await expect(page.getByText(/Familie Berg schuldet Familie Sonnenschein 5,00\s€/)).toBeVisible();
 await expect(page.getByRole('navigation',{name:'Bereiche der Reise'}).getByRole('button')).toHaveText(['Heute','Plan','Listen','Ausgaben','Abrechnen','Personen']);
 await fits(page);
 await page.getByRole('navigation').getByRole('button',{name:'Abrechnen'}).click();
 await expect(page.getByRole('button',{name:'Zahlung von Familie Berg an Familie Sonnenschein als bezahlt eintragen'})).toHaveText('Als bezahlt eintragen');
 await expect(page.locator('.overdue-badge')).toHaveText('3 Tage überfällig');await expect(page.locator('.balance-row small')).toHaveText(['bekommt','schuldet']);
 await fits(page);
 await page.getByRole('button',{name:'Neu'}).click();await page.getByRole('button',{name:'Beleg scannen'}).click();
 await expect(page.getByRole('button',{name:'Positionen auslesen'})).toBeDisabled();await fits(page);
 await page.getByRole('dialog').getByRole('button',{name:'Schließen'}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
});
test('people, access and the trip settings speak German; a rate typed with a comma is sent as a number',async({page})=>{
 const sent=await open(page,'/trips/t/people');
 await expect(page.getByText('ben@example.com · Betrachter · eingeladen')).toBeVisible();await expect(page.getByText('Anteil 0,6 · ben@example.com')).toBeVisible();
 await expect(page.locator('.activity-row')).toContainText('Ben hat 2 Fotos zu einem Beleg zusammengefügt');await fits(page);
 await page.getByRole('button',{name:'Ben bearbeiten'}).click();
 await expect(page.getByRole('dialog')).toContainText('Ben ist an 1 Ausgabe beteiligt');await page.getByRole('button',{name:'Schließen'}).click();
 await page.getByRole('button',{name:'Konto öffnen'}).click();
 await page.getByRole('button',{name:'Token erstellen'}).click();await expect(page.getByText('Kopiere dein neues Zugriffstoken jetzt')).toBeVisible();
 expect(sent.at(-1)).toEqual({path:'/me/tokens',body:{name:'Assistent'}});await expect(page.locator('.snippet').first()).toHaveText(/^export SPLITFAIRY_PAT=…  # das Token von oben\nclaude mcp add --transport http splitfairy \S+\/mcp \\\n  --header "Authorization: Bearer \$SPLITFAIRY_PAT"$/);
 await fits(page);await page.getByRole('button',{name:'Zurück zu Herbst am See'}).click();
 await page.getByRole('button',{name:'Reise bearbeiten'}).click();
 const rate=page.getByLabel('Ein USD ist so viele EUR wert');await expect(rate).toHaveAttribute('placeholder','0,92');await fits(page);
 await rate.fill('viel');await page.getByRole('button',{name:'Kurs speichern'}).click();await expect(page.getByRole('alert')).toHaveText('Gib ein, wie viele EUR ein USD wert ist, zum Beispiel 0,92.');
 await rate.fill('0,91');await page.getByRole('button',{name:'Kurs speichern'}).click();
 await expect.poll(()=>sent.at(-1)?.body.value).toEqual({foreignRate:.91});
});
test('balances that cannot be worked out are explained in German',async({page})=>{
 await open(page,'/trips/t/settle',{expenses:[{...expense,allocations:undefined}]});
 await expect(page.getByText('Die Salden lassen sich gerade nicht berechnen')).toBeVisible();await expect(page.getByText(/ledger|allocations/)).toHaveCount(0);
});
