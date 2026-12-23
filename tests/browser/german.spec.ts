import {test,expect,type Page} from '@playwright/test';
type User={id:string;name:string;email:string;admin:boolean;language?:string};
const clara:User={id:'u1',name:'Clara',email:'clara@example.com',admin:false},ben:User={id:'u2',name:'Ben',email:'ben@example.com',admin:false};
const trip={id:'t',name:'Herbst',currency:'EUR',start:'2020-10-01',end:'2020-10-08',version:0,archived:false,families:[{id:'a',name:'A',version:0},{id:'b',name:'B',version:0}],people:[],events:[],shopping:[],expenses:[],payments:[],receipts:[],activity:[]};
/** A server that knows who is signed in. `sent` collects what the app writes. */
async function serve(page:Page,users:User[],signedIn:User|null=null){
 const state={me:signedIn,sent:[] as {path:string;body:any}[],down:false,hold:null as Promise<void>|null};
 await page.route('**/api/v1/**',async route=>{
  const path=new URL(route.request().url()).pathname.replace('/api/v1',''),method=route.request().method(),body=route.request().postDataJSON?.();
  if(state.down)return route.abort('internetdisconnected');
  if(state.hold)await state.hold;
  if(method!=='GET')state.sent.push({path,body});
  let status=200,data:unknown={ok:true};
  if(path==='/me'&&method==='PUT'){const {language,...me}=state.me!;const next=body.language===undefined?language:body.language;state.me={...me,name:body.name,...(next?{language:next}:{})};data=state.me;}
  else if(path==='/me')data=state.me;
  else if(path==='/auth/verify'){const user=users.find(u=>u.email===body.email);if(body.code==='999999'){status=401;data={error:'Too many wrong codes',code:'SIGN_IN_LOCKED'};}else if(body.code==='000000'||!user){status=401;data={error:'Invalid or expired code',code:'SIGN_IN_CODE_INVALID'};}else{state.me=user;data=user;}}
  else if(path==='/auth/request'&&body.email==='busy@example.com'){status=429;data={error:'Rate limit exceeded, retry in 15 minutes',code:'RATE_LIMITED'};}
  else if(path==='/auth/logout')state.me=null;
  else if(path==='/config')data={signupOpen:false};
  else if(path==='/invites')data=[];
  else if(path==='/trips')data=[{id:trip.id,name:trip.name,currency:'EUR',start:trip.start,end:trip.end,archived:false,settle:{valid:true,open:true,overdueDays:2}}];
  else if(path==='/trips/t')data={trip,role:'member',members:[]};
  else if(path==='/trips/t/commands')data={trip:{...trip,version:1},role:'member',members:[]};
  await route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
 });
 return state;
}
/** Everything the page ever showed, to catch a flash of the wrong language. Before the app starts the page is empty. */
const record=(page:Page)=>page.addInitScript(()=>{
 const seen=(window as any).seen=new Set<string>();
 new MutationObserver(()=>{seen.add(`${document.documentElement.lang}|${document.body?.innerText??''}`);}).observe(document,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['lang']});
});
const seen=(page:Page)=>page.evaluate(()=>[...(window as any).seen as Set<string>].join('\n'));
const signIn=async(page:Page,email:string)=>{
 await page.locator('input[type=email]').fill(email);await page.locator('.auth-content form .text-button').click();
 await page.locator('.code-input').fill('123456');await page.locator('.auth-content form button[type=submit]').click();
 await expect(page.locator('.trip-list')).toBeVisible();
};

