import {expect,type Page} from '@playwright/test';
import {test} from './support/shared-device.js';

// Closing a sheet steps back in history. Here that step waits until the test lets it land, like in a slow browser.
test.beforeEach(({page})=>page.addInitScript(()=>{
 const back=History.prototype.back,held:(()=>void)[]=[];
 Object.assign(window,{held,steps:0});
 History.prototype.back=function(){held.push(()=>back.call(this));};
 addEventListener('popstate',()=>{(window as unknown as {steps:number}).steps++;});
}));
type Held={held:(()=>void)[];steps:number};
const waiting=(page:Page)=>page.evaluate(()=>(window as unknown as Held).held.length);
const steps=(page:Page)=>page.evaluate(()=>(window as unknown as Held).steps);
const land=async(page:Page)=>{
 const before=await steps(page);
 await page.evaluate(()=>(window as unknown as Held).held.shift()!());
 await expect.poll(()=>steps(page)).toBe(before+1);
};
const add=(page:Page,family:string)=>page.getByRole('button',{name:`Add person to ${family}`}).click();
const close=(page:Page)=>page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();

test('a sheet opened while the last one is still stepping back stays open',async({page,world})=>{
 await world.open('people');
 const dialog=page.getByRole('dialog'),people=page.url();
 await add(page,'Cedar');await close(page);
 await expect.poll(()=>waiting(page)).toBe(1);
 await add(page,'Elm');
 await dialog.getByLabel('Name').fill('Robin');
 await land(page);
 await expect(dialog.getByLabel('Name')).toHaveValue('Robin');
 // Going back still closes it, and stays on the page.
 await page.evaluate(()=>history.go(-1));
 await expect(dialog).toHaveCount(0);
 expect(page.url()).toBe(people);
});

test('a sheet opened and closed during that step takes no second step',async({page,world})=>{
 await world.open('people');
 const before=await page.evaluate(()=>JSON.stringify(history.state));
 await add(page,'Cedar');await close(page);
 await expect.poll(()=>waiting(page)).toBe(1);
 await add(page,'Elm');await close(page);
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await land(page);
 expect(await waiting(page)).toBe(0);
 expect(await page.evaluate(()=>JSON.stringify(history.state))).toBe(before);
});

test('a tab chosen during that step stays, and so does a sheet opened on it',async({page,world})=>{
 await world.open('people');
 const people=page.url();
 await add(page,'Cedar');await close(page);
 await expect.poll(()=>waiting(page)).toBe(1);
 await page.getByRole('button',{name:'Expenses'}).first().click();
 await page.getByRole('button',{name:'Add expense'}).first().click();
 await expect(page.getByRole('dialog')).toBeVisible();
 await land(page);
 await expect(page).toHaveURL(/\/spend$/);
 await expect(page.getByRole('dialog')).toBeVisible();
 await page.evaluate(()=>history.go(-1));
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect(page).toHaveURL(/\/spend$/);
 await page.evaluate(()=>history.go(-1));
 await expect(page).toHaveURL(people);
 await expect(page.getByRole('button',{name:'Add person to Cedar'})).toBeVisible();
});

test('going to another tab and back during that step ends where the person is',async({page,world})=>{
 await world.open('people');
 const people=page.url();
 await add(page,'Cedar');await close(page);
 await expect.poll(()=>waiting(page)).toBe(1);
 await page.getByRole('button',{name:'Expenses'}).first().click();
 await expect(page.getByRole('button',{name:'Add expense'}).first()).toBeVisible();
 await page.getByRole('button',{name:'People'}).first().click();
 await expect(page.getByRole('button',{name:'Add person to Cedar'})).toBeVisible();
 await land(page);
 expect(page.url()).toBe(people);
 await expect(page.getByRole('button',{name:'Add person to Cedar'})).toBeVisible();
});

test('a back press that lands together with that step is followed',async({page,world})=>{
 await world.open('spend');
 await page.getByRole('button',{name:'People'}).first().click();
 await expect(page).toHaveURL(/\/people$/);
 await add(page,'Cedar');await close(page);
 await expect.poll(()=>waiting(page)).toBe(1);
 await add(page,'Elm');
 // The browser may join both steps into one, past the tab the sheet was on.
 await page.evaluate(()=>{(window as unknown as Held).held.shift();history.go(-2);});
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Add expense'}).first()).toBeVisible();
 await expect(page).toHaveURL(/\/spend$/);
});

test('a history change the browser refuses does not switch the back button off',async({page,world})=>{
 await world.open('spend');
 await page.getByRole('button',{name:'People'}).first().click();
 await expect(page).toHaveURL(/\/people$/);
 await add(page,'Cedar');await close(page);
 await expect.poll(()=>waiting(page)).toBe(1);
 for(const name of ['Expenses','Plan'])await page.getByRole('button',{name}).first().click();
 // Safari refuses too many history changes in a short time.
 await page.evaluate(()=>{const push=history.pushState;history.pushState=()=>{history.pushState=push;throw new DOMException('refused','SecurityError');};});
 await land(page);
 await page.evaluate(()=>history.go(-1));
 await expect(page).toHaveURL(/\/spend$/);
 await expect(page.getByRole('button',{name:'Add expense'}).first()).toBeVisible();
});
