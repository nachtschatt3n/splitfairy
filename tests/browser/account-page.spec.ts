import AxeBuilder from '@axe-core/playwright';
import {expect,test,type Page} from '@playwright/test';

const me={id:'u1',name:'Clara Example',email:'clara@example.invalid',admin:false};
const trust={'splitfairy-personal-device':me.id};
const trip={id:'lake',name:'Lake weekend',currency:'EUR',start:'2026-10-01',end:'2026-10-05',version:1,archived:false,families:[],people:[],events:[{id:'e',title:'Picnic',date:'2030-10-03',kind:'lunch',owner:'',notes:'',participants:[],version:1}],shopping:[],expenses:[],payments:[],receipts:[],activity:[]};
async function serve(page:Page,{stored={},user=me}:{stored?:Record<string,string>;user?:typeof me&{language?:string}}={}){
 const state={user:user as (typeof me&{language?:string})|null,down:false,refuse:false,sent:[] as object[]};
 await page.addInitScript(values=>{
  if(sessionStorage.getItem('test-seeded'))return;
  sessionStorage.setItem('test-seeded','yes');
  for(const [key,value] of Object.entries(values))localStorage.setItem(key,value);
 },stored);
 await page.route('**/api/v1/**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname.replace('/api/v1',''),put=request.method()==='PUT';
  if(state.down)return route.abort('internetdisconnected');
  if(path.endsWith('/events'))return route.fulfill({status:204});
  if(path==='/me'&&put){
   const body=request.postDataJSON();state.sent.push(body);
   if(state.refuse)return route.fulfill({status:500,json:{error:'Unavailable'}});
   const {language,...rest}=state.user!,next=body.language===undefined?language:body.language;
   state.user={...rest,name:body.name,...(next?{language:next}:{})};
  }
  if(path==='/auth/logout')state.user=null;
  if(path==='/me/tokens'&&request.method()==='POST')return route.fulfill({json:{id:'k',name:'Laptop',prefix:'sfp_x',token:'sfp_example',createdAt:'2026-10-01T00:00:00Z',lastUsedAt:null}});
  return route.fulfill({json:path==='/me'?state.user:path==='/invites'||path==='/me/tokens'?[]:path==='/config'?{signupOpen:false}:path==='/trips'?[trip]:path==='/trips/lake'?{trip,role:'member',members:[]}:{ok:true}});
 });
 return state;
}
const title=(page:Page,name='Your account')=>page.getByRole('heading',{name,level:1});
const TEXT={
 en:{title:'Your account',sections:['About you','Display on this device','This device','App version','AI assistants & access tokens','Sign out'],name:'Your name',language:'Language',dates:'Dates',times:'Times',
  offline:'Allow offline access on this personal device',shared:'Shared device: your trips are not saved here',personal:'Personal device: trips you open are saved here',save:'Save',saved:'Saved.',check:'Check for a new version',failed:'Could not check.',signOut:'Sign out',back:'Back to your trips',open:'Clara Example, clara@example.invalid: your account'},
 de:{title:'Dein Konto',sections:['Über dich','Anzeige auf diesem Gerät','Dieses Gerät','App-Version','KI-Assistenten & Zugriffstoken','Abmelden'],name:'Dein Name',language:'Sprache',dates:'Datum',times:'Uhrzeit',
  offline:'Offline-Zugriff auf diesem persönlichen Gerät erlauben',shared:'Geteiltes Gerät: Deine Reisen werden hier nicht gespeichert',personal:'Persönliches Gerät: Reisen, die du öffnest, werden hier gespeichert',save:'Speichern',saved:'Gespeichert.',check:'Nach neuer Version suchen',failed:'Das hat nicht geklappt.',signOut:'Abmelden',back:'Zurück zu deinen Reisen',open:'Clara Example, clara@example.invalid: dein Konto'},
};
for(const [language,x] of Object.entries(TEXT))for(const viewport of [{width:375,height:812},{width:1366,height:900}]){
 test.describe(`${language} at ${viewport.width}px`,()=>{
  test.use({viewport,locale:language==='de'?'de-DE':'en-GB',hasTouch:viewport.width<700});
  test('M02 the account page has everything about the person, labelled and inside the screen',async({page})=>{
   test.setTimeout(60_000);
   const state=await serve(page);
   await page.goto('/trips');await page.getByRole('banner').getByRole('button',{name:x.open}).click();
   await expect(title(page,x.title)).toBeFocused();await expect(page).toHaveURL(/\/account$/);
   await expect(page.getByRole('main').getByRole('heading',{level:2})).toHaveText(x.sections);
   for(const name of x.sections)await expect(page.getByRole('region',{name,exact:true})).toBeVisible();
   await expect(page.getByRole('navigation')).toHaveCount(0);

   // Each control has a name and does its work.
   const box=page.getByRole('checkbox',{name:x.offline});
   await expect(box).not.toBeChecked();await expect(box).toHaveAccessibleDescription(new RegExp('^'+x.shared));
   await box.click();await expect(box).toBeChecked();await expect(box).toHaveAccessibleDescription(new RegExp('^'+x.personal));
   expect(await page.evaluate(()=>localStorage.getItem('splitfairy-personal-device'))).toBe(me.id);
   await page.getByLabel(x.dates).selectOption('iso');await page.getByLabel(x.times).selectOption('12h');
   expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('splitfairy-display')!))).toEqual({date:'iso',time:'12h'});
   await page.getByLabel(x.name).fill('Clara Sample');await page.getByRole('button',{name:x.save,exact:true}).click();
   await expect(page.getByRole('status').getByText(x.saved)).toBeVisible();expect(state.sent).toEqual([{name:'Clara Sample'}]);
   // Nothing answers with a version here, which must not read as "you are up to date".
   await page.getByRole('button',{name:x.check}).click();await expect(page.getByRole('status').getByText(x.failed)).toBeVisible();

   const layout=await page.evaluate(()=>{
    const wide=document.documentElement.clientWidth,shown=(e:Element)=>e.getClientRects().length>0;
    const parts=[...document.querySelectorAll<HTMLElement>('main *')].filter(shown);
    return {scroll:document.documentElement.scrollWidth-wide,out:parts.filter(e=>e.getBoundingClientRect().right>wide+1).map(e=>e.className||e.tagName),
     cut:parts.filter(e=>e.matches('button')&&e.scrollWidth>e.clientWidth+1).map(e=>e.textContent),
     small:wide<700?parts.filter(e=>e.matches('button,select,input')).map(e=>(e.closest('label')??e)).filter(e=>e.getBoundingClientRect().height<44).map(e=>e.textContent):[]};
   });
   expect(layout).toEqual({scroll:0,out:[],cut:[],small:[]});
   for(const colorScheme of ['light','dark'] as const){
    await page.emulateMedia({colorScheme});
    const found=(await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()).violations;
    expect(found.map(v=>`${colorScheme} ${v.id}: ${v.nodes.map(n=>n.target.join(' ')).join(', ')}`)).toEqual([]);
    if(process.env.SHOT_DIR)await page.screenshot({path:`${process.env.SHOT_DIR}/account-${language}-${viewport.width}-${colorScheme}.png`,fullPage:true});
   }
   // A dropdown shows its whole choice.
   for(const label of [x.language,x.dates,x.times])expect(await page.getByLabel(label).evaluate((e:HTMLSelectElement)=>{
    const s=getComputedStyle(e),c=document.createElement('canvas').getContext('2d')!;c.font=`${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    return c.measureText(e.selectedOptions[0].text).width<=e.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight)+1;
   }),label).toBe(true);
   await page.getByRole('button',{name:x.back}).click();await expect(page.locator('.trip-card')).toBeVisible();await expect(page).toHaveURL(/\/trips$/);
   // From the heading the keyboard goes on to the first field, and one step back is the way out.
   await page.goto('/account');await expect(title(page,x.title)).toBeFocused();
   await page.keyboard.press('Tab');await expect(page.getByLabel(x.name)).toBeFocused();
   await page.keyboard.press('Shift+Tab');await expect(page.getByRole('button',{name:x.back})).toBeFocused();
   await page.getByRole('region',{name:x.signOut,exact:true}).getByRole('button',{name:x.signOut}).click();
   await expect(page.locator('input[type=email]')).toBeVisible();await expect(page).toHaveURL(/\/trips$/);
  });
 });
}

test('M03 the page is a real address: from a trip and back, reload, forward and the browser\'s back button',async({page})=>{
 await serve(page);
 await page.goto('/trips/lake/people');
 await page.getByRole('button',{name:'Open your account'}).click();await expect(title(page)).toBeVisible();
 await page.goBack();await expect(page).toHaveURL(/\/trips\/lake\/people$/);await expect(page.getByRole('heading',{name:'Your people'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Open your account'})).toBeFocused();
 await page.goForward();await expect(title(page)).toBeVisible();await expect(page).toHaveURL(/\/account$/);
 await page.getByRole('button',{name:'Back to Lake weekend'}).click();await expect(page.getByRole('heading',{name:'Your people'})).toBeVisible();
 await page.goBack();await expect(title(page)).toBeVisible();
 // After a reload no trip is open behind the page, and the way back still works.
 await page.reload();await expect(title(page)).toBeVisible();await expect(page).toHaveURL(/\/account$/);
 await expect(page.getByRole('button',{name:'Back to your trips'})).toBeVisible();
 await page.goBack();await expect(page.getByRole('heading',{name:'Your people'})).toBeVisible();await expect(page).toHaveURL(/\/trips\/lake\/people$/);
 // The sidebar leads there from every section.
 await page.getByRole('button',{name:'The plan'}).click();await page.getByRole('button',{name:'Clara Example: your account'}).click();await expect(title(page)).toBeVisible();
 await page.getByRole('button',{name:'All trips'}).click();await expect(page.locator('.trip-card')).toBeVisible();await expect(page).toHaveURL(/\/trips$/);
});

test('M03 a deep link asks for a sign-in first and then opens the page',async({page})=>{
 const state=await serve(page);state.user=null;
 await page.route('**/api/v1/auth/verify',route=>{state.user=me;return route.fulfill({json:{...me,isNew:true}});});
 await page.goto('/account');
 await page.getByLabel('Email address').fill(me.email);await page.getByRole('button',{name:'I already have a code'}).click();
 await page.getByLabel('Your six-digit code').fill('123456');await page.getByRole('button',{name:'Sign in',exact:true}).click();
 // The first sign-in still asks for name and language, and the page behind shows what was answered.
 const sheet=page.getByRole('dialog',{name:'What should we call you?'});await sheet.getByLabel('Your name').fill('Clara Sample');await sheet.getByLabel('Language').selectOption('de');
 await sheet.getByRole('button',{name:'Continue'}).click();await expect(sheet).toHaveCount(0);
 await expect(title(page,'Dein Konto')).toBeVisible();await expect(page).toHaveURL(/\/account$/);
 await expect(page.getByLabel('Dein Name')).toHaveValue('Clara Sample');await expect(page.getByLabel('Sprache')).toHaveValue('de');
});

test('M03 without a connection the page shows what the device knows, and fills in when it is back',async({page})=>{
 const state=await serve(page,{stored:trust});
 // No trip was ever opened here, so there is nothing else to show.
 await page.setViewportSize({width:375,height:600});
 state.down=true;await page.goto('/account');
 await expect(title(page)).toBeVisible();await expect(page).toHaveURL(/\/account$/);
 await expect(page.getByText('Your name, language and access tokens need a connection.')).toBeVisible();
 await expect(page.getByLabel('Your name')).toHaveCount(0);await expect(page.getByRole('button',{name:'Create token'})).toHaveCount(0);
 await expect(page.getByRole('checkbox',{name:/Allow offline access/})).toBeChecked();
 await page.getByLabel('Times').selectOption('12h');
 await page.getByRole('region',{name:'Sign out'}).getByRole('button',{name:'Sign out'}).click();await expect(page.getByText('Reconnect to sign out safely.')).toBeInViewport({ratio:1});
 expect(await page.evaluate(()=>localStorage.getItem('splitfairy-personal-device'))).toBe(me.id);
 state.down=false;await page.getByRole('button',{name:'Try again'}).click();
 await expect(page.getByLabel('Your name')).toHaveValue('Clara Example');await expect(page.getByLabel('Times')).toHaveValue('12h');
 await page.getByRole('button',{name:'Back to your trips'}).click();await expect(page.locator('.trip-card')).toBeVisible();
});

test('M03 a session that ended while offline leads to the sign-in, not to a stranger\'s page',async({page})=>{
 const state=await serve(page,{stored:trust});state.down=true;await page.goto('/account');await expect(title(page)).toBeVisible();
 state.down=false;state.user=null;await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await expect(page.getByLabel('Email address')).toBeVisible();await expect(title(page)).toHaveCount(0);
 expect(await page.evaluate(()=>localStorage.getItem('splitfairy-personal-device'))).toBeNull();
});

test('M02 a refused change keeps what was typed and says why',async({page})=>{
 const state=await serve(page);state.refuse=true;await page.goto('/account');
 await page.getByLabel('Your name').fill('Clara Sample');await page.getByLabel('Language').selectOption('de');await page.getByRole('button',{name:'Save',exact:true}).click();
 await expect(page.getByRole('alert')).toBeVisible();await expect(page.getByLabel('Your name')).toHaveValue('Clara Sample');await expect(page.locator('html')).toHaveAttribute('lang','en');
 state.refuse=false;await page.getByRole('button',{name:'Save',exact:true}).click();
 await expect(title(page,'Dein Konto')).toBeVisible();await expect(page.getByRole('button',{name:'Speichern',exact:true})).toBeFocused();
 expect(state.sent.at(-1)).toEqual({name:'Clara Sample',language:'de'});
});

test('M02 People leads to the account and keeps what belongs to the trip',async({page})=>{
 await page.setViewportSize({width:375,height:812});await serve(page);await page.goto('/trips/lake/people');
 await expect(page.getByRole('button',{name:'Check for updates'})).toBeVisible();await expect(page.getByRole('button',{name:'Sign out'}).last()).toBeVisible();
 await expect(page.getByRole('checkbox',{name:/Allow offline access/})).toHaveCount(0);await expect(page.locator('.tokens-block')).toHaveCount(0);
 await expect(page.getByText('Your name, language, dates and times, offline access and access tokens are there.')).toBeVisible();
 if(process.env.SHOT_DIR)await page.screenshot({path:`${process.env.SHOT_DIR}/people-en-375.png`,fullPage:true});
 await page.getByRole('button',{name:'Open your account'}).click();await expect(title(page)).toBeInViewport();
});

test('M02 the dates chosen here are used in the trip, and the trip is still open',async({page})=>{
 await serve(page);await page.goto('/trips/lake');await expect(page.getByText('Thu 03.10.30')).toBeVisible();
 await page.getByRole('button',{name:'Clara Example: your account'}).click();await page.getByLabel('Dates').selectOption('iso');
 await page.getByRole('button',{name:'Back to Lake weekend'}).click();await expect(page.getByText('Thu 2030-10-03')).toBeVisible();
});

test('M03 a trip list left without a connection comes back by itself',async({page})=>{
 const state=await serve(page,{stored:trust});
 await page.goto('/trips/lake');await expect(page.getByText('Thu 03.10.30')).toBeVisible();
 state.down=true;await page.reload();await expect(page.getByText('Thu 03.10.30')).toBeVisible();
 await page.getByRole('button',{name:'Switch trip, current: Lake weekend'}).first().click();
 state.down=false;await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await expect(page.locator('.trip-card')).toBeVisible();await expect(page.getByRole('banner').getByText(me.email)).toBeVisible();
});
