import {expect} from '@playwright/test';
import {test} from './support/shared-device.js';

// Closing a sheet steps back in history. A slow browser lands that step late, after the next sheet has been opened.
test.beforeEach(({page})=>page.addInitScript(()=>{
 const back=History.prototype.back;
 History.prototype.back=function(){setTimeout(()=>back.call(this),400);};
 addEventListener('popstate',()=>{const root=document.documentElement;root.dataset.steps=String(Number(root.dataset.steps??0)+1);});
}));

test('a sheet opened while the last one is still stepping back stays open',async({page,world})=>{
 await world.open('people');
 const root=page.locator('html'),dialog=page.getByRole('dialog'),people=page.url();
 await page.getByRole('button',{name:'Add person to Cedar'}).click();
 await dialog.getByRole('button',{name:'Close',exact:true}).click();
 await page.getByRole('button',{name:'Add person to Elm'}).click();
 await dialog.getByLabel('Name').fill('Robin');
 await expect(root).toHaveAttribute('data-steps','1');
 await expect(dialog.getByLabel('Name')).toHaveValue('Robin');
 // The browser's back button still closes it, and stays on the page.
 await page.evaluate(()=>history.go(-1));
 await expect(dialog).toHaveCount(0);
 await expect(root).toHaveAttribute('data-steps','2');
 expect(page.url()).toBe(people);
});

test('a sheet opened and closed during that step leaves no history entry behind',async({page,world})=>{
 await world.open('people');
 const root=page.locator('html'),dialog=page.getByRole('dialog');
 const before=await page.evaluate(()=>JSON.stringify(history.state));
 for(const family of ['Cedar','Elm']){
  await page.getByRole('button',{name:`Add person to ${family}`}).click();
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
 }
 await expect(root).toHaveAttribute('data-steps','1');
 await page.waitForTimeout(600);
 await expect(root).toHaveAttribute('data-steps','1');
 await expect(dialog).toHaveCount(0);
 expect(await page.evaluate(()=>JSON.stringify(history.state))).toBe(before);
});
