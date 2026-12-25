import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {expect,test as base,type Page} from '@playwright/test';
import sharp from 'sharp';
import {build} from 'vite';
import {createApp} from '../../apps/server/src/app.js';
import {Store} from '../../apps/server/src/store.js';
import {fixedErrors} from '../../apps/web/src/i18n/errors.js';
import {ERRORS} from '../../packages/domain/src/errors.js';
import type {Trip} from '../../packages/domain/src/model.js';
import {REPORT_LIMITS,type Screen} from '../../packages/domain/src/reports.js';
import {expense,scanned} from '../support/currency-trip.js';
import {PICTURED} from '../support/picture-screens.js';
import {iso} from './helpers.js';

/*
 * The picture of a report, in the built app under its real content policy. The page comes from the server under test, and
 * the data from a second server in this process, so that every screen can be filled with marked names, amounts and notes.
 */
const me={id:'me',name:'Zyxmark Person',email:'zyxmark@example.invalid',admin:true},friend={id:'friend',name:'Zyxmark Friend',email:'zyxfriend@example.invalid',admin:false};
/** Two trips that differ in nothing but what is private: names, notes, amounts, airline, what is packed, and links to Wise. */
const VARIANTS={
 one:{word:'Zyxmark',total:765432,other:43219,airline:'LH 1172',packed:1,wise:true},
 two:{word:'Quovent',total:918273,other:56784,airline:'TP 575',packed:2,wise:false},
};
type Variant=keyof typeof VARIANTS;
type Language='en'|'de';
/** What must be nowhere in a copy. The names are examples of the app, so only their not being fixed hides them. */
const EXAMPLES=['Casa das Dunas','Linden car','Auto Müller','The Millers','Familie Müller','Tasca do Chico'];
const MARKS=/zyx|quovent|7[.,]?654|765432|9[.,]?182|918273|432[.,]19|43219|567[.,]84|56784|LH.?1172|TP.?575|Lufthansa|TAP|wise|example\.invalid|\/api\/|blob:|https?:\/\/(?!www\.w3\.org\/)/i;

function fill(trip:Trip,variant:Variant):Trip{
 const {word,total,other,airline,packed}=VARIANTS[variant],w=(rest:string)=>`${word} ${rest}`,all=[{id:'ana',weight:1},{id:'ben',weight:1}],at=new Date().toISOString();
 const cost=(id:string,title:string,amount:number,family='cedar',more:object={})=>({...expense(amount,{id,title,date:iso(0),notes:w('note'),...more},[[family,amount]]),allocations:[{personId:'ana',familyId:'cedar',amount:Math.ceil(amount/2)},{personId:'ben',familyId:'elm',amount:Math.floor(amount/2)}],authorId:me.id});
 return {...trip,
  families:[{id:'cedar',name:'The Millers',version:1},{id:'elm',name:'Familie Müller',version:1},{id:'fir',name:w('solo'),solo:true,version:1}],
  people:[{id:'ana',name:w('Ana'),familyId:'cedar',weight:1,email:me.email,version:1},{id:'ben',name:w('Ben'),familyId:'elm',weight:1,email:friend.email,version:1},{id:'cy',name:w('Cy'),familyId:'fir',weight:.5,email:'',version:1}],
  events:[{id:'meal',title:w('meal'),date:iso(0),time:'19:35',kind:'dinner',owner:w('cook'),notes:w('note'),recipeUrl:'https://zyxmark.example.invalid/recipe',participants:all,version:1},
   {id:'place',title:'Tasca do Chico',date:iso(0),time:'20:05',kind:'restaurant',address:w('street 7'),owner:'',notes:w('note'),participants:all,version:1}],
  shopping:[{id:'s1',text:w('bread'),eventId:'meal',buyerId:null,done:false,boughtBy:null,version:1},{id:'s2',text:w('milk'),eventId:null,buyerId:'cedar',done:true,boughtBy:'cedar',version:1}],
  gear:[1,2,3].map(n=>({id:`g${n}`,text:w(`tent ${n}`),familyId:'cedar',quantity:n,note:w('note'),transportId:'car',route:['car'],packed:n<=packed,version:1})) as Trip['gear'],
  transport:[{id:'car',name:'Linden car',kind:'car',familyId:'cedar',note:w('note'),version:1},{id:'van',name:'Auto Müller',kind:'car',familyId:'elm',note:'',version:1},{id:'jet',name:w('flight'),kind:'plane',familyId:null,note:w('note'),version:1}],
  stays:[{id:'house',name:'Casa das Dunas',address:w('street 5'),from:iso(-1),to:iso(3),checkIn:'16:00',checkOut:'10:00',note:w('note'),url:'https://zyxmark.example.invalid/',guests:all,expenseId:'x1',version:1,schedule:[]}] as unknown as Trip['stays'],
  legs:[{id:'fly',transportId:'jet',from:w('A'),to:w('B'),departDate:iso(0),departTime:'07:15',arriveDate:iso(0),arriveTime:'09:45',people:['ana','ben'],note:w('note'),flightNo:airline,version:1}],
  expenses:[cost('x1',w('house'),total,'cedar',{category:'stay'}),cost('x2',w('dinner'),other),cost('x3',w('dinner'),other,'cedar',{notes:''}),cost('x4',w('back'),-1234,'elm',{category:'other'})] as Trip['expenses'],
  payments:[{id:'p1',from:'elm',to:'cedar',amount:1000+total%100,date:iso(0),authorId:me.id,version:1}],
  receipts:[scanned({id:'r1',merchant:w('shop'),total:other,items:[{label:w('item'),amount:other}],date:iso(0),authorId:me.id}),scanned({id:'r2',status:'failed',merchant:w('shop'),error:w('reason'),authorId:me.id})] as unknown as Trip['receipts'],
  photos:[{id:'f1',stayId:'house',authorId:me.id,author:w('Ana'),at},{id:'f2',stayId:'house',authorId:friend.id,author:w('Ben'),at}],
  files:[{id:'d1',stayId:'house',name:w('booking.pdf'),mime:'application/pdf',size:12345,authorId:me.id,author:w('Ana'),at}],
  activity:[{id:'a1',actor:w('Ana'),description:w('did it'),at}] as Trip['activity'],
 };
}

