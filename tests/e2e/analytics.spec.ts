import {test,expect} from '@playwright/test';
import {createTrip,openSection,signInAsAdmin,unique} from './helpers.js';

test('an admin can request installation totals on demand and a failed refresh hides stale numbers',async({page},info)=>{
 await signInAsAdmin(page);
 await createTrip(page,unique(info,'Usage'));
 const path='/api/v1/admin/usage';
 const requests:string[]=[];
 page.on('request',req=>{
  if(new URL(req.url()).pathname===path)requests.push(req.headers()['x-splitfairy-account']);
 });
 await openSection(page,'People');
 const panel=page.getByRole('region',{name:'Usage analytics (admin)'});
 await expect(panel).toBeVisible();
 expect(requests).toEqual([]);
 await panel.getByRole('button',{name:'Show usage'}).click();
 const value=panel.locator('dl > div').filter({has:page.getByText('Trips created',{exact:true})}).locator('dd');
 await expect(value).toHaveText(/^[1-9]\d*$/);
 expect(requests).toEqual([expect.any(String)]);
 await page.context().clearCookies();
 await panel.getByRole('button',{name:'Refresh usage'}).click();
 await expect(panel.getByRole('alert')).toBeVisible();
 await expect(panel.locator('dd')).toHaveCount(0);
});
