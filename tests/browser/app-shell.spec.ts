import {expect,test,type Page} from '@playwright/test';
import type {User} from '../../packages/domain/src/model.js';

const alice:User={id:'alice',name:'Alice Example',email:'alice@example.invalid',admin:false};
const beatrice:User={id:'beatrice',name:'Beatrice Example',email:'beatrice@example.invalid',admin:false};
const trustKey='splitfairy-personal-device',lastKey=(owner:User)=>'splitfairy-last-trip:'+owner.id;
const names:Record<string,string>={lake:'Lake weekend',city:'City weekend'};
const summary=(id:string)=>({id,name:names[id],start:'2026-10-01',end:'2026-10-05',archived:false});
const list=(page:Page)=>page.getByRole('region',{name:'Your trips'});
const opened=(page:Page,id:string)=>page.getByText(`Here's what's happening in ${names[id]}.`);
const remembered=(page:Page,owner:User)=>page.evaluate(key=>localStorage.getItem(key),lastKey(owner));

/** A signed-in browser that already holds these local settings before the app starts. */
async function setup(page:Page,stored:Record<string,string>,user=alice){
 const state={user,offline:false,listed:['lake','city'],invites:[] as object[],failure:null as null|{status:number;body:object},reads:[] as string[]};
 await page.addInitScript(values=>{
  if(sessionStorage.getItem('test-seeded'))return;
  sessionStorage.setItem('test-seeded','yes');
  for(const [key,value] of Object.entries(values))localStorage.setItem(key,value);
 },stored);
 await page.route('**/api/v1/**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname.replace('/api/v1','');
  if(state.offline)return route.abort('internetdisconnected');
  if(path.endsWith('/events'))return route.fulfill({status:204});
  if(path==='/me'){
   if(request.method()==='PUT')state.user={...state.user,name:request.postDataJSON().name};
   return route.fulfill({json:state.user});
  }
  if(path==='/invites')return route.fulfill({json:state.invites});
  if(path==='/trips')return route.fulfill({json:state.listed.map(summary)});
  const id=/^\/trips\/([^/]+)$/.exec(path)?.[1];
  if(id){
   state.reads.push(id);
   if(state.failure)return route.fulfill({status:state.failure.status,json:state.failure.body});
   return route.fulfill({json:{role:'member',members:[],trip:{...summary(id),version:1,families:[],people:[],events:[],shopping:[],expenses:[],payments:[],receipts:[],activity:[]}}});
  }
  return route.fulfill({json:{ok:true}});
 });
 return state;
}
const personal={[trustKey]:alice.id,[lastKey(alice)]:'lake'};

test('C15 an online cold start at "/" reopens the last trip on a personal device',async({page})=>{
 await setup(page,personal);
 await page.goto('/');
 await expect(opened(page,'lake')).toBeVisible();
 await expect(page).toHaveURL(/\/trips\/lake$/);
 // Back leads to the list, and choosing the list is remembered as the last place.
 await page.goBack();
 await expect(list(page)).toBeVisible();
 await expect(page).toHaveURL(/\/trips$/);
 await page.goto('/');
 await expect(list(page)).toBeVisible();
 await expect(opened(page,'lake')).toHaveCount(0);
});

test('C15 an explicit /trips stays the trip list, also across a reload',async({page})=>{
 const state=await setup(page,personal);
 await page.goto('/trips');
 for(const again of [false,true]){
  if(again)await page.reload();
  await expect(page.locator('.trip-card')).toHaveCount(2);
  await expect(page).toHaveURL(/\/trips$/);
  // The remembered trip is still there, so staying on the list is a choice and not a missing key.
  expect(await remembered(page,alice)).toBe('lake');
 }
 expect(state.reads).toEqual([]);
});