type World={state:{signedIn:boolean;refuse:boolean};use:(variant:Variant)=>void;name:(name:string)=>void;open:(section?:string)=>Promise<void>;path:string};
const test=base.extend<{world:World},{bundle:string}>({
 /** The module with every catalogue, as a script of its own: the app gives nothing of it to the page. */
 bundle:[async({},use)=>{
  const dir=mkdtempSync(join(tmpdir(),'sf-picture-')),entry=join(dir,'entry.ts'),web=resolve('apps/web/src');
  writeFileSync(entry,`import.meta.glob('/apps/web/src/i18n/*.tsx',{eager:true});export * from '${web}/picture.ts';`);
  // Vite marks the whole process as production, which the server below would read.
  const mode=process.env.NODE_ENV;
  const made=await build({configFile:false,root:resolve('.'),logLevel:'error',publicDir:false,define:{'process.env.NODE_ENV':'"production"'},build:{write:false,lib:{entry,name:'sfPicture',formats:['iife']}}});
  if(mode===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=mode;
  const output=(Array.isArray(made)?made[0]:made) as {output:{type:string;code?:string}[]};
  await use(output.output.find(x=>x.type==='chunk')!.code!);
  rmSync(dir,{recursive:true});
 },{scope:'worker'}],
 world:async({page},use)=>{
  const dataDir=mkdtempSync(join(tmpdir(),'sf-picture-')),store=new Store(new DatabaseSync(':memory:'));
  for(const user of [me,friend])store.addUser(user);
  store.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update('synthetic').digest('hex'),me.id,Date.now()+6_000_000);
  const app=await createApp({store,dataDir,adminEmail:me.email,secret:'synthetic test configuration only',startWorker:false,sendMail:async()=>{}});
  const id=store.createTrip(me,'Zyxmark trip',iso(-1),iso(3),'coast',false,'EUR').id;
  store.db.prepare('INSERT INTO memberships(trip_id,email,role) VALUES(?,?,?)').run(id,friend.email,'member');
  const empty=store.getTrip(me,id),state={signedIn:true,refuse:false};let variant:Variant='one';
  const world:World={state,path:`/trips/${id}`,name:name=>{store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify({...fill(empty,variant),name}),id);},use:next=>{variant=next;store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify({...fill(empty,next),name:`${VARIANTS[next].word} trip`}),id);},
   open:async(section='')=>{await page.goto(section==='trips'?'/trips':`/trips/${id}${section&&`/${section}`}`);await expect(page.locator('.page-heading,.trip-list-head').first()).toBeVisible();}};
  world.use('one');
  await page.route('**/api/v1/**',async route=>{
   const request=route.request(),url=new URL(request.url()),body=request.postData(),is=(end:RegExp)=>end.test(url.pathname);
   if(is(/\/events$/))return route.fulfill({status:204});
   if(is(/\/(image|photos\/[^/]+)$/))return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="100%" height="100%" fill="#9a9f9c"/></svg>'});
   if(is(/\/me\/wise-links$/))return route.fulfill({json:VARIANTS[variant].wise?[{id:'w1',tripId:id,expenseId:'x1',reference:'CARD-zyxmark',date:iso(0),amount:-765432,currency:'EUR'}]:[]});
   if(is(/\/auth\/verify$/)){state.signedIn=true;return route.fulfill({json:{...me,isNew:true}});}
   if(!state.signedIn&&is(/\/me$/))return route.fulfill({status:401,json:{error:ERRORS.SIGN_IN_REQUIRED,code:'SIGN_IN_REQUIRED'}});
   if(state.refuse&&is(/\/invites$/)&&body)return route.fulfill({status:400,json:{error:ERRORS.ALREADY_MEMBER,code:'ALREADY_MEMBER'}});
   const reply=await app.inject({method:request.method() as 'GET',url:url.pathname+url.search,headers:{cookie:'splitfairy_session=synthetic',...(body?{'content-type':'application/json'}:{})},...(body?{payload:body}:{})});
   await route.fulfill({status:reply.statusCode,contentType:'application/json',body:reply.payload});
  });
  await use(world);
  await page.unrouteAll({behavior:'ignoreErrors'});await app.close();store.db.close();rmSync(dataDir,{recursive:true});
 },
});
test.use({serviceWorkers:'block',trace:'off',screenshot:'off',actionTimeout:8000});

