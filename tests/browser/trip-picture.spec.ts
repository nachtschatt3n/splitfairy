import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import AxeBuilder from '@axe-core/playwright';
import {expect,test as base,type Page} from '@playwright/test';
import sharp from 'sharp';
import {createApp} from '../../apps/server/src/app.js';
import {Store} from '../../apps/server/src/store.js';
import {settled} from './support/settled.js';

// The app on several devices at once, each with an account of its own, against the real server code.
const person=(id:string,admin=false)=>({id,name:id,email:`${id.toLowerCase()}@example.invalid`,admin});
const people={olga:person('Olga',true),ana:person('Ana'),vic:person('Vic')};
type Who=keyof typeof people;
async function setup(dataDir:string){
 const store=new Store(new DatabaseSync(':memory:'));
 for(const user of Object.values(people)){store.addUser(user);store.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update(user.id).digest('hex'),user.id,Date.now()+6_000_000);}
 const app=await createApp({store,dataDir,adminEmail:people.olga.email,secret:'synthetic test configuration only',startWorker:false,sendMail:async()=>{}});
 const {id}=store.createTrip(people.olga,'Lake week','2026-05-01','2026-05-08');
 for(const [who,role] of [['ana','member'],['vic','viewer']] as const)store.db.prepare('INSERT INTO memberships(trip_id,email,role) VALUES(?,?,?)').run(id,people[who].email,role);
 store.mutate(people.olga,id,{mutationId:'stay',entity:'stay',action:'save',expectedVersion:0,value:{id:'hut',name:'Hut',from:'2026-05-01',to:'2026-05-05'}});
 const photos:string[]=[];
 const addPhoto=async(background='#4d7c0f')=>{
  const image=(await sharp({create:{width:600,height:400,channels:3,background}}).jpeg().toBuffer()).toString('base64');
  photos.push((await app.inject({method:'POST',url:`/api/v1/trips/${id}/photos`,headers:{cookie:`splitfairy_session=${people.olga.id}`},payload:{image,stayId:'hut'}})).json().id);
 };
 for(const background of ['#3a7ca5','#e9c46a'])await addPhoto(background);
 const state={offline:false,/** Holds the next choice until it is called, and then loses it. */hold:false,lose:()=>{}};
 const connect=async(page:Page,who:Who)=>page.route('**/api/v1/**',async route=>{
  const request=route.request(),url=new URL(request.url()),body=request.postData(),account=request.headers()['x-splitfairy-account'];
  if(state.offline&&request.method()!=='GET')return route.abort('internetdisconnected');
  if(state.hold&&url.pathname.endsWith('/picture')){await new Promise<void>(done=>{state.lose=done;});return route.abort('connectionreset');}
  if(url.pathname.endsWith('/events'))return route.fulfill({status:204});
  const reply=await app.inject({method:request.method() as 'GET',url:url.pathname+url.search,
   headers:{cookie:`splitfairy_session=${people[who].id}`,...(body?{'content-type':'application/json'}:{}),...(account?{'x-splitfairy-account':account}:{})},...(body?{payload:body}:{})});
  await route.fulfill({status:reply.statusCode,contentType:reply.headers['content-type'] as string,body:reply.rawPayload}).catch(()=>{});
 });
 const open=async(page:Page,who:Who,viewer='Photos of Hut (2)')=>{
  await connect(page,who);await page.goto(`/trips/${id}/plan/2026-05-01`);await page.getByRole('button',{name:viewer}).first().click();
  return page.getByRole('dialog');
 };
 return {app,store,id,photos,addPhoto,state,connect,open,trip:()=>store.getTrip(people.olga,id)};
}
const test=base.extend<{world:Awaited<ReturnType<typeof setup>>}>({world:async({},use)=>{
 const dataDir=mkdtempSync(join(tmpdir(),'sf-picture-')),world=await setup(dataDir);
 await use(world);
 await world.app.close();world.store.db.close();rmSync(dataDir,{recursive:true});
}});
const shows=async(page:Page,photo:string)=>{
 await expect(page.locator('.hero-photo img')).toHaveAttribute('src',new RegExp(photo));
};

