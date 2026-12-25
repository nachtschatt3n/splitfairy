import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {cpSync,mkdtempSync,readdirSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import fastifyStatic from '@fastify/static';
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {shippedApp} from '../apps/server/src/source-lines.js';
import {start,oneTrip} from './support/one-trip.js';

const checkMaps=createRequire(import.meta.url)(resolve('scripts/container/check-maps.cjs')) as (dist:string)=>void;
/** The real build, in a folder of its own. */
let work='',dist='',build='',code='';
beforeAll(()=>{
 work=realpathSync(mkdtempSync(join(tmpdir(),'sf-maps-')));dist=join(work,'dist');
 const {NODE_ENV:_,...env}=process.env;
 execFileSync(process.execPath,['node_modules/vite/bin/vite.js','build','--outDir',join(dist,'web'),'--emptyOutDir','--logLevel','error'],{env,stdio:['ignore','ignore','inherit']});
 build=shippedApp(dist,()=>{}).build!;code=readFileSync(join(dist,'web/assets',`index-${build}.js`),'utf8');
},120_000);
afterAll(()=>rmSync(work,{recursive:true,force:true}));
/** Where a text is in the shipped file, as a browser counts. */
const position=(text:string)=>{const index=code.indexOf(text);expect(index,text).toBeGreaterThan(-1);const before=code.slice(0,index).split('\n');return `index-${build}.js:${before.length}:${before.at(-1)!.length+1}`;};
const lineOf=(file:string,text:string)=>readFileSync(file,'utf8').split('\n').findIndex(line=>line.includes(text))+1;

describe('the build',()=>{
 it('keeps the source maps out of everything that is served',()=>{
  const files=readdirSync(join(dist,'web'),{recursive:true}) as string[];
  expect(files.filter(name=>name.endsWith('.map'))).toEqual([]);
  for(const name of files.filter(name=>/\.(js|css|html|webmanifest)$/.test(name)))expect(readFileSync(join(dist,'web',name),'utf8'),name).not.toMatch(/sourceMappingURL|\.js\.map/);
  const offline=readFileSync(join(dist,'web/sw.js'),'utf8');expect(offline).toContain(`index-${build}.js`);expect(offline).not.toMatch(/maps\/|\.map"/);
  expect(readdirSync(join(dist,'maps')).sort()).toEqual(readdirSync(join(dist,'web/assets')).filter(name=>name.endsWith('.js')).map(name=>`${name}.map`).sort());
  expect(()=>checkMaps(dist)).not.toThrow();
 });
 it('leaves the text of the sources and the folders of the machine out of the maps',()=>{
  const map=JSON.parse(readFileSync(join(dist,'maps',`index-${build}.js.map`),'utf8'));
  expect(map.sourcesContent).toBeUndefined();expect(map.sources).toContain('apps/web/src/main.tsx');
  for(const source of map.sources)expect(source).toMatch(/^(apps|packages|node_modules|rolldown|vite)\/[\w@./-]+$/);
 });
 it.each<[string,(web:string)=>void]>([
  ['a map in the public folder',web=>writeFileSync(join(web,'workbox-1.js.map'),'{}')],['a map that is named',web=>writeFileSync(join(web,'sw.js'),'//# sourceMappingURL=sw.js.map')],
  ['a map in the offline download',web=>writeFileSync(join(web,'sw.js'),'[{url:"assets/index-a.js.map"}]')],['missing maps',web=>rmSync(join(web,'../maps'),{recursive:true})],
  ['an empty map',web=>writeFileSync(join(web,'../maps',`index-${build}.js.map`),'{"mappings":"","sources":[]}')],['no app',web=>rmSync(join(web,'assets',`index-${build}.js`))],
 ])('is refused for the image with %s',(_label,spoil)=>{
  const copy=join(work,'copy');cpSync(dist,copy,{recursive:true});
  try{spoil(join(copy,'web'));expect(()=>checkMaps(copy)).toThrow();}finally{rmSync(copy,{recursive:true});}
 });
});

describe('a position of the shipped build',()=>{
 it('leads to the right line of the source, and nothing leads to Wise',async()=>{
  const app=shippedApp(dist,()=>{throw new Error('unusable');}),marked='EvalError';
  const crash=position(marked),wise=position('Linked to your Wise transaction');
  const found=await app.lines([crash,wise,`index-${build}.js:99999:1`,'index-nowhere.js:1:1']);
  expect(found.get(crash)).toBe(`packages/domain/src/crash.ts:${lineOf('packages/domain/src/crash.ts',`'${marked}'`)}`);
  expect(found.get(wise)).toBeNull();expect(found.get(`index-${build}.js:99999:1`)).toBe(`index-${build}.js:99999:1`);expect(found.get('index-nowhere.js:1:1')).toBe('index-nowhere.js:1:1');
 });
});

describe('the server',()=>{
 oneTrip();
 it('does not serve a map under any address',async()=>{
  const app=await start({dist});await app.register(fastifyStatic,{root:join(dist,'web'),prefix:'/'});
  expect((await app.inject(`/assets/index-${build}.js`)).statusCode).toBe(200);
  for(const url of [`/assets/index-${build}.js.map`,`/maps/index-${build}.js.map`,`/../maps/index-${build}.js.map`,`/%2e%2e/maps/index-${build}.js.map`,`/assets/..%2f..%2fmaps/index-${build}.js.map`]){const answer=await app.inject(url);expect(answer.statusCode,url).toBeGreaterThanOrEqual(400);expect(answer.body).not.toContain('mappings');}
 });
});