const load=async(page:Page,bundle:string)=>{if(!await page.evaluate(()=>'sfPicture' in window))await page.evaluate(`${bundle};window.sfPicture=sfPicture;0`);};
/** The copy as the page would be drawn from it, without its styles. */
const copyOf=async(page:Page,bundle:string)=>{await load(page,bundle);return page.evaluate(()=>new XMLSerializer().serializeToString((window as any).sfPicture.maskedCopy()));};
const textsOf=(copy:string)=>copy.replace(/<[^>]*>/g,'\n').split('\n').map(x=>x.trim()).filter(Boolean);
async function pictureOf(page:Page,bundle:string){
 await load(page,bundle);
 const data=await page.evaluate(async()=>{const blob:Blob|null=await (window as any).sfPicture.takePicture();if(!blob)return null;return [...new Uint8Array(await blob.arrayBuffer())];});
 return data&&Buffer.from(data);
}

/** The fields that stick out of what they are in, when the copy is laid out like the page. */
const stickingOut=(page:Page)=>page.evaluate(()=>{const copy:SVGSVGElement=(window as any).sfPicture.maskedCopy();document.body.append(copy);
 const right=(e:Element)=>e.getBoundingClientRect().right,out=[...copy.querySelectorAll('input,select,textarea')].filter(e=>right(e)>right(e.parentElement!)+1).map(e=>e.localName);copy.remove();return out;});