test('a member chooses the second photo by keyboard, and a second device shows it on Today and in the trip list',async({page,browser,world})=>{
 const [first,second]=world.photos,context=await browser.newContext({baseURL:'http://127.0.0.1:5173'}),other=await context.newPage();
 try{
  await world.connect(other,'olga');await other.goto(`/trips/${world.id}`);await shows(other,first);
  const sheet=await world.open(page,'ana'),choose=sheet.getByRole('button',{name:'Use as trip picture'});
  await expect(sheet.getByText('This is the trip\'s picture')).toBeVisible();await expect(choose).toHaveCount(0);
  await sheet.getByRole('button',{name:'Next photo'}).focus();await page.keyboard.press('Enter');
  await expect(sheet).toContainText('Photo 2 of 2');await expect(sheet.getByText('This is the trip\'s picture')).toHaveCount(0);
  await page.keyboard.press('Tab');await expect(choose).toBeFocused();await page.keyboard.press('Enter');
  // The button is gone, so the focus is on the text that took its place.
  await expect(sheet.getByText('This is the trip\'s picture')).toBeFocused();await expect(choose).toHaveCount(0);
  await expect(page.locator('.toast')).toHaveText('Trip picture changed.');
  expect(world.trip().coverPhotoId).toBe(second);
  await sheet.getByRole('button',{name:'Close'}).click();await settled(page);
  await other.reload();await shows(other,second);
  await other.getByRole('button',{name:/Switch trip, current/}).first().click();
  await expect(other.locator('.trip-card .date-block')).toHaveAttribute('style',new RegExp(second));
 }finally{await other.unrouteAll({behavior:'ignoreErrors'});await context.close();}
});
test('a viewer sees no button, and nobody does on an archived trip',async({page,browser,world})=>{
 const sheet=await world.open(page,'vic');
 await sheet.getByRole('button',{name:'Next photo'}).click();await expect(sheet).toContainText('Photo 2 of 2');
 await expect(sheet.getByRole('button',{name:'Use as trip picture'})).toHaveCount(0);
 world.store.mutate(people.olga,world.id,{mutationId:'archive',entity:'trip',action:'save',expectedVersion:world.trip().version,value:{archived:true}});
 const context=await browser.newContext({baseURL:'http://127.0.0.1:5173'}),other=await context.newPage();
 try{
  const archived=await world.open(other,'olga');
  await archived.getByRole('button',{name:'Next photo'}).click();await expect(archived).toContainText('Photo 2 of 2');
  await expect(archived.getByRole('button',{name:'Use as trip picture'})).toHaveCount(0);
 }finally{await other.unrouteAll({behavior:'ignoreErrors'});await context.close();}
});
for(const [locale,viewer,next,use,running,close,refused] of [
 ['en-GB','Photos of Hut (3)','Next photo','Use as trip picture','Changing the trip picture…','Close','The trip picture could not be changed. Splitfairy cannot be reached. Check your connection and try again.'],
 ['de-DE','Fotos von Hut (3)','Nächstes Foto','Als Reisebild verwenden','Reisebild wird geändert…','Schließen','Das Reisebild konnte nicht geändert werden. Splitfairy ist nicht erreichbar. Prüfe deine Verbindung und versuch es noch einmal.'],
] as const)test.describe(`a choice that fails late, ${locale}`,()=>{
 test.use({locale,viewport:{width:320,height:700}});
 for(const [what,leave] of [['stays','stay'],['steps on','step'],['closes','close']] as const)test(`is reported to somebody who ${what}`,async({page,world})=>{
  await world.addPhoto();
  const sheet=await world.open(page,'ana',viewer),choose=sheet.getByRole('button',{name:use}),busy=sheet.getByRole('button',{name:running}),toast=page.locator('.toast');
  await sheet.getByRole('button',{name:next}).click();
  world.state.hold=true;await choose.focus();await page.keyboard.press('Enter');
  // It says that it is at work, and the keyboard stays where it is.
  await expect(busy).toHaveAttribute('aria-busy','true');await expect(busy).toBeFocused();
  expect(await busy.evaluate(b=>b.scrollWidth-b.clientWidth)).toBeLessThanOrEqual(0);
  if(leave==='step')await sheet.getByRole('button',{name:next}).click();
  if(leave==='close'){await sheet.getByRole('button',{name:close}).click();await expect(sheet).toHaveCount(0);await settled(page);}
  await expect(toast).toHaveCount(0);world.state.lose();
  if(leave==='stay'){await expect(sheet.getByRole('alert')).toHaveText(refused);await expect(choose).toBeFocused();await expect(choose).not.toHaveAttribute('aria-busy');await expect(toast).toHaveCount(0);}
  else{await expect(toast).toHaveText(refused);await expect(page.getByRole('alert')).toHaveCount(0);}
  if(leave==='step')await expect(choose).toBeVisible();
  expect(world.trip()).not.toHaveProperty('coverPhotoId');
 });
});
for(const [locale,use,note,next,refused] of [
 ['en-GB','Use as trip picture','This is the trip\'s picture','Next photo','The trip picture could not be changed. Splitfairy cannot be reached. Check your connection and try again.'],
 ['de-DE','Als Reisebild verwenden','Das ist das Reisebild','Nächstes Foto','Das Reisebild konnte nicht geändert werden. Splitfairy ist nicht erreichbar. Prüfe deine Verbindung und versuch es noch einmal.'],
] as const)test.describe(locale,()=>{
 test.use({locale,viewport:{width:320,height:700}});
 test('fits a narrow phone, and says so without a connection',async({page,context,world})=>{
  const sheet=await world.open(page,'ana',locale==='en-GB'?'Photos of Hut (2)':'Fotos von Hut (2)'),choose=sheet.getByRole('button',{name:use});
  const fits=async()=>{
   expect(await page.evaluate(()=>[...document.querySelectorAll('.modal,.modal .btn,.modal p')].filter(e=>e.scrollWidth>e.clientWidth+1||e.getBoundingClientRect().right>innerWidth).map(e=>e.textContent))).toEqual([]);
   expect((await new AxeBuilder({page}).include('[role=dialog]').analyze()).violations.map(v=>[v.id,v.nodes.map(n=>n.target)])).toEqual([]);
  };
  await expect(sheet.getByText(note)).toBeVisible();await fits();
  await sheet.getByRole('button',{name:next}).click();
  expect((await choose.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  if(process.env.SHOT_DIR)await page.screenshot({path:join(process.env.SHOT_DIR,`picture-${locale}.png`)});
  // The browser knows that it is offline, and then only the request finds out.
  for(const known of [true,false]){
   if(known)await context.setOffline(true);else world.state.offline=true;
   await choose.click();await expect(sheet.getByRole('alert')).toHaveText(refused);await expect(choose).toBeFocused();await fits();
   await sheet.getByRole('button',{name:next}).click();await expect(sheet.getByRole('alert')).toHaveCount(0);await sheet.getByRole('button',{name:next}).click();
   await context.setOffline(false);world.state.offline=false;
  }
  expect(world.trip()).not.toHaveProperty('coverPhotoId');
  await choose.click();await expect(sheet.getByText(note)).toBeVisible();expect(world.trip().coverPhotoId).toBe(world.photos[1]);await fits();
 });
});
