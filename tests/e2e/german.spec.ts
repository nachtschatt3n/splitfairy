import {expect,test,type Browser,type Page,type TestInfo} from '@playwright/test';
import {isPhone,iso,mailedCode,mailsTo,operatorCode,signInAsAdmin,unique} from './helpers.js';

// A German family's way through the real app: emails, server and service worker included.
test.use({trace:'off',screenshot:'off'});
const plain=(text:string)=>text.replace(/[\u00a0\u202f]/g,' ');
const tabs={Heute:'Heute',Listen:'Listen',Ausgaben:'Ausgaben',Abrechnen:'Salden',Personen:'Personen & Einstellungen'};
const openTab=(page:Page,tab:keyof typeof tabs)=>isPhone(page)?page.getByRole('navigation',{name:'Bereiche der Reise'}).getByRole('button',{name:tab}).click()
 :page.locator('.sidebar .nav').getByRole('button',{name:tabs[tab]}).click();
const trips=(page:Page,name='Deine Reisen')=>page.getByRole('region',{name});
const toTrips=async(page:Page)=>{await page.getByRole('button',{name:/Reise wechseln|Alle Reisen/}).filter({visible:true}).first().click();await expect(trips(page)).toBeVisible();};
const address=(name:string)=>`${name}-${crypto.randomUUID()}@splitfairy.test`;
/** A trip of two families that takes dollars. The organizer works on another device, in English, and invites `email`. */
async function invited(browser:Browser,info:TestInfo,email:string){
 const context=await browser.newContext({...info.project.use,locale:'en-GB'});
 try{
  const organizer=await context.newPage();await signInAsAdmin(organizer);
  const post=async(path:string,data:unknown)=>{const answer=await organizer.request.post(`/api/v1${path}`,{data});expect(answer.ok(),await answer.text()).toBe(true);return answer.json();};
  const name=unique(info,'Ostsee'),{id,version}=await post('/trips',{name,start:iso(-1),end:iso(3)});
  const save=(entity:string,value:object,expectedVersion=0)=>post(`/trips/${id}/commands`,{mutationId:crypto.randomUUID(),entity,action:'save',expectedVersion,value:{version:expectedVersion,...value}});
  await save('trip',{id,foreignRate:.9},version);
  await save('family',{id:'a',name:'Ahorn'});await save('family',{id:'b',name:'Birke'});
  await save('person',{id:'p1',name:'Ada',familyId:'a',weight:1,email});await save('person',{id:'p2',name:'Bo',familyId:'b',weight:1,email:''});
  await post(`/trips/${id}/invites`,{email,role:'member'});
  return {id,name};
 }finally{await context.close();}
}

