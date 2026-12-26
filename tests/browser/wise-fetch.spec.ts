import AxeBuilder from '@axe-core/playwright';
import {expect,type Page} from '@playwright/test';
import {errorMessage} from '../../packages/domain/src/errors.js';
import {fits,plain,test} from '../support/currency-world.js';

const WORDS={
 en:{locale:'en-GB',card:'Match Wise transactions',title:'Get from Wise',add:'Add a Wise key',key:'Your Wise key',only:'This key may only read',save:'Check and save',saved:'The key works and is saved.',get:'Get transactions',replace:'Replace key',remove:'Remove key',removed:'Now delete it at Wise too.',unread:'2 transactions could not be read and are missing here.',
  refused:'Wise does not accept this key.',busy:'Try again in 2 minutes.',file:'Wise statement (CSV)',all:'Show all dates, not just around the trip',cancel:'Cancel',found:'1 transaction in view.',match:'To match',got:'1 transaction received. 2 transactions could'},
 de:{locale:'de-DE',card:'Wise-Transaktionen zuordnen',title:'Von Wise holen',add:'Wise-Schlüssel hinzufügen',key:'Dein Wise-Schlüssel',only:'Dieser Schlüssel darf nur lesen',save:'Prüfen und speichern',saved:'Der Schlüssel funktioniert und ist gespeichert.',get:'Transaktionen holen',replace:'Schlüssel ersetzen',remove:'Schlüssel entfernen',removed:'Lösche ihn jetzt auch bei Wise.',unread:'2 Transaktionen konnten nicht gelesen werden und fehlen hier.',
  refused:'Wise nimmt diesen Schlüssel nicht an.',busy:'Versuch es in 2 Minuten noch einmal.',file:'Kontoauszug von Wise (CSV)',all:'Alle Tage zeigen, nicht nur die rund um die Reise',cancel:'Abbrechen',found:'1 Transaktion zu sehen.',match:'Zuordnen',got:'1 Transaktion geholt. 2 Transaktionen konnten'},
};
const KEY='0000-synthetic-MARKER-key-000000';
type Service={savedOn:string|null;available:boolean;refuse:{code:string;params?:object}|null;bodies:unknown[];hold?:Promise<void>;rows:object[];unread:number};
async function service(page:Page,over:Partial<Service>={}){
 const state:Service={savedOn:null,available:true,refuse:null,bodies:[],rows:[],unread:0,...over};
 await page.route('**/api/v1/me/wise-{key,rows}',async route=>{
  const request=route.request(),method=request.method();
  if(method!=='GET'){state.bodies.push([method,request.postDataJSON()]);await state.hold;}
  if(method!=='GET'&&state.refuse)return route.fulfill({status:422,json:{error:errorMessage(state.refuse.code as 'KEY_BUSY',state.refuse.params as {minutes:number}),...state.refuse}});
  if(request.url().endsWith('rows'))return route.fulfill({json:{rows:state.rows,unread:state.unread,skipped:0}});
  if(method==='PUT')state.savedOn='2026-12-26';if(method==='DELETE')state.savedOn=null;
  await route.fulfill({json:{available:state.available,savedOn:state.savedOn}});
 });
 return state;
}
const nothing=async(page:Page)=>expect(await page.evaluate(()=>JSON.stringify([{...localStorage},{...sessionStorage}])+document.body.innerHTML)).not.toContain('MARKER');

