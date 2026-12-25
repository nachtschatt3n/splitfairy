import {readdirSync,readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {REPORT_LIMITS,SCREENS} from '../packages/domain/src/reports.js';
import {ERRORS} from '../packages/domain/src/errors.js';
import {fixedErrors,GERMAN_ERRORS,LOCAL_ERRORS} from '../apps/web/src/i18n/errors.js';
import {bothOf,fixedTexts,messages} from '../apps/web/src/i18n/messages.js';
import {t as app} from '../apps/web/src/i18n/app.js';
import {t as journey} from '../apps/web/src/i18n/journey.js';
import {t as packing} from '../apps/web/src/i18n/packing.js';
import {t as people} from '../apps/web/src/i18n/people.js';
import {t as plan} from '../apps/web/src/i18n/plan.js';
import {DIALOGS,PICTURED} from './support/picture-screens.js';

const web='apps/web/src/';
describe('the fixed texts a picture may show',()=>{
 it('are the strings of every catalogue, in one language only',()=>{
  const en=fixedTexts('en'),de=fixedTexts('de');
  // Whatever is a string directly in a catalogue and not an example. A text may still equal an example, so those come from the keys.
  for(const catalogue of [app,plan,packing] as object[])for(const [language,texts] of [['en',en],['de',de]] as const)
   for(const [key,text] of Object.entries(bothOf(catalogue)![language]))if(typeof text==='string'&&!/example$/i.test(key))expect(texts).toContain(text.replace(/\s+/g,' ').trim());
  expect(en).toContain('Sign out');expect(de).toContain('Abmelden');expect(en).not.toContain('Abmelden');expect(de).not.toContain('Sign out');
 });
 it('leave out every example, also the names in them',()=>{
  const en=fixedTexts('en'),de=fixedTexts('de');
  for(const text of ['Casa das Dunas','Linden car','The Millers','Frankfurt (FRA)','Tasca do Chico','Ben cooks','Summer in Italy','Grilled sardines'])expect(en,text).not.toContain(text);
  for(const text of ['z. B. Casa das Dunas','Auto Müller','Familie Müller','Berlin (BER)','Ben kocht','Sommer in Italien','Gegrillte Sardinen'])expect(de,text).not.toContain(text);
  // They are still what the app shows in its empty fields.
  expect([journey.stayExample,packing.nameExample,people.family.example,plan.restaurantExample,app.newTrip.example]).toEqual(['Casa das Dunas','Linden car','The Millers','Tasca do Chico','Summer in Italy']);
 });
 it('leave out a text that takes a value, and take what stands inside JSX and lists',()=>{
  const element=(children:unknown)=>({$$typeof:Symbol.for('react.transitional.element'),type:'b',key:'secret key',props:{title:'secret title',children}});
  messages({picked:(name:string)=>`Synthetic ${name}`,nested:{deep:['Synthetic one',{example:'Synthetic example'}]},rich:element(['Synthetic  two ',element('Synthetic three')])},{picked:(name:string)=>`Erfunden ${name}`,nested:{deep:['Erfunden eins',{example:'Erfundenes Beispiel'}]},rich:element(['Erfunden zwei',element('Erfunden drei')])});
  expect([...fixedTexts('en')].filter(text=>/synthetic|secret/i.test(text)).sort()).toEqual(['Synthetic one','Synthetic three','Synthetic two']);
  expect([...fixedTexts('de')].filter(text=>/erfunden|secret/i.test(text)).sort()).toEqual(['Erfunden drei','Erfunden eins','Erfunden zwei']);
 });
 it('include the error texts without a value, in both languages',()=>{
  const en=fixedErrors('en'),de=fixedErrors('de');
  expect(en).toEqual(expect.arrayContaining([ERRORS.ALREADY_MEMBER,LOCAL_ERRORS.TRIP_READ_ONLY]));
  expect(de).toEqual(expect.arrayContaining([GERMAN_ERRORS.ALREADY_MEMBER,GERMAN_ERRORS.TRIP_READ_ONLY]));
  expect(en.length).toBe(de.length);expect(en.every(text=>typeof text==='string')).toBe(true);
 });
});

describe('the list of screens',()=>{
 /** The function a position belongs to: the last one declared before it at the start of a line. */
 const owner=(source:string,at:number)=>[...source.slice(0,at).matchAll(/^(?:export )?(?:async )?(?:function|const) (\w+)/gm)].at(-1)?.[1];
 const dialogs=readdirSync(web).filter(f=>f.endsWith('.tsx')).flatMap(file=>{
  const source=readFileSync(web+file,'utf8');
  return [...source.matchAll(/<Sheet\b|role="dialog"(?!\])/g)].map(found=>`${file}:${owner(source,found.index)}`);
 });
 it('has every dialog of the app',()=>{
  // Fails when one is new or gone: see tests/support/picture-screens.ts. The feedback form is never in its own picture.
  expect([...new Set(dialogs)].filter(name=>!name.startsWith('feedback.tsx:')).sort()).toEqual(Object.keys(DIALOGS).sort());
 });
 it('tries every screen a report can name, and each dialog under its own name',()=>{
  expect(Object.keys(PICTURED).sort()).toEqual([...SCREENS].sort());
  expect(Object.values(DIALOGS).flatMap(names=>Array.isArray(names)?names:[]).sort()).toEqual(SCREENS.filter(name=>PICTURED[name]==='dialog').sort());
 });
});

it('finds the parts of the page it hides by names the app still uses',()=>{
 const source=readFileSync(web+'picture.ts','utf8'),pages=readdirSync(web).filter(f=>f.endsWith('.tsx')).map(f=>readFileSync(web+f,'utf8')).join('\n');
 for(const name of ['wise-card','wise-sheet','wise-mark','spend-bar','progress','airline-badge']){expect(source).toContain(`.${name}`);expect(pages,name).toMatch(new RegExp(`className="[^"]*\\b${name}\\b`));}
 for(const name of ['positive','negative','refund']){expect(source).toContain(`'${name}'`);expect(pages,name).toMatch(new RegExp(`['" ]${name}['"]`));}
 expect(REPORT_LIMITS.pictureWaitMs).toBe(4000);
});