test.describe('on a German device',()=>{
 test.use({locale:'de-DE'});
 test('signing in is German from the first paint',async({page})=>{
  await record(page);let go=()=>{};const state=await serve(page,[clara]);state.hold=new Promise(r=>go=r);
  await page.goto('/');
  await expect(page.getByText('Deine Reise wird geladen…')).toBeVisible();await expect(page.locator('html')).toHaveAttribute('lang','de');
  go();state.hold=null;
  await expect(page.getByRole('heading',{name:'Gute Reisen werden fair geteilt.'})).toBeVisible();await expect(page).toHaveTitle('Splitfairy — Damit wir fair teilen');
  await page.getByRole('button',{name:'Code per E-Mail senden'}).click();
  await expect(page.getByRole('alert')).toHaveText('Gib die E-Mail-Adresse ein, an die du eingeladen wurdest.');
  await page.getByLabel('E-Mail-Adresse').fill('busy@example.com');await page.getByRole('button',{name:'Code per E-Mail senden'}).click();
  await expect(page.getByRole('alert')).toHaveText('Zu viele Versuche. Bitte warte eine Weile und versuch es dann noch einmal.');
  await page.getByLabel('E-Mail-Adresse').fill(clara.email);await page.getByRole('button',{name:'Ich habe schon einen Code'}).click();
  await page.getByLabel('Dein sechsstelliger Code').fill('000000');await page.getByRole('button',{name:'Anmelden'}).click();
  await expect(page.getByRole('alert')).toContainText('Der Code hat nicht geklappt.');
  await page.getByLabel('Dein sechsstelliger Code').fill('999999');await page.getByRole('button',{name:'Anmelden'}).click();
  await expect(page.getByRole('alert')).toHaveText('Zu viele falsche Codes für diese Adresse. Warte bis zu einer Stunde oder bitte den Administrator um einen Anmeldelink.');
  await page.getByRole('button',{name:'Neuen Code senden'}).click();
  await expect(page.locator('.auth-content').getByRole('status')).toContainText('Wenn nichts ankommt, versuch es später noch einmal');
  await page.getByLabel('Dein sechsstelliger Code').fill('123456');await page.getByRole('button',{name:'Anmelden'}).click();
  await expect(page.getByRole('heading',{name:'Hallo, Clara.'})).toBeVisible();
  await expect(page.locator('.trip-card')).toContainText('Seit 2 Tagen überfällig · abrechnen');await expect(page.locator('.date-block small')).toHaveText('Okt');
  expect(await seen(page)).not.toMatch(/^en\|\S|Gathering|Good trips|Email address|Your trips/m);
 });
 test('an account that chose English gets English, and never a German frame on the next start',async({page})=>{
  const state=await serve(page,[{...clara,language:'en'},ben]);
  await page.goto('/');await signIn(page,clara.email);
  await expect(page.getByRole('heading',{name:'Hello, Clara.'})).toBeVisible();await expect(page.locator('html')).toHaveAttribute('lang','en');
  await record(page);await page.reload();await expect(page.getByRole('heading',{name:'Hello, Clara.'})).toBeVisible();
  expect(await seen(page)).not.toMatch(/^de\|\S|geladen|Gute Reisen/m);
  // The session ends without a sign-out: still the same person's device.
  state.me=null;await page.reload();await expect(page.getByRole('heading',{name:/Good trips are/})).toBeVisible();
  // Someone else signs in here; they never chose, so the device decides.
  await signIn(page,ben.email);await expect(page.getByRole('heading',{name:'Hallo, Ben.'})).toBeVisible();await expect(page.locator('html')).toHaveAttribute('lang','de');
  await signOut(page,'Abmelden');await expect(page.getByRole('heading',{name:/Gute Reisen/})).toBeVisible();
 });
 test('typed amounts say how they were read, and only clear ones are sent',async({page})=>{
  const state=await serve(page,[clara],clara);
  await page.goto('/trips/t/settle');
  const form=page.locator('form.inline-form'),amount=form.locator('input[inputmode=decimal]');
  await form.locator('select').nth(0).selectOption('a');await form.locator('select').nth(1).selectOption('b');
  await expect(amount).toHaveAttribute('placeholder','25,00');
  await amount.fill('1.234');await expect(form.getByRole('status')).toContainText('„1.234“ ist nicht eindeutig. Schreib 1234 für 1.234,00');
  await form.locator('button[type=submit]').click();await expect(form.getByRole('alert')).toBeVisible();expect(state.sent.filter(s=>s.path.endsWith('commands'))).toHaveLength(0);
  await amount.fill('1.234,5');await expect(form.getByRole('status')).toContainText('Verstanden: 1.234,50');
  await form.locator('button[type=submit]').click();
  await expect.poll(()=>state.sent.find(s=>s.path.endsWith('commands'))?.body.value.amount).toBe(123450);
 });
});
const signOut=async(page:Page,name:string)=>{page.once('dialog',d=>void d.accept());await page.locator('.account-row').getByRole('button',{name}).click();};

test.describe('on an English device',()=>{
 test.use({locale:'en-GB'});
 test('the language is chosen with the name, follows the account and works offline',async({page})=>{
  const state=await serve(page,[{...clara,isNew:true} as User,ben]);
  await page.goto('/');await signIn(page,clara.email);
  const sheet=page.getByRole('dialog');
  await expect(sheet.getByLabel('Language')).toHaveValue('en');await expect(sheet.getByText('For the app and the emails you get.')).toBeVisible();
  await sheet.getByLabel('Language').selectOption('');await expect(sheet.getByText('Emails come in English until you choose a language here.')).toBeVisible();await sheet.getByLabel('Language').selectOption('de');
  // Nothing changes until it is saved.
  await expect(sheet.getByRole('heading')).toHaveText('What should we call you?');
  await sheet.getByRole('button',{name:'Continue'}).click();
  await expect.poll(()=>state.sent.at(-1)).toEqual({path:'/me',body:{name:'Clara',language:'de'}});
  await expect(page.getByText('Willkommen, Clara!')).toBeVisible();await expect(page.getByRole('heading',{name:'Hallo, Clara.'})).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang','de');
  // Without a connection the start is still German.
  await record(page);state.down=true;await page.reload();
  await expect(page.getByRole('heading',{name:/Gute Reisen/})).toBeVisible();expect(await seen(page)).not.toMatch(/^en\|\S|Gathering|Good trips/m);
  state.down=false;await page.reload();await expect(page.getByRole('heading',{name:'Hallo, Clara.'})).toBeVisible();
  // Signing out forgets it; the next person is not greeted in someone else's language.
  await signOut(page,'Abmelden');await expect(page.getByRole('heading',{name:/Good trips are/})).toBeVisible();
  await signIn(page,ben.email);await expect(page.getByRole('heading',{name:'Hello, Ben.'})).toBeVisible();
 });
 test('a second tab follows',async({context,page})=>{
  const german={...clara,language:'de'};await serve(page,[german],clara);await page.goto('/');await expect(page.getByRole('heading',{name:'Hello, Clara.'})).toBeVisible();
  const other=await context.newPage();await serve(other,[german],german);await other.goto('/');await expect(other.getByRole('heading',{name:'Hallo, Clara.'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Hallo, Clara.'})).toBeVisible();
 });
});
