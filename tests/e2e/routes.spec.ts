import {test,expect} from '@playwright/test';
import {createTrip,invite,openAccount,openSection,operatorCode,signInAsAdmin,tripList,unique,iso} from './helpers.js';

test('clean URLs follow the trip, section and day, and back and forward restore them',async({page},testInfo)=>{
 test.setTimeout(120_000);
 await signInAsAdmin(page);
 const name=unique(testInfo,'Routes');await createTrip(page,name,iso(0),iso(5));
 await expect(page).toHaveURL(/\/trips\/[^/]+$/);
 const base=new URL(page.url()).pathname;
 await openSection(page,'Plan');await expect(page).toHaveURL(`${base}/plan`);
 await page.locator('.day-strip button').nth(2).click();await expect(page).toHaveURL(`${base}/plan/${iso(2)}`);
 await openSection(page,'Spend');await expect(page).toHaveURL(`${base}/spend`);
 await openSection(page,'Settle');await expect(page).toHaveURL(`${base}/settle`);

 await page.goBack();await expect(page).toHaveURL(`${base}/spend`);await expect(page.getByRole('region',{name:'Trip spending'})).toBeVisible();
 await page.goBack();await expect(page).toHaveURL(`${base}/plan/${iso(2)}`);
 await expect(page.locator('.day-strip button').nth(2)).toHaveAttribute('aria-selected','true');
 await page.goBack();await expect(page).toHaveURL(`${base}/plan`);
 await page.goForward();await expect(page.locator('.day-strip button').nth(2)).toHaveAttribute('aria-selected','true');

 // A deep link survives a reload.
 await page.reload();await expect(page.locator('.day-strip button').nth(2)).toHaveAttribute('aria-selected','true');
 await expect(page).toHaveURL(`${base}/plan/${iso(2)}`);

 // Back closes an open sheet instead of leaving the page.
 await page.getByRole('button',{name:'Add stay'}).click();await expect(page.getByRole('dialog')).toBeVisible();
 await page.goBack();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page).toHaveURL(`${base}/plan/${iso(2)}`);
 // Closing it in the app does not leave an extra history step behind.
 await page.getByRole('button',{name:'Add stay'}).click();await page.getByRole('dialog').getByRole('button',{name:'Close'}).click();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await page.goBack();await expect(page).toHaveURL(`${base}/plan`);

 // The trip list has its own URL, and back returns to the trip.
 await page.goForward();await page.getByRole('button',{name:/Switch trip/}).first().click();await expect(page).toHaveURL(/\/trips$/);
 await page.goBack();await expect(page).toHaveURL(`${base}/plan/${iso(2)}`);await expect(page.getByRole('heading',{name:'The plan'})).toBeVisible();
});

test('every section opens straight from its URL after a reload',async({page},testInfo)=>{
 test.setTimeout(90_000);
 await signInAsAdmin(page);
 await createTrip(page,unique(testInfo,'Deep links'),iso(0),iso(3));
 // WebKit can paint Today before the History API finishes updating the URL.
 await expect(page).toHaveURL(/\/trips\/[^/]+$/);
 const base=new URL(page.url()).pathname;
 for(const [slug,heading] of [['people','Your people'],['spend','Every little thing'],['settle','Settle up together'],['pack','Who brings what'],['shop','What we need'],['plan','The plan']] as const){
  await page.goto(`${base}/${slug}`);await expect(page.getByRole('heading',{name:heading})).toBeVisible();
  await expect(page.getByText('Something went wrong')).toHaveCount(0);
 }
});

test('C15 "/" reopens the last trip on a personal device, and a waiting invitation comes first',async({page,browser},testInfo)=>{
 test.setTimeout(120_000);
 await signInAsAdmin(page);
 const email=`traveler-${crypto.randomUUID()}@splitfairy.test`,first=unique(testInfo,'Reopen'),second=unique(testInfo,'Waiting');
 await createTrip(page,first,iso(0),iso(3));await openSection(page,'People');await invite(page,email);
 const context=await browser.newContext({...testInfo.project.use});
 try{
  const traveler=await context.newPage();
  await expect(await traveler.request.post('/api/v1/auth/verify',{data:{email,code:operatorCode(email),name:'Alex'}})).toBeOK();
  const opened=traveler.getByText(`Here's what's happening in ${first}.`);
  await traveler.goto('/');await traveler.getByRole('button',{name:'Accept invitation'}).click();
  await traveler.getByRole('button',{name:new RegExp(first)}).click();await expect(opened).toBeVisible();
  // A shared device starts at the list.
  await traveler.goto('/');await expect(tripList(traveler)).toBeVisible();
  await traveler.getByRole('button',{name:new RegExp(first)}).click();await openAccount(traveler);
  await traveler.getByRole('checkbox',{name:/Allow offline access/}).click();
  await expect(traveler.getByRole('checkbox',{name:/Allow offline access/})).toBeChecked();
  await traveler.goto('/');await expect(opened).toBeVisible();await expect(traveler).toHaveURL(/\/trips\/[^/]+$/);
  // /trips is an explicit choice and survives a reload.
  await traveler.goto('/trips');await expect(tripList(traveler)).toBeVisible();
  await traveler.reload();await expect(tripList(traveler)).toBeVisible();await expect(traveler).toHaveURL(/\/trips$/);

  await page.getByRole('button',{name:/Switch trip/}).first().click();
  await createTrip(page,second,iso(1),iso(4));await openSection(page,'People');await invite(page,email);
  await traveler.goto('/');
  await expect(traveler.getByRole('button',{name:'Decline'})).toBeVisible();await expect(traveler).toHaveURL(/\/trips$/);
  await traveler.getByRole('button',{name:'Decline'}).click();await expect(traveler.getByRole('button',{name:'Decline'})).toHaveCount(0);
  await traveler.goto('/');await expect(opened).toBeVisible();
 }finally{await context.close();}
});

test('M01 M02 the trip list shows who is signed in and opens the account page',async({page})=>{
 await signInAsAdmin(page);
 const account=page.getByRole('banner').getByRole('button',{name:/your account$/});
 await expect(account).toContainText('organizer@splitfairy.test');
 const box=(await account.boundingBox())!;expect(box.height).toBeGreaterThanOrEqual(44);expect(box.width).toBeGreaterThanOrEqual(44);
 await account.focus();await page.keyboard.press('Enter');
 await expect(page).toHaveURL(/\/account$/);
 // The heading is focused, so a screen reader says where it is and Tab goes on from the top.
 await expect(page.getByRole('heading',{name:'Your account',level:1})).toBeFocused();
 await page.goBack();await expect(account).toBeFocused();await expect(page).toHaveURL(/\/trips$/);
});

test('P04 the overview of reports has an address of its own, below the account page',async({page})=>{
 await signInAsAdmin(page);
 await page.goto('/account/reports');await expect(page.getByRole('heading',{name:'Reports',level:1})).toBeVisible();
 await page.reload();await expect(page).toHaveURL(/\/account\/reports$/);await expect(page.getByRole('heading',{name:'Reports',level:1})).toBeVisible();
 await page.getByRole('button',{name:'Back to your account'}).click();await expect(page).toHaveURL(/\/account$/);await expect(page.getByRole('heading',{name:'Your account',level:1})).toBeVisible();
 await page.goBack();await expect(page.getByRole('heading',{name:'Reports',level:1})).toBeVisible();
 await page.goForward();await expect(page.getByRole('heading',{name:'Your account',level:1})).toBeVisible();
});
