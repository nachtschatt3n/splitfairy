import {test,expect,type Page} from '@playwright/test';

const PRIVATE='Synthetic private text';
/** A signed-out visitor whose app fails while rendering: the server's answer has a shape React cannot show. */
async function crash(page:Page){
 await page.route('**/api/v1/me',route=>route.fulfill({json:{id:'synthetic',name:{[PRIVATE]:1},email:'alice@example.invalid',admin:false}}));
 await page.route('**/api/v1/trips',route=>route.fulfill({json:[]}));
 await page.goto('/?private=synthetic-route');
 await expect(page.getByRole('alert')).toContainText('Something went wrong.');
}

test('a crash is reported once, by class only, and the real server accepts it',async({page})=>{
 const reports:import('@playwright/test').Request[]=[];
 page.on('request',r=>{if(new URL(r.url()).pathname==='/api/v1/crash')reports.push(r);});
 const answered=page.waitForResponse('**/api/v1/crash');
 await crash(page);
 // 204 also proves that dropping the referrer keeps the Origin header the cross-site check needs.
 expect((await answered).status()).toBe(204);
 const headers=await reports[0].allHeaders();
 expect(reports[0].postData()).toBe('{"error":"Error"}');
 expect(headers.referer).toBeUndefined();expect(headers.cookie).toBeUndefined();
 await page.waitForTimeout(500);
 expect(reports).toHaveLength(1);
});

for(const [label,failure] of [['refused',429],['offline',null]] as const)test(`the crash screen still reloads the app when the report is ${label}`,async({page})=>{
 let tries=0;
 await page.route('**/api/v1/crash',route=>{tries++;return failure?route.fulfill({status:failure,json:{error:'no'}}):route.abort();});
 await crash(page);
 await page.waitForTimeout(500);
 expect(tries).toBe(1);
 await expect(page.getByRole('alert')).toContainText('Your unsynced changes stay on this device.');
 await page.unroute('**/api/v1/me');await page.unroute('**/api/v1/trips');
 await page.getByRole('button',{name:'Reload Splitfairy'}).click();
 await expect(page.getByLabel('Email address')).toBeVisible();
});