for(const w of Object.values(WORDS))test.describe(w.locale,()=>{
 test.use({locale:w.locale,viewport:{width:375,height:812},timezoneId:'Europe/Berlin'});
 const enter=async(page:Page,world:{open:(tab:string)=>Promise<unknown>;dialog:ReturnType<Page['getByRole']>})=>{await world.open('settle');await page.getByRole('button',{name:w.card}).click();return world.dialog.getByRole('region',{name:w.title});};
 test('a key is entered once, and never kept in the page',async({page,world})=>{
  const state=await service(page),part=await enter(page,world);
  await part.getByRole('button',{name:w.add}).click();await fits(page,'form');expect((await new AxeBuilder({page}).include('.wise-fetch').analyze()).violations).toEqual([]);
  const field=part.getByLabel(w.key),save=part.getByRole('button',{name:w.save});await expect(field).toHaveAttribute('type','password');await expect(field).toBeFocused();
  await field.fill(KEY);await save.click();expect(state.bodies).toEqual([]);
  // Refused: the field is empty again, and the words say why.
  state.refuse={code:'KEY_REFUSED'};await part.getByLabel(w.only).check();await save.click();await expect(part.getByRole('alert')).toContainText(w.refused);await expect(field).toHaveValue('');await nothing(page);
  state.refuse=null;await field.fill(KEY);await save.click();await expect(part.getByRole('status')).toHaveText(w.saved);await expect(field).toHaveCount(0);await nothing(page);await fits(page,'saved');
  expect(state.bodies.at(-1)).toEqual(['PUT',{key:KEY,readOnly:true}]);
  await part.getByRole('button',{name:w.replace}).click();await expect(field).toHaveValue('');await part.getByRole('button',{name:w.cancel}).click();
  page.once('dialog',d=>void d.accept());await part.getByRole('button',{name:w.remove}).click();await expect(part.getByRole('status')).toContainText(w.removed);await expect(part.getByRole('button',{name:w.add})).toBeVisible();
 });
 test('fetched rows are matched like those of a file, and nothing is asked before the button is pressed',async({page,world})=>{
  const trip=world.trip(),day=trip.start;
  const state=await service(page,{savedOn:'2026-12-20',unread:2,rows:[{reference:'CARD-9',date:day,amount:-4600,currency:'EUR',text:'Harbour Lines',other:null,known:true,count:1}]}),part=await enter(page,world);
  await expect(part.getByRole('button',{name:w.get})).toBeVisible();expect(state.bodies).toEqual([]);
  await part.getByRole('button',{name:w.get}).click();await expect(part.getByRole('status')).toContainText(w.got);await expect(world.dialog).toContainText(w.unread);await expect(world.dialog.getByRole('heading',{name:w.match})).toBeVisible();expect(plain(await world.dialog.innerText())).toContain(w.found);
  await expect(world.dialog.getByLabel(w.all)).toHaveCount(0);await fits(page,'rows');expect(state.bodies).toEqual([['POST',{tripId:trip.id}]]);
  // A refusal says when to try again and takes nothing away but the list.
  state.refuse={code:'KEY_BUSY',params:{minutes:2}};await part.getByRole('button',{name:w.get}).click();await expect(part.getByRole('alert')).toContainText(w.busy);
  // Removed on another device: the key is offered to be added again.
  state.refuse={code:'KEY_MISSING'};await part.getByRole('button',{name:w.get}).click();await expect(part.getByRole('button',{name:w.add})).toBeVisible();
  // A file chosen instead takes the refusal away.
  await world.dialog.getByLabel(w.file).setInputFiles({name:'x.csv',mimeType:'text/csv',buffer:Buffer.from('not a statement')});await expect(world.dialog.locator('p.form-error')).toHaveCount(1);await expect(part.getByRole('alert')).toHaveCount(0);
 });
 test('without the right to a key there is only the file',async({page,world})=>{
  await service(page,{available:false});await enter(page,world);await expect(world.dialog.getByLabel(w.file)).toBeVisible();await expect(world.dialog.getByRole('region',{name:w.title})).toHaveCount(0);
 });
 test('a file chosen meanwhile wins over a late answer',async({page,world})=>{
  let go=()=>{};await service(page,{savedOn:'2026-12-20',hold:new Promise(done=>{go=done;}),rows:[{reference:'CARD-9',date:world.trip().start,amount:-4600,currency:'EUR',text:'Harbour Lines',other:null,known:true,count:1}]});
  const part=await enter(page,world);await part.getByRole('button',{name:w.get}).click();
  await world.dialog.getByLabel(w.file).setInputFiles({name:'x.csv',mimeType:'text/csv',buffer:Buffer.from('not a statement')});await expect(world.dialog.locator('p.form-error')).toBeVisible();
  go();await page.waitForTimeout(300);await expect(world.dialog.getByRole('heading',{name:w.match})).toHaveCount(0);await expect(world.dialog.locator('p.form-error')).toBeVisible();
 });
});