test.describe('on a German device',()=>{
 test.use({locale:'de-DE'});
 test('a new member signs in, spends in two currencies, packs, settles up and changes the language',async({page,browser},info)=>{
  test.setTimeout(120_000);
  const email=address('ada'),{name}=await invited(browser,info,email);
  const signIn=async()=>{
   const before=Date.now();
   await page.getByLabel('E-Mail-Adresse').fill(email);await page.getByRole('button',{name:'Code per E-Mail senden'}).click();
   await page.getByLabel('Dein sechsstelliger Code').fill(await mailedCode(email,before));await page.getByRole('button',{name:'Anmelden',exact:true}).click();
  };
  await page.goto('/');await signIn();
  const sheet=page.getByRole('dialog');await sheet.getByLabel('Dein Name').fill('Ada');await expect(sheet.getByLabel('Sprache')).toHaveValue('de');
  await sheet.getByRole('button',{name:'Weiter'}).click();
  await page.getByRole('button',{name:'Einladung annehmen'}).click();await page.locator('.trip-card',{hasText:name}).click();
  await expect(page.getByText(`Das steht an: ${name}.`)).toBeVisible();

  await openTab(page,'Ausgaben');
  const summary=page.getByRole('region',{name:'Ausgaben der Reise'}),form=page.locator('#quick-expense'),amount=form.getByLabel(/^Betrag in/);
  await summary.getByRole('button',{name:'Ausgabe hinzufügen'}).click();
  await form.getByLabel('Wofür war das?').fill('Ferienhaus');await form.getByLabel('Bezahlt von').selectOption({label:'Ahorn'});
  // 1.234 could be either amount, so nothing is saved until it is clear.
  await amount.fill('1.234');await expect(form.getByRole('status').filter({hasText:'nicht eindeutig'})).toBeVisible();
  await form.getByRole('button',{name:'Ausgabe speichern'}).click();await expect(form.getByRole('alert')).toBeVisible();await expect(page.locator('.expense-day')).toHaveCount(0);
  await amount.fill('1.234,56');await expect(form.getByRole('status').filter({hasText:'Verstanden: 1.234,56'})).toBeVisible();
  await form.getByRole('button',{name:'Ausgabe speichern'}).click();await expect(form).toHaveCount(0);
  await expect.poll(async()=>plain(await summary.innerText())).toContain('1.234,56 €');

  await summary.getByRole('button',{name:'Ausgabe hinzufügen'}).click();
  await form.getByLabel('Bezahlt in').selectOption('USD');await amount.fill('50,00');await form.getByLabel('Wofür war das?').fill('Mietwagen');
  await form.getByLabel('Bezahlt von').selectOption({label:'Ahorn'});await expect(form.getByLabel('Ein USD ist so viele EUR wert')).toHaveValue('0,9');
  await expect.poll(async()=>plain(await form.innerText())).toContain('zählt in den Salden der Reise als 45,00 €');
  await form.getByRole('button',{name:'Ausgabe speichern'}).click();await expect(form).toHaveCount(0);
  await expect.poll(async()=>plain(await summary.innerText())).toContain('1.279,56 €');
  await page.getByRole('button',{name:'Mietwagen öffnen'}).click();await expect.poll(async()=>plain(await page.getByRole('dialog').innerText())).toMatch(/50,00 \$/);
  await page.getByRole('dialog').getByRole('button',{name:'Schließen'}).click();

  await openTab(page,'Listen');await page.getByRole('group',{name:'Listen'}).getByRole('button',{name:'Packen'}).click();
  const field=page.getByLabel('Etwas zum Mitbringen eintragen');await field.fill('2x Badetücher');await field.press('Enter');
  await page.getByRole('checkbox',{name:'Eingepackt: Badetücher'}).click();await expect(page.getByRole('region',{name:'Packliste'})).toContainText('1 von 1 eingepackt');

  await openTab(page,'Abrechnen');
  await expect.poll(async()=>plain(await page.locator('.transfer-row').innerText())).toMatch(/Birke[\s\S]*zahlt an Ahorn[\s\S]*639,78 €/);
  await page.getByRole('button',{name:'Zahlung von Birke an Ahorn als bezahlt eintragen'}).click();await page.getByRole('dialog').getByRole('button',{name:'Zahlung eintragen'}).click();
  await expect(page.getByText('Nichts abzurechnen')).toBeVisible();await expect(page.getByRole('button',{name:'Rückzahlung von Birke an Ahorn bearbeiten'})).toBeVisible();

  // The choice belongs to the account: it survives a reload, and the emails follow it.
  const account=page.locator('.account-row');
  await openTab(page,'Personen');await account.getByRole('button',{name:'Konto öffnen'}).click();
  await page.getByLabel('Sprache').selectOption('en');await page.getByRole('button',{name:'Speichern',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Your account'})).toBeVisible();await page.getByRole('button',{name:`Back to ${name}`}).click();
  await expect(page.getByRole('heading',{name:'Your people'})).toBeVisible();await expect(page.locator('html')).toHaveAttribute('lang','en');
  await page.reload();await account.getByRole('button',{name:'Open your account'}).click();await page.getByLabel('Language').selectOption('de');await page.getByRole('button',{name:'Save',exact:true}).click();
  await page.getByRole('button',{name:`Zurück zu ${name}`}).click();await expect(page.getByRole('heading',{name:'Eure Gruppe'})).toBeVisible();await account.getByRole('button',{name:'Abmelden'}).click();
  await expect(page.getByRole('heading',{name:/Gute Reisen/})).toBeVisible();await signIn();await expect(page.getByRole('heading',{name:/^Hallo, Ada|Eure Gruppe/}).first()).toBeVisible();
  // The first code went to an address without an account, so in English.
  const subjects=mailsTo(email).filter(m=>/\d{6}/.test(m.subject)).sort((a,b)=>a.at.localeCompare(b.at)).map(m=>m.subject.replace(/\d/g,'0'));
  expect(subjects).toEqual(['000000 is your Splitfairy sign-in code','000000 ist dein Anmeldecode für Splitfairy']);
 });
});

test.describe('on an English device',()=>{
 test.use({locale:'en-GB'});
 test('a German account starts offline in German, and the next account does not inherit it',async({page,browser,browserName},info)=>{
  test.skip(browserName!=='chromium','The start without a connection has only been tried in Chromium');
  test.setTimeout(90_000);
  const email=address('ada'),other=address('ben'),{id,name}=await invited(browser,info,email);
  const verify=(email:string,name:string)=>page.request.post('/api/v1/auth/verify',{data:{email,code:operatorCode(email),name}});
  await expect(await verify(email,'Ada')).toBeOK();await expect(await page.request.put('/api/v1/me',{data:{name:'Ada',language:'de'}})).toBeOK();
  await page.goto('/');await page.getByRole('button',{name:'Einladung annehmen'}).click();await page.locator('.trip-card',{hasText:name}).click();
  await openTab(page,'Personen');await page.getByRole('button',{name:'Konto öffnen'}).click();const allow=page.getByRole('checkbox',{name:'Offline-Zugriff auf diesem persönlichen Gerät erlauben'});await allow.click();await expect(allow).toBeChecked();await page.getByRole('button',{name:`Zurück zu ${name}`}).click();
  // From the second start on, the service worker serves the app.
  await page.evaluate(()=>navigator.serviceWorker.ready);await page.reload();await expect(page.getByText(`Das steht an: ${name}.`).or(page.getByRole('heading',{name:'Eure Gruppe'}))).toBeVisible();
  await page.context().setOffline(true);await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang','de');await openTab(page,'Listen');await page.getByRole('group',{name:'Listen'}).getByRole('button',{name:'Einkaufen'}).click();
  const field=page.getByLabel('Auf die Liste setzen');await field.fill('Fischbrötchen');await field.press('Enter');await expect(page.locator('.shop-row',{hasText:'Fischbrötchen'})).toBeVisible();
  await expect(page.getByText('Auf diesem Gerät gespeichert.',{exact:false})).toBeVisible();
  await page.context().setOffline(false);await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect.poll(async()=>(await (await page.request.get(`/api/v1/trips/${id}`)).json()).trip.shopping.map((s:{text:string})=>s.text)).toEqual(['Fischbrötchen']);
  await page.reload();await toTrips(page);await page.locator('.account-row').getByRole('button',{name:'Abmelden'}).click();
  // Nothing of the first account is left on the screen of the next one: not the language, not the trip.
  await expect(page.getByRole('heading',{name:/Good trips are/})).toBeVisible();await invited(browser,info,other);
  await page.getByLabel('Email address').fill(other);await page.getByRole('button',{name:'I already have a code'}).click();await page.getByLabel('Your six-digit code').fill(operatorCode(other));await page.getByRole('button',{name:'Sign in'}).click();
  const sheet=page.getByRole('dialog');await expect(sheet.getByLabel('Language')).toHaveValue('en');await sheet.getByLabel('Your name').fill('Ben');await sheet.getByRole('button',{name:'Continue'}).click();
  await expect(page.getByRole('button',{name:'Accept invitation'})).toBeVisible();await expect(page.locator('.trip-card')).toHaveCount(0);await expect(page.locator('html')).toHaveAttribute('lang','en');
 });
});
