import {countMessage} from '../apps/web/src/counts.js';
import {afterEach,expect,it} from 'vitest';
import {resolveLanguage,activate,t,locale} from '../apps/web/src/i18n.js';
import {formatCurrency} from '../apps/web/src/currency.js';
import {cents,fmt,money} from '../apps/web/src/common.js';

afterEach(()=>activate('en'));
it('respects manual preference and resolves supported browser languages in order',()=>{
 expect(resolveLanguage('en',['de'])).toBe('en');
 expect(resolveLanguage(null,['nl','de-AT','en'])).toBe('de');
 expect(resolveLanguage(null,['deceptive','nl'])).toBe('en');
 expect(resolveLanguage(null,['en-US','de'])).toBe('en');
});
it('changes presentation without changing the amount or currency',()=>{
 activate('de');
 expect(locale()).toBe('de-DE');
 expect(t('Sign in')).toBe('Anmelden');
 expect(t('constructor')).toBe('constructor');
 expect(t('Unknown {name}',{name:'$& {name}'})).toBe('Unknown $& {name}');
 expect(fmt('2026-10-03')).toMatch(/^Sa/);
 expect(formatCurrency(123456,'USD')).toMatch(/^1\.234,56\s\$$/);
 expect(formatCurrency(-1,undefined)).toMatch(/^-0,01\s€/);
 expect(cents('12,34')).toBe(1234);
 expect(cents('12.34')).toBe(1234);
 expect(cents('1.234,56')).toBeNaN();
 activate('en');
 expect(t('Sign in')).toBe('Sign in');
 expect(formatCurrency(123456,'USD')).toBe('$1,234.56');
});
it('formats whole plural messages with the active locale',()=>{
 for(const lang of ['en','de','es','fr','it','pt-PT'] as const){
  activate(lang);
  for(const key of ['days','overdue','logout','queued','ready','uploaded','failed'] as const)
   for(const count of [0,1,2,5,11,21,22,101])expect(countMessage(key,count,2)).toContain(String(count));
 }
 activate('de');
 expect(countMessage('overdue',1)).toBe('Seit 1 Tag überfällig · abrechnen');
 expect(countMessage('overdue',2)).toBe('Seit 2 Tagen überfällig · abrechnen');
 activate('en');
 expect(countMessage('failed',1,2)).toBe('2 receipts uploaded; 1 receipt could not be uploaded. Try it again.');
});

it.each([
 ['es','es-ES','es-MX','Iniciar sesión'],
 ['fr','fr-FR','fr-CH','Se connecter'],
 ['it','it-IT','it-IT','Accedi'],
 ['pt-PT','pt-PT','pt','Iniciar sessão'],
] as const)('uses %s across the app and respects trip currency', (lang,region,browser,label)=>{
 expect(resolveLanguage(null,['nl',browser,'de'])).toBe(lang);
 activate(lang);
 expect(t('Sign in')).toBe(label);
 expect(locale()).toBe(region);
 for(const currency of ['EUR','USD'] as const){
  const expected=new Intl.NumberFormat(region,{style:'currency',currency});
  expect(formatCurrency(123456,currency)).toBe(expected.format(1234.56));
  expect(formatCurrency(-1,currency)).toBe(expected.format(-0.01));
 }
 expect(cents(money(123456))).toBe(123456);
 expect(money(123456)).toBe('1234,56');
 expect(t('Welcome, {name}!',{name:'$& {test}'})).toContain('$& {test}');
});