test('C15 a deep link and a sign-in link win over the last trip',async({page})=>{
 const state=await setup(page,personal);
 await page.goto('/trips/city/plan');
 await expect(page.getByRole('heading',{name:'The plan'})).toBeVisible();
 await expect(page).toHaveURL(/\/trips\/city\/plan$/);
 expect(state.reads).not.toContain('lake');
 expect(await remembered(page,alice)).toBe('city');
 state.reads.length=0;
 await page.goto('/login#'+'a'.repeat(43));
 await expect(page.getByRole('heading',{name:'Sign-in link'})).toBeVisible();
 await expect(page.getByRole('button',{name:/another way|with your email instead/})).toBeVisible();
 expect(state.reads).toEqual([]);
});

test('C15 a waiting invitation is shown instead of the last trip, because its email links to "/"',async({page})=>{
 const state=await setup(page,personal);
 state.invites=[{id:'i',tripId:'island',tripName:'Island week',role:'member',expiresAt:'2030-01-01T00:00:00.000Z'}];
 await page.goto('/');
 await expect(page.getByRole('button',{name:'Accept invitation'})).toBeVisible();
 await expect(page).toHaveURL(/\/trips$/);
 expect(state.reads).toEqual([]);
 // Answering it does not count as choosing the trip list.
 await page.getByRole('button',{name:'Decline'}).click();
 await expect(page.getByRole('button',{name:'Decline'})).toHaveCount(0);
 state.invites=[];
 await page.goto('/');
 await expect(opened(page,'lake')).toBeVisible();
});

test('C15 a shared device opens the trip list',async({page})=>{
 const state=await setup(page,{[lastKey(alice)]:'lake'});
 await page.goto('/');
 await expect(page.locator('.trip-card')).toHaveCount(2);
 await expect(page).toHaveURL(/\/trips$/);
 expect(state.reads).toEqual([]);
});

test('C15 another account never gets the previous owner’s trip',async({page})=>{
 const state=await setup(page,personal,beatrice);
 await page.goto('/');
 await expect(page.locator('.trip-card')).toHaveCount(2);
 expect(state.reads).toEqual([]);
 expect(await remembered(page,alice)).toBeNull();
 expect(await remembered(page,beatrice)).toBeNull();
});

test('C15 a trusted account does not read a key another owner left behind',async({page})=>{
 const state=await setup(page,{[trustKey]:beatrice.id,[lastKey(alice)]:'lake'},beatrice);
 await page.goto('/');
 await expect(page.locator('.trip-card')).toHaveCount(2);
 expect(state.reads).toEqual([]);
});

test('C15 going forward to another trip while the app starts wins over the last trip',async({page})=>{
 await setup(page,personal);
 const held=Promise.withResolvers<void>();
 let waiting=false;
 await page.route('**/api/v1/trips',async route=>{waiting=true;await held.promise;await route.fallback();});
 await page.goto('/');
 try{
  await expect.poll(()=>waiting).toBe(true);
  await page.evaluate(()=>{history.pushState(null,'','/trips/city');window.dispatchEvent(new PopStateEvent('popstate'));});
 }finally{held.resolve();}
 await expect(opened(page,'city')).toBeVisible();
 await expect(page).toHaveURL(/\/trips\/city$/);
});

test('C15 a last trip that is no longer listed is forgotten and leaves the trip list',async({page})=>{
 const state=await setup(page,personal);
 state.listed=['city'];
 await page.goto('/');
 await expect(page.locator('.trip-card')).toHaveCount(1);
 await expect(page).toHaveURL(/\/trips$/);
 expect(await remembered(page,alice)).toBeNull();
 expect(state.reads).toEqual([]);
});

for(const [label,failure] of [
 ['403 revocation',{status:403,body:{error:'Access denied',code:'TRIP_ACCESS_DENIED'}}],
 ['403 without a revocation code',{status:403,body:{error:'Access denied'}}],
 ['404',{status:404,body:{error:'Not found'}}],
] as const){
 test(`C15 a ${label} on the reopened trip clears it and lands on the trip list`,async({page})=>{
  const state=await setup(page,personal);
  // Open it once, so a saved copy exists that could otherwise be shown again and again.
  await page.goto('/');
  await expect(opened(page,'lake')).toBeVisible();
  state.failure=failure;
  await page.goto('/');
  await expect(list(page)).toBeVisible();
  await expect(page).toHaveURL(/\/trips$/);
  expect(await remembered(page,alice)).toBeNull();
  state.reads.length=0;
  await page.goto('/');
  await expect(list(page)).toBeVisible();
  expect(state.reads).toEqual([]);
 });
}

