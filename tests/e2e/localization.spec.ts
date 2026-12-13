import {test,expect} from '@playwright/test';
import {operatorCode,signInAsAdmin} from './helpers.js';

test('German sign-in preserves a draft and respects manual English',async({page})=>{
 await page.goto('/');
 const email=page.getByLabel('Email address');
 await email.fill('test@example.test');
 await page.getByLabel('Language',{exact:true}).selectOption('de');
 await expect(page.locator('html')).toHaveAttribute('lang','de');
 await expect(page.getByLabel('E-Mail-Adresse',{exact:true})).toHaveValue('test@example.test');
 await page.getByRole('button',{name:'Ich habe schon einen Code'}).click();
 await expect(page.getByLabel('Dein sechsstelliger Code')).toBeVisible();
 await page.getByLabel('Sprache',{exact:true}).selectOption('en');
 await expect(page.getByLabel('Your six-digit code')).toBeVisible();
});

test('preference survives reload for one traveler and clears on logout',async({page})=>{
 await signInAsAdmin(page);
 const email=crypto.randomUUID()+'@example.test';
 const trip=await page.request.post('/api/v1/trips',{data:{name:'Language test',start:'2026-10-01',end:'2026-10-07'}});
 expect(trip.ok()).toBe(true);
 const invitation=await page.request.post('/api/v1/trips/'+(await trip.json()).id+'/invites',{data:{email,role:'viewer'}});
 expect(invitation.ok()).toBe(true);
 await page.context().clearCookies();
 const login=await page.request.post('/api/v1/auth/verify',{data:{email,code:operatorCode(email),name:'Tester'}});
 expect(login.ok()).toBe(true);
 await page.reload();
 await page.getByLabel('Language',{exact:true}).selectOption('de');
 await expect(page.getByLabel('Deine Reisen')).toBeVisible();
 await page.reload();
 await expect(page.getByLabel('Sprache',{exact:true})).toHaveValue('de');
 const key='splitfairy-pref:'+(await login.json()).id+':language';
 const cached=()=>page.evaluate(k=>localStorage.getItem(k),key);
 expect(await cached()).toBeNull();
 await page.getByRole('button',{name:'Einladung annehmen'}).click();
 await page.getByRole('button',{name:/Language test/}).click();
 await page.getByRole('button',{name:/^Personen/}).click();
 const offline=page.getByRole('checkbox',{name:/Offlinezugriff/});
 await offline.click();
 await expect(offline).toBeChecked();
 await expect.poll(cached).toBe('de');
 // Simulate an unavailable account endpoint while still loading the shell.
 await page.route('**/api/v1/me',route=>route.abort());
 await page.reload();
 await expect(page.getByRole('button',{name:/^Personen/})).toBeVisible();
 await page.unroute('**/api/v1/me');
 await page.reload();
 await expect(offline).toBeChecked();
 await offline.click();
 await expect(offline).not.toBeChecked();
 await expect.poll(cached).toBeNull();
 await page.getByRole('button',{name:/Reise wechseln/}).filter({visible:true}).first().click();
 await page.getByRole('button',{name:'Abmelden',exact:true}).filter({visible:true}).first().click();
 await expect(page.getByLabel('Email address')).toBeVisible();
});
