import {expect,type Page,type TestInfo} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {readdirSync,readFileSync,existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {E2E_ENV,E2E_ROOT} from './env.js';
import {withLock} from './admin-lock.js';
export {iso} from './calendar.js';
export const isPhone=(page:Page)=>(page.viewportSize()?.width??1000)<=740;
export const unique=(testInfo:TestInfo,label:string)=>`${label} ${testInfo.project.name} ${Date.now().toString(36)}`;
/** Newest sign-in code emailed to an address (captured to files by the server under test). */
export async function mailedCode(to:string,after:number){
 let code='';
 await expect.poll(()=>{
  const dir=E2E_ENV.MAIL_CAPTURE_DIR;if(!existsSync(dir))return '';
  const mails=readdirSync(dir).map(f=>JSON.parse(readFileSync(join(dir,f),'utf8'))).filter(m=>m.to===to&&Date.parse(m.at)>=after&&/code/i.test(m.subject)).sort((a,b)=>a.at.localeCompare(b.at));
  code=mails.at(-1)?.text.match(/\b\d{6}\b/)?.[0]??'';return code;
 },{timeout:10_000,message:`sign-in email to ${to}`}).not.toBe('');
 return code;
}
export function mailsTo(to:string){const dir=E2E_ENV.MAIL_CAPTURE_DIR;return existsSync(dir)?readdirSync(dir).map(f=>JSON.parse(readFileSync(join(dir,f),'utf8'))).filter(m=>m.to===to):[];}
/** Operator path: a one-time code without email (same script operators use in the pod). */
export function operatorCode(email:string){
 const out=execFileSync(process.execPath,['dist/server/scripts/signin-code.js',email],{env:{...process.env,...E2E_ENV},encoding:'utf8'});
 return out.match(/\b\d{6}\b/)![0];
}
/** Workers share one admin address and each new code replaces the last, so admin sign-ins take turns. */
export function withAdminLock<T>(work:()=>Promise<T>,path=join(E2E_ROOT,'admin-signin.sqlite'),timeout?:number){
 return withLock(path,work,timeout);
}
/** Signs the organizer in without the UI (the UI path is covered by the email sign-in flow test). */
export async function signInAsAdmin(page:Page,name='Ana'){
 await withAdminLock(async()=>{
  const response=await page.request.post('/api/v1/auth/verify',{data:{email:E2E_ENV.ADMIN_EMAIL,code:operatorCode(E2E_ENV.ADMIN_EMAIL),name}});
  expect(response.ok(),await response.text()).toBe(true);
 });
 await page.goto('/');
 await expect(tripList(page)).toBeVisible();
}
export async function signIn(page:Page,email:string,code:string,name:string){
 await page.goto('/');
 await page.getByLabel('Email address').fill(email);
 await page.getByRole('button',{name:'I already have a code'}).click();
 await page.getByLabel('Your six-digit code').fill(code);
 await page.getByRole('button',{name:'Sign in'}).click();
 await nameIfAsked(page,name);
 await expect(tripList(page)).toBeVisible();
}
export async function createTrip(page:Page,name:string,start='2026-10-01',end='2026-10-11'){
 await page.getByRole('button',{name:'Create a vacation'}).click();
 const sheet=page.getByRole('dialog');
 await sheet.getByLabel('Where are we going?').fill(name);
 await sheet.getByLabel('First day').fill(start);await sheet.getByLabel('Last day').fill(end);
 await sheet.getByRole('button',{name:'Create vacation'}).click();
 await expect(page.getByText(`Here's what's happening in ${name}.`)).toBeVisible({timeout:15_000});
}
/** Section navigation works the same way a person would use it on each device. */
export async function openSection(page:Page,section:'Today'|'Plan'|'Pack'|'Shop'|'Spend'|'Settle'|'People'){
 // Packing and shopping share the Lists tab.
 const list=section==='Pack'?'Packing':section==='Shop'?'Shopping':null;
 const tab=(list?'Lists':section) as 'Today'|'Plan'|'Lists'|'Spend'|'Settle'|'People';
 if(isPhone(page))await page.getByRole('navigation',{name:'Trip sections'}).getByRole('button',{name:tab}).click();
 else await page.locator('.sidebar .nav').getByRole('button',{name:{Today:'Today',Plan:'The plan',Lists:'Lists',Spend:'Expenses',Settle:'Balances',People:'People & settings'}[tab]}).click();
 if(list)await page.getByRole('group',{name:'Lists'}).getByRole('button',{name:list}).click();
}
/** From an open trip to the account page, and back to where it was opened. */
export async function openAccount(page:Page){
 await openSection(page,'People');
 await page.getByRole('button',{name:'Open your account'}).click();
 await expect(page).toHaveURL(/\/account$/);await expect(page.getByRole('heading',{name:'Your account',level:1})).toBeVisible();
}
export async function closeAccount(page:Page){
 await page.getByRole('button',{name:/^Back to /}).click();
 await expect(page.getByRole('button',{name:'Open your account'})).toBeVisible();
}
export async function switchTrip(page:Page,name:string){
 const chip=page.getByRole('button',{name:/Switch trip/}),card=page.locator('.trip-card',{hasText:name});
 // Wait until the app shows either the trip list or an open trip before choosing how to switch.
 await expect(tripList(page).or(page.getByRole('button',{name:/Switch trip/})).first()).toBeVisible({timeout:15_000});
 if(await tripList(page).isVisible())await card.click();
 else if(await chip.isVisible()){await chip.click();await card.click();}
 else{await page.getByRole('button',{name:/Switch trip|All trips/}).first().click();await card.click();}
 await expect(page.getByText(`Here's what's happening in ${name}.`)).toBeVisible({timeout:15_000});
}
/** Attaches a screenshot to the report; with SHOT_DIR set also saves <project>-<name>.png for manual review. */
export async function shot(page:Page,testInfo:TestInfo,name:string){
 const body=await page.screenshot({fullPage:false,mask:[
  page.locator('.token-value'),page.getByLabel('Your six-digit code'),
 ]});await testInfo.attach(name,{body,contentType:'image/png'});
 if(process.env.SHOT_DIR){mkdirSync(process.env.SHOT_DIR,{recursive:true});writeFileSync(join(process.env.SHOT_DIR,`${testInfo.project.name}-${name}.png`),body);}
}

export async function addFamily(page:Page,name:string){
 await page.getByRole('button',{name:'Add family',exact:true}).click();
 const sheet=page.getByRole('dialog');await sheet.getByLabel('Family name').fill(name);await sheet.getByRole('button',{name:'Add family'}).click();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect(page.locator('.family-title',{hasText:name})).toBeVisible();
}
/** family: an existing family name, or 'On their own'. */
export async function addPerson(page:Page,name:string,family:string,opts:{share?:string;email?:string}={}){
 if(family==='On their own'){await page.getByRole('button',{name:'Add person',exact:true}).click();}
 else await page.getByRole('button',{name:`Add person to ${family}`}).click();
 const sheet=page.getByRole('dialog');
 await sheet.getByLabel('Name').fill(name);
 if(opts.share)await sheet.getByLabel('Share of costs').selectOption({label:opts.share});
 if(family==='On their own')await sheet.getByLabel('Belongs to').selectOption({label:'On their own'});
 if(opts.email)await sheet.getByLabel('Email (optional)').fill(opts.email);
 await sheet.getByRole('button',{name:'Add person'}).click();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect(page.getByRole('button',{name:`Edit ${name}`})).toBeVisible();
}
export async function planEvent(page:Page,title:string,kind:string,joining:'everyone'|'nobody'='everyone'){
 await page.getByRole('button',{name:'Plan a meal or activity'}).click();
 const sheet=page.getByRole('dialog');
 await sheet.getByLabel('What is it?').fill(title);await sheet.getByLabel('Type').selectOption(kind);
 if(joining==='nobody'&&await sheet.getByRole('button',{name:'Nobody yet'}).count())await sheet.getByRole('button',{name:'Nobody yet'}).click();
 await sheet.getByRole('button',{name:'Add to plan'}).click();
 await expect(page.getByRole('article',{name:title})).toBeVisible();
}

export const tripList=(page:Page)=>page.getByRole('region',{name:'Your trips'});
/** A first sign-in asks for a name once; later sign-ins go straight in. */
export async function nameIfAsked(page:Page,name:string){
 const sheet=page.getByRole('dialog',{name:'What should we call you?'});
 await expect(tripList(page).or(sheet).first()).toBeVisible();
 if(await sheet.isVisible()){await sheet.getByLabel('Your name').fill(name);await sheet.getByRole('button',{name:'Continue'}).click();await expect(sheet).toHaveCount(0);}
}
/** Opens the add-expense sheet on the Spend page and returns its form. */
export async function openExpenseForm(page:Page){
 await page.getByRole('region',{name:'Trip spending'}).getByRole('button',{name:'Add expense'}).click();
 const form=page.locator('#quick-expense');await expect(form).toBeVisible();return form;
}

export async function invite(page:Page,email:string,role='member'){
 await page.getByRole('button',{name:'Invite someone',exact:true}).click();
 const form=page.getByRole('dialog',{name:'Invite someone'});
 await form.getByLabel('Email address').fill(email);
 await form.getByLabel('Access').selectOption(role);
 await form.getByRole('button',{name:'Send invitation'}).click();
 await expect(form).toHaveCount(0);
 await expect(page.locator('.member-row',{hasText:email})).toContainText('invited');
}
