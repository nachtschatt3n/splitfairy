import {readdirSync,readFileSync} from 'node:fs';
import {isValidElement,type ReactNode} from 'react';
import {expect,it,describe} from 'vitest';
import {bothOf} from '../apps/web/src/i18n/messages.js';
import {GERMAN_ERRORS,LOCAL_ERRORS} from '../apps/web/src/i18n/errors.js';
import {ERRORS} from '../packages/domain/src/errors.js';
import {PENDING} from './support/i18n-pending.js';
import {untranslated} from './support/i18n-scan.js';

const root='apps/web/src/';
/** Formats live in format.ts, and airline names are names. */
const HOME=['format.ts','airlines.tsx'];
const files=readdirSync(root).filter(f=>/\.tsx?$/.test(f)&&!HOME.includes(f));
// While converting, check your own file: I18N_CHECK=people.tsx npx vitest run tests/i18n-check.test.ts ("all" for what is left).
const asked=process.env.I18N_CHECK,chosen=asked==='all'?files:asked?.split(',');

describe('converted screens',()=>{
 it('lists only files that exist, with a catalogue that exists',()=>{
  const catalogues=readdirSync(`${root}i18n`);
  for(const [file,catalogue] of Object.entries(PENDING)){expect(files).toContain(file);expect(catalogues).toContain(catalogue);}
  for(const file of chosen??[])expect(files).toContain(file);
 });
 it.each(chosen??files.filter(f=>!Object.hasOwn(PENDING,f)))('%s has no text or format of its own',file=>{
  expect(untranslated(file,readFileSync(root+file,'utf8')).map(x=>`${file}:${x}`)).toEqual([]);
 });
});

describe('the check itself',()=>{
 const scan=(body:string)=>untranslated('x.tsx',`import {t as words} from './i18n/common.js';import {t} from './i18n/plan.js';\n${body}`);
 it.each([
  'const A=()=><p>Save it</p>;',
  "const A=()=><p>{n===1?'person':'people'}</p>;",
  "const A=()=><p>{n} item{n===1?'':'s'}</p>;",
  'const A=()=><p>{`${n} left`}</p>;',
  'const A=()=><button aria-label="close"/>;',
  'const A=()=><Empty heading={`No ${what}`}/>;',
  "const A=()=>{setError('Enter an amount.');};",
  "const A=()=>{if(!confirm(`Delete ${name}?`))return;};",
  "const HELP={equal:'Choose who shares it.'};",
  "const KINDS=[['car','Car']];",
  "const A=()=>new Error('Could not save');",
  'const title=t.title;',
  'const {title}=t;',
  'const ROWS=[words.close];',
  "const A=()=><i>{new Date(x).toLocaleDateString('en-GB')}</i>;",
  'const A=()=>(n/100).toFixed(2);',
  "const A=()=>new Intl.DateTimeFormat('en-GB');",
  'const A=()=>t.kind.toLowerCase();',
  'const A=()=>setError(err.message);',
 ])('finds %s',body=>expect(scan(body)).not.toEqual([]));
 it.each([
  'const A=()=><p className="card wide">{t.title} · {words.nights(3)}</p>;',
  "const A=()=>kind==='Escape'?t.a:t.b;",
  'const A=()=><span className="brand">split<b>fairy</b></span>;',
  "const A=()=>fetch('/x',{method:'POST',headers:{'Content-Type':'application/json'}});",
  "const rows=()=>['Repayment to'];// i18n-ignore: the CSV stays English",
  'type A={x:"Some text"};',
  'const A=()=><button type="button" className={on?\'btn on\':\'btn\'}>{t.go}</button>;',
 ])('accepts %s',body=>expect(scan(body)).toEqual([]));
});

type Leaf={path:string;value:unknown};
const leaves=(value:unknown,path=''):Leaf[]=>value&&typeof value==='object'&&!isValidElement(value)
 ?Object.entries(value).flatMap(([k,v])=>leaves(v,path?`${path}.${k}`:k)):[{path,value}];
/** The words of a text; for one with parameters, its source. */
const words=(value:unknown):string=>typeof value==='function'?String(value):Array.isArray(value)?value.map(words).join(' ')
 :isValidElement<{children?:ReactNode}>(value)?words(value.props.children):typeof value==='string'?value:'';
/** Formal address inside a sentence. "Sie" that starts one can be an ordinary pronoun. */
const formal=/[\p{Ll},;:] (Sie|Ihnen|Ihr(e[nmrs]?)?)\b/u;

describe('catalogues',()=>{
 it.each(readdirSync(`${root}i18n`).filter(f=>f.endsWith('.tsx')))('%s says everything in both languages',async file=>{
  const {t}=await import(`../apps/web/src/i18n/${file.slice(0,-4)}.tsx`),both=bothOf<object>(t)!;
  const en=leaves(both.en),de=new Map(leaves(both.de).map(x=>[x.path,x.value]));
  expect([...de.keys()].sort()).toEqual(en.map(x=>x.path).sort());
  for(const {path,value} of en){
   const german=de.get(path);
   expect(typeof german,path).toBe(typeof value);
   expect(words(german).trim(),path).not.toBe('');
   expect(words(german),path).not.toMatch(formal);
   if(typeof value==='function')expect((german as Function).length,path).toBeLessThanOrEqual(value.length);
   else if(words(value).includes(' '))expect(words(german),`${path} is still English`).not.toBe(words(value));
  }
 });
 it('has a German text for every error, with the same parameters',()=>{
  const english:Record<string,unknown>={...ERRORS,...LOCAL_ERRORS};
  expect(Object.keys(GERMAN_ERRORS).sort()).toEqual(Object.keys(english).sort());
  for(const [code,text] of Object.entries(GERMAN_ERRORS)){expect(typeof text,code).toBe(typeof english[code]);expect(words(text),code).not.toMatch(formal);}
 });
});