test('C15 a revoked trip found from the trip list is no longer the remembered one',async({page})=>{
 const state=await setup(page,personal);
 await page.goto('/');
 await expect(opened(page,'lake')).toBeVisible();
 state.listed=['city'];
 state.failure={status:403,body:{error:'Access denied',code:'TRIP_ACCESS_DENIED'}};
 await page.goto('/trips');
 await expect(page.locator('.trip-card')).toHaveCount(1);
 await expect.poll(()=>remembered(page,alice)).toBeNull();
});

test('C15 a temporary server error keeps the last trip and shows the saved copy',async({page})=>{
 const state=await setup(page,personal);
 await page.goto('/');
 await expect(opened(page,'lake')).toBeVisible();
 state.failure={status:503,body:{error:'Unavailable'}};
 await page.goto('/');
 await expect(opened(page,'lake')).toBeVisible();
 await expect(page.locator('.sync-indicator.offline')).toBeVisible();
 expect(await remembered(page,alice)).toBe('lake');
});

test('C15 an offline cold start still reopens the last trip',async({page})=>{
 const state=await setup(page,personal);
 await page.goto('/trips/lake');
 await expect(opened(page,'lake')).toBeVisible();
 state.offline=true;
 await page.goto('/');
 await expect(opened(page,'lake')).toBeVisible();
});

test.describe('on a phone',()=>{
 test.use({viewport:{width:393,height:659},hasTouch:true});
 test('M01 M02 your name and email are reachable from the trip list by keyboard and screen reader',async({page})=>{
  await setup(page,{});
  await page.goto('/trips');
  await expect(page.locator('.trip-card')).toHaveCount(2);
  await expect(page.locator('.sidebar')).toBeHidden();
  const account=page.getByRole('banner').getByRole('button',{name:/Alice Example.*alice@example\.invalid.*your account$/i});
  await expect(account).toBeInViewport();
  await expect(account.getByText('Alice Example')).toBeVisible();
  await expect(account.getByText('alice@example.invalid')).toBeVisible();
  const box=(await account.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);expect(box.width).toBeGreaterThanOrEqual(44);
  await account.focus();await page.keyboard.press('Enter');
  const field=page.getByLabel('Your name');
  await expect(page).toHaveURL(/\/account$/);await expect(page.getByRole('heading',{name:'Your account'})).toBeFocused();await expect(field).toHaveValue('Alice Example');
  await page.goBack();
  await expect(field).toHaveCount(0);await expect(page).toHaveURL(/\/trips$/);await expect(account).toBeFocused();
  await account.click();await field.fill('Alicia Example');await page.getByRole('button',{name:'Save',exact:true}).click();
  await expect(page.getByRole('status').getByText('Saved.')).toBeVisible();
  await page.getByRole('button',{name:'Back to your trips'}).click();
  await expect(page.getByRole('banner').getByRole('button',{name:/Alicia Example/})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Hello, Alicia.'})).toBeVisible();
  await expect(page).toHaveURL(/\/trips$/);
 });
 test('M01 a long name and email stay inside the top bar at 320px',async({page})=>{
  await page.setViewportSize({width:320,height:568});
  const state=await setup(page,{});
  state.user={...alice,name:'Maximiliana Featherstonehaugh-Longname',email:'maximiliana.featherstonehaugh@example.invalid'};
  await page.goto('/trips');
  const box=(await page.getByRole('banner').getByRole('button',{name:/your account$/i}).boundingBox())!;
  expect(box.x+box.width).toBeLessThanOrEqual(320);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const brand=(await page.locator('.topbar .brand').boundingBox())!;
  expect(brand.x+brand.width).toBeLessThanOrEqual(box.x);
 });
});
