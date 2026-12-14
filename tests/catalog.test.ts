import {parse} from '@babel/parser';
import type {Node} from '@babel/types';
import {readdirSync,readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import core from '../apps/web/src/de-core.js';
import travel from '../apps/web/src/de-travel.js';
import finance from '../apps/web/src/de-finance.js';
import errors from '../apps/web/src/de-errors.js';

const fields=(s:string)=>s.match(/\{\w+\}/g)?.sort()??[];
const catalog={...core,...travel,...finance,...errors};
it('keeps German messages consistent across features with intact interpolation fields',()=>{
 for(const part of [core,travel,finance,errors]){
  for(const [key,value] of Object.entries(part)){
   expect(value.trim(),key).not.toBe('');
   expect(value,key).toBe(catalog[key as keyof typeof catalog]);
   expect(fields(value),key).toEqual(fields(key));
  }
 }
});

function visit(value:unknown,inspect:(node:Node)=>void){
 if(!value||typeof value!=='object')return;
 if(Array.isArray(value)){for(const child of value)visit(child,inspect);return;}
 if(!('type' in value))return;
 inspect(value as Node);
 for(const child of Object.values(value))visit(child,inspect);
}
it('has German translations for every literal t or tr call in the web client',()=>{
 const root='apps/web/src/';
 const missing=new Set<string>();
 const fixed=new Set(['split','fairy','Deutsch','English','Splitfairy','/api/v1','Claude Code:','Codex, in','~/.codex/config.toml',
  'Casa das Dunas','Rua das Dunas 12, Comporta','https://www.airbnb.com/rooms/…','Frankfurt (FRA)','TP 575',
  'Rua do Diário de Notícias 39, Lisboa','https://www.chefkoch.de/rezepte/…','friend@example.com','you@example.com']);
 function checkLiteral(file:string,value:string){
  const literal=value.trim();
  if(/\p{Letter}/u.test(literal)&&!fixed.has(literal))missing.add(file+' untranslated '+literal);
 }
 for(const file of readdirSync(root).filter(name=>/\.tsx?$/.test(name))){
  const tree=parse(readFileSync(root+file,'utf8'),{sourceType:'module',plugins:['typescript','jsx']});
  visit(tree,node=>{
   if(node.type==='JSXText')checkLiteral(file,node.value);
   if(node.type==='JSXAttribute'&&node.name.type==='JSXIdentifier'&&node.value?.type==='StringLiteral'
    &&['aria-label','placeholder','title','alt','body','heading','label'].includes(node.name.name))checkLiteral(file,node.value.value);
   if(node.type!=='CallExpression'||node.callee.type!=='Identifier'||!['tr','t'].includes(node.callee.name))return;
   const [key,,context]=node.arguments;
   if(key?.type!=='StringLiteral')return;
   const id=(context?.type==='StringLiteral'?context.value+':':'')+key.value;
   if(!Object.hasOwn(catalog,id))missing.add(file+' '+id);
  });
 }
 expect([...missing]).toEqual([]);
});

import es from '../apps/web/src/es.js';
import fr from '../apps/web/src/fr.js';
import itCatalog from '../apps/web/src/it.js';
import pt from '../apps/web/src/pt-PT.js';

it.each(Object.entries({es,fr,it:itCatalog,'pt-PT':pt}))('%s covers every source and preserves parameters and whitespace',(lang,dict)=>{
 expect(Object.keys(dict).sort()).toEqual(Object.keys(catalog).sort());
 for(const [key,value] of Object.entries(dict)){
  expect(value.trim(),lang+' '+key).not.toBe('');
  expect(fields(value),key).toEqual(fields(key));
  expect(value.match(/^\s*|\s*$/g),key).toEqual(key.match(/^\s*|\s*$/g));
 }
});