/** How each screen is reached, by names that are the same in both languages. A screen without an entry does not compile. */
const dialog=(page:Page)=>page.getByRole('dialog').last();
type Way=(page:Page,world:World)=>Promise<void>;
const to=(section:string,...clicks:string[]):Way=>async(page,world)=>{await world.open(section);for(const click of clicks)await page.locator(click).filter({visible:true}).first().click();};
const edit=(name:string)=>`main .icon-button[aria-label*="${name}"]`;
const SMALL_PNG=()=>sharp({create:{width:60,height:80,channels:3,background:'#f0f'}}).png().toBuffer();
const signIn=async(page:Page,world:World)=>{world.state.signedIn=false;await page.goto('/');await page.locator('.auth-content input').fill(me.email);};
const WAYS:Record<Screen,Way|null>={
 signIn,trips:to('trips'),account:null,reports:null,crash:null,other:null,
 today:to(''),plan:to('plan'),packing:to('pack'),shopping:to('shop'),expenses:to('spend'),balances:to('settle'),people:to('people'),
 add:to('','.hero-banner .btn'),newTrip:to('trips','.trip-list-head .btn'),invite:to('people','.people-lower .btn-ghost'),tripSettings:to('people','.people-lower .settings-block .btn-secondary'),
 person:to('people','.person-row'),family:to('people','.family-title .icon-button'),
 name:async(page,world)=>{await signIn(page,world);await page.locator('.auth-content .text-button').first().click();await page.locator('.code-input').fill('123456');await page.locator('.auth-content [type=submit]').click();},
 event:to('plan',edit('Tasca do Chico')),stay:to('plan',edit('Casa das Dunas')),leg:to('plan','.tl-item.leg .icon-button'),photo:to('plan','.stay-cover'),
 transport:to('pack','.transport-chip'),packingItem:to('pack','.pack-row .icon-button:last-child'),shoppingItem:to('shop','.shop-row .icon-button'),
 newExpense:to('spend','.spend-actions .btn'),expense:to('spend','.list-row.row-button:has(.cat-stay)'),duplicate:to('spend','.twice-card button'),repayment:to('settle','.narrow-card .row-button'),
 scan:async(page,world)=>{await to('','.hero-banner .btn','.choice-grid button:nth-child(2)')(page,world);await dialog(page).locator('input[type=file]').last().setInputFiles({name:'zyxmark.png',mimeType:'image/png',buffer:await SMALL_PNG()});await expect(dialog(page).locator('img')).toBeVisible();},
 receipt:to('spend','.receipt-row .btn-secondary'),
};
const names=(Object.keys(PICTURED) as Screen[]).filter(name=>typeof PICTURED[name]==='string');
/** Opens a screen and types something private into every field of a dialog. */
async function show(page:Page,world:World,name:Screen,type=true){
 world.state.signedIn=true;await WAYS[name]!(page,world);
 if(PICTURED[name]==='dialog'){
  await expect(dialog(page)).toBeVisible();
  const fields=dialog(page).locator('input:not([type=checkbox],[type=radio],[type=file],[type=date],[type=time],[type=number],:disabled,:read-only),textarea');
  if(type)for(let i=0;i<await fields.count();i++)await fields.nth(i).fill('Zyxmark typed');
 }
 // Photos and answers that come later.
 await page.waitForLoadState('networkidle');
}
const languages=(['en','de'] as const).map(language=>({language,locale:language==='de'?'de-DE':'en-GB'}));

test('the list of ways has every screen that needs a picture',()=>{
 expect(Object.entries(WAYS).filter(([,way])=>way).map(([name])=>name).sort()).toEqual([...names].sort());
});

