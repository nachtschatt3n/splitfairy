import AxeBuilder from '@axe-core/playwright';
import {expect,test,type Page} from '@playwright/test';

const me={id:'u1',name:'Clara Example',email:'clara@example.invalid',admin:false},other={id:'u2',name:'Dora Sample',email:'dora@example.invalid',admin:false};
const trust={'splitfairy-personal-device':me.id};
const trip={id:'lake',name:'Lake weekend',currency:'EUR',start:'2026-10-01',end:'2026-10-05',version:1,archived:false,families:[],people:[],events:[{id:'e',title:'Picnic',date:'2030-10-03',kind:'lunch',owner:'',notes:'',participants:[],version:1}],shopping:[],expenses:[],payments:[],receipts:[],activity:[]};
async function serve(page:Page,{stored={},user=me}:{stored?:Record<string,string>;user?:typeof me&{language?:string}}={}){
 const state={role:'member',members:[] as object[],user:user as (typeof me&{language?:string})|null,down:false,refuse:false,sent:[] as object[],held:null as {what:string;fail:boolean;arrived:boolean;gate:Promise<void>}|null};
 await page.addInitScript(values=>{
  if(sessionStorage.getItem('test-seeded'))return;
  sessionStorage.setItem('test-seeded','yes');
  for(const [key,value] of Object.entries(values))localStorage.setItem(key,value);
 },stored);
 await page.route('**/api/v1/**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname.replace('/api/v1',''),put=request.method()==='PUT',held=state.held?.what===`${request.method()} ${path}`?state.held:null;
  if(state.down)return route.abort('internetdisconnected');
  if(path.endsWith('/events'))return route.fulfill({status:204});
  if(path==='/me'&&put){
   const body=request.postDataJSON();state.sent.push(body);
   if(state.refuse)return route.fulfill({status:500,json:{error:'Unavailable'}});
   const {language,...rest}=state.user!,next=body.language===undefined?language:body.language;
   state.user={...rest,name:body.name,...(next?{language:next}:{})};
  }
  const mine=state.user?.id===me.id,json=path==='/me'?state.user:path==='/invites'||path==='/me/tokens'?[]:path==='/config'?{signupOpen:true}:path==='/trips'?request.method()==='POST'?trip:mine?[trip]:[]:path==='/trips/lake'?{trip,role:state.role,members:state.members}:{ok:true};
  if(held){state.held=null;held.arrived=true;await held.gate;return held.fail?route.abort('timedout'):route.fulfill({json});}
  if(path==='/auth/logout')state.user=null;
  if(path==='/me/tokens'&&request.method()==='POST')return route.fulfill({json:{id:'k',name:'Laptop',prefix:'sfp_x',token:'sfp_example',createdAt:'2026-10-01T00:00:00Z',lastUsedAt:null}});
  return route.fulfill({json});
 });
 return state;
}
const title=(page:Page,name='Your account')=>page.getByRole('heading',{name,level:1});
const TEXT={
 en:{title:'Your account',sections:['About you','Display on this device','Improve the app','This device','App version','Feedback','AI assistants & access tokens','Sign out'],name:'Your name',language:'Language',dates:'Dates',times:'Times',
  offline:'Allow offline access on this personal device',shared:'Shared device: your trips are not saved here',personal:'Personal device: trips you open are saved here',save:'Save',saved:'Saved.',check:'Check for a new version',failed:'Could not check.',signOut:'Sign out',back:'Back to your trips',open:'Clara Example, clara@example.invalid: your account'},
 de:{title:'Dein Konto',sections:['Über dich','Anzeige auf diesem Gerät','App verbessern','Dieses Gerät','App-Version','Feedback','KI-Assistenten & Zugriffstoken','Abmelden'],name:'Dein Name',language:'Sprache',dates:'Datum',times:'Uhrzeit',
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

test.describe('an answer that comes too late',()=>{
 test.setTimeout(60_000);
 /** Keeps back the next answer to one request, until `release` has let it reach the page and take effect. */
 const hold=(page:Page,state:Awaited<ReturnType<typeof serve>>,what:string,fail=false)=>{
  let open=()=>{};const held={what,fail,arrived:false,gate:new Promise<void>(done=>{open=done;})};state.held=held;
  return {arrived:()=>expect.poll(()=>held.arrived).toBe(true),release:async()=>{
   const matches=(r:{url():string;method():string})=>`${r.method()} ${new URL(r.url()).pathname.replace('/api/v1','')}`===what;
   const done=fail?page.waitForEvent('requestfailed',matches):page.waitForResponse(r=>matches(r.request()));
   open();await done;await page.evaluate(()=>new Promise(r=>setTimeout(r,200)));}};
 };
 const signOut=async(page:Page)=>{await page.getByRole('button',{name:'Sign out',exact:true}).last().click();await expect(page.getByLabel('Email address')).toBeVisible();};
 const signIn=async(page:Page,state:Awaited<ReturnType<typeof serve>>,user=other,isNew=false)=>{
  await page.route('**/api/v1/auth/verify',route=>{state.user=user;return route.fulfill({json:{...user,isNew}});});
  await page.getByLabel('Email address').fill(user.email);await page.getByRole('button',{name:'I already have a code'}).click();
  await page.getByLabel('Your six-digit code').fill('123456');await page.getByRole('button',{name:'Sign in',exact:true}).click();
 };
 const language=(page:Page)=>page.evaluate(()=>[localStorage.getItem('splitfairy-language'),document.documentElement.lang]);
 const banner=(page:Page)=>page.getByRole('banner');

 for(const next of ['nobody','somebody else','the same person again'])test(`M03 saving name and language changes nothing once ${next} is signed in`,async({page})=>{
  const state=await serve(page);await page.goto('/account');
  await page.getByLabel('Your name').fill('Clara Late');await page.getByLabel('Language').selectOption('de');
  const save=hold(page,state,'PUT /me');await page.getByRole('button',{name:'Save',exact:true}).click();await save.arrived();
  await signOut(page);
  const user=next==='somebody else'?other:me;
  if(next!=='nobody'){await signIn(page,state,user);await expect(banner(page).getByText(user.email)).toBeVisible();}
  await save.release();
  expect(await language(page)).toEqual([null,'en']);await expect(page.getByText('Clara Late')).toHaveCount(0);
  if(next==='nobody')return expect(page.getByLabel('Email address')).toBeVisible();
  await expect(banner(page).getByText(user.name)).toBeVisible();
  await banner(page).getByRole('button',{name:user.email}).click();await expect(page.getByLabel('Your name')).toHaveValue(user.name);await expect(page.getByText(user.email).first()).toBeVisible();
 });

 test('M03 the first question about the name changes nothing for the next person, whose own stays open',async({page})=>{
  const state=await serve(page);state.user=null;await page.goto('/trips');await signIn(page,state,me,true);
  const sheet=page.getByRole('dialog',{name:'What should we call you?'}),name=sheet.getByLabel('Your name');
  await name.fill('Clara Late');await sheet.getByLabel('Language').selectOption('de');
  const save=hold(page,state,'PUT /me');await sheet.getByRole('button',{name:'Continue'}).click();await save.arrived();
  await sheet.getByRole('button',{name:'Close'}).click();await signOut(page);await signIn(page,state,other,true);await expect(name).toHaveValue(other.name);
  await save.release();
  await expect(name).toHaveValue(other.name);await expect(banner(page).getByText(other.email)).toBeVisible();expect(await language(page)).toEqual([null,'en']);
 });

 test('M03 a trip list that fails after a change of account signs nobody out',async({page})=>{
  const state=await serve(page),list=hold(page,state,'GET /trips',true);await page.goto('/account');await list.arrived();
  await signOut(page);await signIn(page,state);await expect(banner(page).getByText(other.email)).toBeVisible();
  await list.release();
  await expect(banner(page).getByText(other.email)).toBeVisible();
 });

 test('M03 a second sign-out does not take the next person out',async({page})=>{
  const state=await serve(page);await page.goto('/account');
  const button=page.getByRole('region',{name:'Sign out'}).getByRole('button',{name:'Sign out'}),second=hold(page,state,'POST /auth/logout');
  // The first request is kept back, the second goes through.
  await button.click();await second.arrived();await button.click();await expect(page.getByLabel('Email address')).toBeVisible();
  await signIn(page,state);await expect(banner(page).getByText(other.email)).toBeVisible();
  await page.evaluate(id=>localStorage.setItem('splitfairy-personal-device',id),other.id);
  await second.release();
  await expect(banner(page).getByText(other.email)).toBeVisible();expect(await page.evaluate(()=>localStorage.getItem('splitfairy-personal-device'))).toBe(other.id);
 });

 test('M03 trips asked for or created before a change of account do not appear after it',async({page})=>{
  const state=await serve(page);await page.goto('/trips');await page.locator('.trip-card').click();await expect(page.getByText('Thu 03.10.30')).toBeVisible();
  const list=hold(page,state,'GET /trips');await page.goBack();await list.arrived();
  await signOut(page);await signIn(page,state);await expect(banner(page).getByText(other.email)).toBeVisible();await list.release();
  await expect(page.locator('.trip-card')).toHaveCount(0);
  await signOut(page);await signIn(page,state,me);await expect(page.locator('.trip-card')).toBeVisible();
  await page.getByRole('button',{name:'Create a vacation'}).click();const sheet=page.getByRole('dialog');await sheet.getByRole('textbox').first().fill('Lake weekend');
  const create=hold(page,state,'POST /trips');await sheet.locator('button[type=submit]').click();await create.arrived();await sheet.getByRole('button',{name:'Close'}).click();
  await signOut(page);await signIn(page,state);await expect(banner(page).getByText(other.email)).toBeVisible();await create.release();
  await expect(page.locator('.trip-card')).toHaveCount(0);await expect(page).toHaveURL(/\/trips$/);await expect(banner(page).getByText(other.email)).toBeVisible();
 });

 /** The People section of the trip, opened by an organizer. */
 const people=async(page:Page,state:Awaited<ReturnType<typeof serve>>)=>{
  Object.assign(state,{role:'organizer',members:[{email:me.email,role:'organizer',joined:true},{email:private_,role:'member',joined:true}]});
  await page.goto('/trips/lake/people');await expect(page.getByText(private_)).toBeVisible();
 };
 const private_='elm.private@example.invalid';
 const promote=(page:Page)=>page.getByRole('button',{name:'Make organizer'}).click();

 for(const fail of [false,true])test(`M03 what a change of role came to, ${fail?'a failure':'a success'}, is not told to the next person`,async({page})=>{
  const state=await serve(page);await people(page,state);
  const change=hold(page,state,`PUT /trips/lake/members/${encodeURIComponent(private_)}`,fail);await promote(page);await change.arrived();
  await signOut(page);await signIn(page,state);await expect(banner(page).getByText(other.email)).toBeVisible();await change.release();
  await expect(page.getByText(private_)).toHaveCount(0);await expect(page.locator('.toast')).toHaveCount(0);await expect(banner(page).getByText(other.email)).toBeVisible();
 });

 test('M03 a message goes with the person it was for',async({page})=>{
  const state=await serve(page);state.user=null;await page.goto('/trips');await signIn(page,state,me,true);
  await page.getByRole('dialog',{name:'What should we call you?'}).getByRole('button',{name:'Continue'}).click();await expect(page.getByText('Welcome, Clara!')).toBeVisible();
  await signOut(page);await expect(page.getByText('Welcome, Clara!')).toHaveCount(0);
  await signIn(page,state,me);await expect(banner(page).getByText(me.email)).toBeVisible();
  await people(page,state);await promote(page);await expect(page.locator('.toast')).toHaveText(`${private_} is now an organizer.`);
  await signOut(page);await expect(page.getByText(private_)).toHaveCount(0);
  // An ended session still says so.
  await signIn(page,state,me);await people(page,state);await promote(page);await expect(page.locator('.toast')).toBeVisible();
  await page.route('**/api/v1/trips/lake',route=>route.fulfill({status:401,json:{error:'Sign in again'}}));await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect(page.getByLabel('Email address')).toBeVisible();await expect(page.getByText(/sign in again/i)).toBeVisible();await expect(page.getByText(private_)).toHaveCount(0);
 });

 test('M03 a trip deleted before signing out does not close the one opened after it',async({page})=>{
  page.on('dialog',dialog=>void dialog.accept());
  const state=await serve(page);await people(page,state);await page.getByRole('button',{name:'Edit trip'}).click();
  const gone=hold(page,state,'DELETE /trips/lake');await page.getByRole('button',{name:'Delete trip'}).click();await gone.arrived();
  await page.getByRole('dialog').getByRole('button',{name:'Close'}).click();await signOut(page);await signIn(page,state,me);await page.locator('.trip-card').click();await expect(page.getByText('Thu 03.10.30')).toBeVisible();
  await gone.release();
  await expect(page.getByText('Thu 03.10.30')).toBeVisible();await expect(page).toHaveURL(/\/trips\/lake/);await expect(page.locator('.toast')).toHaveCount(0);
 });

 test('M03 files that were still to be sent are not sent by the next person',async({page})=>{
  const sent:string[]=[];page.on('request',r=>{if(r.method()==='POST'&&/\/stays\/[^/]+\/files|\/receipts$/.test(new URL(r.url()).pathname))sent.push(new URL(r.url()).pathname);});
  const state=await serve(page);await page.goto('/trips/lake');await expect(page.getByText('Thu 03.10.30')).toBeVisible();
  await page.getByRole('button',{name:'Add new'}).click();await page.getByRole('dialog').getByRole('button',{name:/scan/i}).click();
  const picture=Buffer.from(await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=8;return c.toDataURL('image/png').split(',')[1];}),'base64');
  await page.getByRole('dialog').locator('input[type=file]').last().setInputFiles(['one.png','two.png'].map(name=>({name,mimeType:'image/png',buffer:picture})));
  await page.getByRole('dialog').getByRole('button',{name:'Separate receipts'}).click();
  const first=hold(page,state,'POST /trips/lake/receipts');await page.getByRole('dialog').locator('.scan-form > button').click();await first.arrived();
  await page.getByRole('dialog').getByRole('button',{name:'Close'}).click();await signOut(page);await signIn(page,state);await expect(banner(page).getByText(other.email)).toBeVisible();
  await first.release();await page.waitForTimeout(500);
  expect(sent).toHaveLength(1);await expect(page.locator('.toast')).toHaveCount(0);
 });

 test('M03 only the person who is new is asked for a name',async({page})=>{
  const state=await serve(page);state.user=null;await page.goto('/trips');
  const list=hold(page,state,'GET /trips');await signIn(page,state,me,true);await list.arrived();
  await signOut(page);await signIn(page,state);await expect(banner(page).getByText(other.email)).toBeVisible();await list.release();
  await expect(page.getByRole('dialog')).toHaveCount(0);await expect(banner(page).getByText(other.email)).toBeVisible();
 });
});

for(const [how,back] of [['Try again',(page:Page)=>page.getByRole('button',{name:'Try again'}).click()],['the connection itself',(page:Page)=>page.evaluate(()=>{window.dispatchEvent(new Event('online'));})]] as const)
 for(const signedIn of [true,false])test(`M03 after offline access was switched off, ${how} still leads to ${signedIn?'the person':'the sign-in'}`,async({page})=>{
  const state=await serve(page,{stored:trust});state.down=true;await page.goto('/account');
  const box=page.getByRole('checkbox',{name:/Allow offline access/});await box.click();await expect(box).not.toBeChecked();
  // Whatever draws the page again keeps it.
  await page.getByLabel('Times').selectOption('12h');await expect(title(page)).toBeVisible();
  state.down=false;if(!signedIn)state.user=null;await back(page);
  if(signedIn)await expect(page.getByLabel('Your name')).toHaveValue(me.name);else await expect(page.getByLabel('Email address')).toBeVisible();
  expect(await page.evaluate(()=>localStorage.getItem('splitfairy-personal-device'))).toBeNull();
 });