for(const {language,locale} of languages)test.describe(`in ${language}`,()=>{
 test.use({locale});
 test('no name, amount, note, photo, example or link to Wise is in the copy of any screen',async({page,world,bundle})=>{
  test.setTimeout(240_000);
  // High enough for a whole screen, because only the visible part is copied.
  await page.setViewportSize({width:page.viewportSize()!.width,height:4000});
  for(const name of names)await test.step(name,async()=>{
   await show(page,world,name);
   const live=await page.locator('body').innerText(),copy=await copyOf(page,bundle),texts=textsOf(copy);
   expect(copy.match(MARKS)?.[0],name).toBeUndefined();
   for(const text of EXAMPLES)expect(copy,`${name}: ${text}`).not.toContain(text);
   expect(copy,name).not.toMatch(/<(img|canvas|video|script|a [^>]*href)|(?:value|placeholder|title|alt|aria-label|href|src|name|id)=/);
   expect(copy.includes('role='),name).toBe(false);
   // Not empty either: the page has its headings and buttons.
   expect(texts.length,name).toBeGreaterThan(4);
   if(PICTURED[name]==='dialog')expect(copy,name).toMatch(/class="modal[" ]/);
   // The test itself would be worth nothing without private texts on the page.
   if(!['signIn','name','add','newTrip','invite','scan'].includes(name))expect(live+' '+(await page.locator('[role=dialog] :is(input,textarea)').evaluateAll(all=>all.map(x=>(x as HTMLInputElement).value))).join(' '),name).toMatch(/zyxmark/i);
  });
 });
 test('two trips that differ only in what is private give the same copy',async({page,world,bundle})=>{
  test.setTimeout(240_000);
  await page.setViewportSize({width:page.viewportSize()!.width,height:4000});
  // Only the bars may differ: one for each line of the text, their width rounded. Ticks stay visible, so on the packing list only the head is compared.
  const plain=(copy:string)=>copy.replace(/<x-mask.*?<\/x-mask>/g,'<x-mask/>').replace(/(<select[^>]*style="width: )\d+px/g,'$1_').split(/(?=<)/);
  const seen={} as Record<Variant,Record<string,string[]>>;
  for(const variant of ['one','two'] as const){
   world.use(variant);seen[variant]={};
   for(const name of ['trips','today','plan','shopping','expenses','balances','people','packing','expense','leg','stay','duplicate','repayment','receipt'] as const){
    await show(page,world,name,false);const copy=await copyOf(page,bundle),parts=plain(copy);
    for(const [,width] of copy.matchAll(/<(?:x-bar|select)[^>]*? style="width: ([^;]+)px/g))expect(Number(width)%48,name).toBe(0);
    seen[variant][name]=name==='packing'?parts.slice(0,parts.findIndex(x=>x.includes('class="shop-group"'))):parts;
   }
  }
  for(const name of Object.keys(seen.one))expect(seen.two[name],name).toEqual(seen.one[name]);
  for(const [name,box] of [['packing','progress'],['expenses','spend-bar'],['plan','airline-badge']])expect(seen.one[name].join(''),box).toMatch(new RegExp(`<div class="${box}"[^>]*></div>|<span class="${box}"[^>]*></span>`));
 });
 test('the name of a trip is covered when it is also a label of the app',async({page,world,bundle})=>{
  const name=language==='de'?'Küste':'Coast';world.name(name);
  for(const [screen,places] of [['trips',1],['expenses',1],['people',2],['tripSettings',2]] as const){
   await show(page,world,screen,false);
   // Written on the page, so the test looks at something.
   expect((await page.locator('[data-private]').allTextContents()).filter(x=>x===name).length,screen).toBeGreaterThanOrEqual(places);
   // In the settings of a trip the same word is once the label of a look, which is not private.
   expect(textsOf(await copyOf(page,bundle)).filter(x=>x===name),screen).toHaveLength(screen==='tripSettings'?1:0);
  }
 });
 test('a scrolled expense does not tell by its position that it is linked to Wise',async({page,world,bundle})=>{
  const seen={} as Record<Variant,string[]>;
  for(const variant of ['one','two'] as const){
   world.use(variant);seen[variant]=[];await show(page,world,'expense',false);
   await expect(dialog(page).locator('.wise-mark')).toHaveCount(VARIANTS[variant].wise?1:0);
   // Something to scroll on every window. Added to both, so it makes no difference between them.
   await dialog(page).locator('.modal-head').evaluate(head=>{const space=document.createElement('div');space.style.gridTemplateColumns='1fr';space.innerHTML='<p>·</p>'.repeat(60);head.parentElement!.append(space);});
   for(const share of [.3,1]){
    const before=await dialog(page).evaluate((form,share)=>{const box=[form,...form.querySelectorAll('*')].find(x=>x.scrollHeight>x.clientHeight+50&&/auto|scroll/.test(getComputedStyle(x).overflowY))!;
     box.setAttribute('data-box','');box.scrollTop=share===1?1e6:300;(form.querySelector('button') as HTMLElement).focus({preventScroll:true});return box.scrollTop;},share);
    expect(before).toBeGreaterThan(200);
    const copy=await copyOf(page,bundle);
    // The form alone: how far the page behind it is scrolled depends on the names in it.
    seen[variant].push(copy.slice(copy.lastIndexOf('class="modal-backdrop')).replace(/<x-mask.*?<\/x-mask>/g,'<x-mask/>').replace(/(<select[^>]*style="width: )\d+px/g,'$1_'));
    // The page itself is as it was.
    expect(await page.locator('[data-box]').evaluate(box=>box.scrollTop)).toBe(before);
    expect(await dialog(page).locator('button').first().evaluate(button=>button===document.activeElement)).toBe(true);
    if(VARIANTS[variant].wise)await expect(dialog(page).locator('.wise-mark')).toHaveCSS('display','block');
   }
  }
  expect(seen.one).toEqual(seen.two);expect(seen.one[0]).not.toBe(seen.one[1]);
 });
 test('the name of a trip in an invitation is covered too',async({page,world,bundle})=>{
  const name=language==='de'?'Stadt':'City';
  await page.route('**/api/v1/invites',route=>route.fulfill({json:[{id:'i1',tripId:'t9',tripName:name,role:'viewer',expiresAt:new Date(Date.now()+86_400_000).toISOString(),invitedBy:'Zyxmark'}]}));
  await show(page,world,'trips',false);await expect(page.locator('[data-private]').filter({hasText:name})).toBeVisible();
  expect(textsOf(await copyOf(page,bundle))).not.toContain(name);
 });
 test('nothing sticks out of the picture of a receipt with rewards',async({page,world,bundle})=>{
  await show(page,world,'receipt',false);await load(page,bundle);
  // Drawn with the styles of the picture, because the copy alone has other ones than the page.
  const wide=await page.evaluate(async()=>{const s=(window as any).sfPicture,svg:SVGSVGElement=s.maskedCopy(),style=document.createElementNS('http://www.w3.org/2000/svg','style');
   style.textContent=await s.styles();svg.prepend(style);svg.style.position='fixed';svg.style.top='0';document.body.append(svg);
   const form=[...svg.querySelectorAll('.modal')].at(-1)!,edge=form.getBoundingClientRect().right,out=[...form.querySelectorAll('button,input,select,p,x-bar')].filter(x=>{const box=x.getBoundingClientRect();return box.width>0&&box.right>edge+1;}).map(x=>`${x.localName}.${x.className}`);svg.remove();return out;});
  expect(wide).toEqual([]);
 });
 test('a fixed error message stays readable',async({page,world,bundle})=>{
  await show(page,world,'invite',false);world.state.refuse=true;
  await dialog(page).locator('input[type=email]').fill('zyxmark@example.invalid');await dialog(page).locator('[type=submit]').click();
  const message=await page.locator('.toast').innerText();
  expect(fixedErrors(language)).toContain(message);
  // On a wide window the button is far down, and only what is visible is copied.
  await page.evaluate(()=>window.scrollTo(0,0));const copy=await copyOf(page,bundle);
  expect(textsOf(copy)).toContain(message);expect(copy).not.toMatch(MARKS);
 });
 test('an open Wise form shows as the page below it',async({page,world,bundle})=>{
  await page.setViewportSize({width:page.viewportSize()!.width,height:4000});
  await show(page,world,'balances');const below=await copyOf(page,bundle);
  await page.locator('.wise-card .btn').click();await expect(dialog(page)).toBeVisible();await expect(dialog(page).locator('.wise-list li')).toHaveCount(1);
  expect(await copyOf(page,bundle)).toBe(below);expect(below).not.toMatch(/wise/i);
 });
 test('nor does an empty end of the page tell that the Wise form is open',async({page,world,bundle})=>{
  await show(page,world,'balances');
  const end=()=>page.evaluate(()=>{window.scrollTo({top:1e6,behavior:'instant'});return scrollY;});
  // Room to scroll on every window.
  await page.locator('main').evaluate(main=>{const space=document.createElement('div');space.style.gridTemplateColumns='1fr';space.innerHTML='<p>·</p>'.repeat(60);main.prepend(space);});
  // Chromium on a phone makes a list one pixel higher when it lays the page out again, so that happens first.
  await copyOf(page,bundle);
  const at=await end();expect(at).toBeGreaterThan(300);const below=await copyOf(page,bundle);
  await page.locator('.wise-card .btn').evaluate((button:HTMLElement)=>button.click());await expect(dialog(page).locator('.wise-list li')).toHaveCount(1);
  expect(await page.evaluate(()=>scrollY)).toBe(at);
  const focused=()=>page.evaluate(()=>!!document.activeElement?.closest('[role=dialog]'));expect(await focused()).toBe(true);
  expect(await copyOf(page,bundle)).toBe(below);expect(await page.evaluate(()=>scrollY)).toBe(at);expect(await focused()).toBe(true);
 });
});

/** Mean difference of two pictures of one size, 0 to 255. */
async function difference(a:Buffer,b:Buffer){
 const [x,y]=await Promise.all([a,b].map(image=>sharp(image).resize(300,300,{fit:'fill'}).removeAlpha().raw().toBuffer()));
 return x.reduce((sum,value,i)=>sum+Math.abs(value-y[i]),0)/x.length;
}
for(const colorScheme of ['light','dark'] as const)test.describe(`in the ${colorScheme} theme`,()=>{
 test.use({colorScheme,locale:colorScheme==='dark'?'de-DE':'en-GB'});
 test('the picture is made under the real content policy and looks like the page',async({page,world,bundle,browserName},info)=>{
  test.setTimeout(120_000);
  const refused:string[]=[];page.on('console',message=>{if(/content.security|tainted|violat/i.test(message.text()))refused.push(message.text());});
  const answer=await page.goto('/trips');expect(answer!.headers()['content-security-policy']).toContain("img-src 'self' data: blob:");expect(answer!.headers()['content-security-policy']).toContain("default-src 'self'");
  const size=page.viewportSize()!,long=Math.max(size.width,size.height),ratio=await page.evaluate(()=>devicePixelRatio),scale=Math.min(REPORT_LIMITS.pictureSide/long,ratio);
  const cases:[string,Screen,((page:Page)=>Promise<unknown>)?][]=[['trips','trips'],['today','today'],['plan','plan'],['expenses','expenses'],['people-scrolled','people',p=>p.evaluate(()=>window.scrollTo(0,700))],
   ['dialog','expense'],['form','newExpense'],['dialog-scrolled','stay',async p=>{expect(await p.locator('.modal').evaluate(x=>(x.scrollTop=300,x.scrollTop))).toBeGreaterThan(100);}]];
  for(const [label,name,then] of cases)await test.step(label,async()=>{
   await show(page,world,name,false);await then?.(page);await page.waitForTimeout(350);
   // Whatever loading the page or this script says is not about the picture (Firefox names a refused eval, a probe of Zod).
   await load(page,bundle);refused.length=0;
   const before=await page.evaluate(()=>[scrollY,document.body.innerHTML]),started=Date.now(),picture=await pictureOf(page,bundle),took=Date.now()-started;
   expect(refused,label).toEqual([]);
   // Reading the page changes nothing on it.
   expect(await page.evaluate(()=>[scrollY,document.body.innerHTML])).toEqual(before);
   if(browserName==='firefox'&&!picture)return;
   expect(picture,label).not.toBeNull();expect(took,label).toBeLessThan(REPORT_LIMITS.pictureWaitMs);
   const {format,width,height}=await sharp(picture!).metadata();
   expect({format,width,height}).toEqual({format:'jpeg',width:Math.round(size.width*scale),height:Math.round(size.height*scale)});
   expect(picture!.length).toBeLessThan(REPORT_LIMITS.pictureBytes);
   // Nothing sticks out of its box because of a rounded width.
   expect(await stickingOut(page),label).toEqual([]);
   // The photos of the test are as grey as the boxes that stand for them.
   const real=await page.screenshot(),far=await difference(real,picture!);
   if(process.env.SHOT_DIR){mkdirSync(process.env.SHOT_DIR,{recursive:true});for(const [kind,image] of [['page.png',real],['picture.jpg',picture!]] as const)writeFileSync(join(process.env.SHOT_DIR,`${info.project.name}-${colorScheme}-${label}-${kind}`),image);console.log(info.project.name,colorScheme,label,`${took} ms`,`${Math.round(picture!.length/1024)} KB`,`difference ${far.toFixed(1)}`);}
   // The bars alone make up to 23, the most in an open expense. A page in the wrong theme makes 98 and more.
   expect(far,label).toBeLessThan(30);
  });
 });
});
test('a picture that cannot be made is none, and does not throw',async({page,world,bundle})=>{
 await show(page,world,'today');await load(page,bundle);
 await page.evaluate(()=>{HTMLCanvasElement.prototype.toBlob=function(){throw new DOMException('Synthetic','SecurityError');};});
 expect(await pictureOf(page,bundle)).toBeNull();
});
