import {execFileSync} from 'node:child_process';
import {mkdir,mkdtemp,realpath,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ZodError} from 'zod';
import {afterAll,beforeAll,describe,expect,it,vi} from 'vitest';
import {Store} from '../apps/server/src/store.js';
import {openPairs} from '../packages/domain/src/duplicates.js';
import {PAIR_ANSWERS,type Command,type Trip} from '../packages/domain/src/model.js';
import {RefusedChange} from '../apps/web/src/conflicts.js';
import {setLanguage} from '../apps/web/src/language.js';
import {settleStatus} from '../packages/domain/src/settle-status.js';
import {createBackup,databaseName} from '../scripts/backup.js';
import {restoreBackup} from '../scripts/restore.js';
import {command,expense,sent} from './support/currency-trip.js';
import {dinner,freshId,pairTrip,people} from './support/pair-trip.js';
import {ensureFlock,missing} from './support/tools.js';

/** The releases a rollback goes back to, run from their tag. CI checks out every tag; a clone without it skips. */
const RELEASES=(['v0.21.0','v0.22.0','v0.23.0'] as const).map(name=>{
 let commit:string|null=null;try{commit=execFileSync('git',['rev-parse','--verify','--quiet',`refs/tags/${name}^{commit}`],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();}catch{/* no such tag here */}
 if(!commit&&process.env.CI)throw new Error(`CI must provide the ${name} tag`);
 return [name,commit] as const;
});
const noFlock=missing(ensureFlock(),'flock (util-linux)');
/** The receipt has several items; the typed cost that takes it over still has one. */
const ITEMS=[4000,3000,1000,600,400].map((amount,i)=>({label:`Item ${i+1}`,amount}));
const {olga}=people,asked=(trip:Trip)=>openPairs(trip).map(pair=>pair.map(e=>e.id).join(' '));

describe.each(RELEASES)('%s and answers about expenses entered twice',(release,commit)=>{describe.skipIf(missing(commit,`the ${release} tag`))('run from its own code',{timeout:30_000},()=>{
 let work='',old:any;
 beforeAll(async()=>{
  work=await realpath(await mkdtemp(join(tmpdir(),'splitfairy-pairs-old-')));
  const source=join(work,'old');await mkdir(source);
  execFileSync('tar',['-x','-C',source],{input:execFileSync('git',['archive',commit!,'apps','packages','scripts','package.json','tsconfig.json'],{maxBuffer:1e8})});
  await symlink(await realpath(resolve('node_modules')),join(source,'node_modules'));
  const load=(path:string)=>import(join(source,path));
  old={...await load('apps/server/src/store.ts'),...await load('scripts/backup.ts'),...await load('scripts/restore.ts'),...await load('apps/web/src/expenses.tsx'),...await load('apps/web/src/conflicts.tsx'),
   ...await load('apps/web/src/offline.ts'),...await load('apps/web/src/api.ts'),overlay:(await load('apps/web/src/overlay.ts')).overlay,setLanguage:(await load('apps/web/src/language.ts')).setLanguage};
  vi.stubGlobal('document',{activeElement:null,documentElement:{}});
 },60_000);
 afterAll(()=>{vi.unstubAllGlobals();return rm(work,{recursive:true,force:true});});

 /** `a` and `b` are two payments. `kept` took over the receipt and the stay of `gone`. `x` and `y` are an open pair. */
 function written(){
  const t=pairTrip();t.scan({id:'r1',pages:2,items:ITEMS});
  t.send('olga',{entity:'event',value:{id:'plan',title:'Walk',date:'2026-03-04',kind:'activity',participants:[]}});
  t.save('ana',dinner('a'));t.save('ben',dinner('b'),{notDuplicateOf:[{id:'a',date:'2026-03-03',total:2000}]});
  t.save('ana',dinner('kept',{category:'stay',payer:'elm'},9000));t.save('ana',dinner('gone',{category:'stay',receiptIds:['r1'],notes:'Two nights',lines:expense(9000,{},undefined,ITEMS.map(i=>i.amount)).lines},9000));
  t.send('ana',{entity:'stay',value:{id:'s',name:'Flat',from:'2026-03-02',to:'2026-03-05',guests:[{id:'ana',weight:1}],expenseId:'gone'}});
  t.resolve('ana','merge','kept','gone',{value:{notes:'Two nights'}});
  t.save('ana',dinner('x',{},700));t.save('ben',dinner('y',{},700));
  return t;
 }
 const net=(trip:Trip)=>settleStatus(trip,'2026-03-10').balances;
 const stay=(trip:Trip,over:object={})=>({...trip.stays![0],address:'Harbour 1',bookingExpense:sent(trip.expenses.find(e=>e.id==='kept')!),...over});
 const answer=(trip:Trip,answer:string,kept='x',other='y'):Command=>{
  const [k,o]=[kept,other].map(id=>trip.expenses.find(e=>e.id===id)!);
  return {mutationId:freshId(),entity:'expense',action:'resolve',expectedVersion:k.version,value:sent(k),pair:{answer:answer as 'one',id:other,version:o.version}};
 };

 it.skipIf(noFlock)('opens, edits, voids, restores, backs up and restores without losing an answer or moving money',async()=>{
  const t=written(),data=join(work,'data');
  await mkdir(join(data,'receipts',t.id),{recursive:true});for(const page of ['r1.jpg','r1.p2.jpg'])await writeFile(join(data,'receipts',t.id,page),Buffer.from([1]));
  const file=join(data,databaseName);t.store.db.prepare('VACUUM INTO ?').run(file);
  const db=new DatabaseSync(file),folder=join(work,'restored');let left:Trip;
  const {notDuplicates}=t.trip();expect(notDuplicates).toHaveLength(1);
  try{
   const previous=new old.Store(db),trip=():Trip=>previous.getTrip(olga,t.id),find=(id:string)=>trip().expenses.find(e=>e.id===id)!;
   const save=(entity:Command['entity'],value:any,version=value.version)=>previous.mutate(olga,t.id,command(entity,value,version));
   const refused=(reason:RegExp,work:()=>unknown)=>{const before=trip();expect(work).toThrow(reason);expect(trip()).toEqual(before);};
   expect(trip()).toEqual(t.trip());const start=net(trip());expect(start).toEqual(net(t.trip()));

   // Each answer still waiting on a device is refused whole. One given while saving is lost, the entry is not.
   for(const kind of PAIR_ANSWERS){
    const before=trip();let refusal:unknown;try{previous.mutate(olga,t.id,answer(before,kind));}catch(e){refusal=e;}
    expect(refusal).toBeInstanceOf(ZodError);expect(trip()).toEqual(before);
   }
   previous.mutate(olga,t.id,{...command('expense',dinner('z',{},700)),notDuplicateOf:[{id:'x',date:'2026-03-03',total:700}]});
   expect(find('z').status).toBe('posted');save('expense',{...sent(find('z')),status:'void'});expect(net(trip())).toEqual(start);

   save('trip',{name:'Lakes'},trip().version);
   save('expense',{...sent(find('a')),title:'Supper'});
   save('expense',{...sent(find('b')),status:'void'});expect(net(trip())).not.toEqual(start);
   save('expense',{...sent(find('b')),status:'posted'});expect(net(trip())).toEqual(start);
   previous.mutate(olga,t.id,{...command('event',{id:'plan'},1),action:'delete'});

   // The merged pair. A stay whose cost has a receipt cannot be saved: the known limit of a rollback.
   refused(/Receipt is not ready/,()=>save('expense',{...sent(find('gone')),status:'posted'}));
   expect([find('kept').lines.length,find('gone').lines.length,find('kept').receiptIds]).toEqual([1,5,['r1']]);
   refused(/Invalid booking cost link/,()=>save('stay',stay(trip())));
   save('expense',{...sent(find('kept')),title:'Flat by the sea',notes:'Paid'});expect(net(trip())).toEqual(start);
   save('expense',{...sent(find('kept')),status:'void'});
   save('stay',{...trip().stays![0],address:'Harbour 1',expenseId:null});
   save('expense',{...sent(find('gone')),status:'posted'});save('expense',{...sent(find('gone')),status:'void'});
   save('expense',{...sent(find('kept')),status:'posted'});expect(net(trip())).toEqual(start);
   expect(trip().notDuplicates).toEqual(notDuplicates);

   const stored=()=>db.prepare('SELECT data FROM trips ORDER BY id').all(),before=stored();
   await old.restoreBackup(await old.createBackup(data,join(work,'old-backups')),folder,data);
   expect(stored()).toEqual(before);left=trip();
   const copy=new DatabaseSync(join(folder,databaseName),{readOnly:true});
   try{expect(copy.prepare('SELECT data FROM trips ORDER BY id').all()).toEqual(before);}finally{copy.close();}
  }finally{db.close();}

  // Back on this version, from the copy the old one restored.
  const again=new DatabaseSync(join(folder,databaseName));
  try{
   const store=new Store(again),trip=()=>store.getTrip(olga,t.id);
   expect(trip()).toEqual(left);expect(net(trip())).toEqual(net(t.trip()));expect(asked(trip())).toEqual(['x y']);
   store.mutate(olga,t.id,answer(trip(),'one'));expect(asked(trip())).toEqual([]);
  }finally{again.close();}
  const own=join(work,'own');
  await restoreBackup(await createBackup(folder,join(work,'new-backups')),own,folder);
  const copy=new DatabaseSync(join(own,databaseName),{readOnly:true});
  try{expect((JSON.parse(String(copy.prepare('SELECT data FROM trips WHERE id=?').get(t.id)!.data)) as Trip).notDuplicates).toEqual(notDuplicates);}finally{copy.close();}
 },60_000);

 it.each(['en','de'])('shows the trip, and an answer waiting or refused, in "%s"',language=>{
  const t=written(),view={trip:t.trip(),role:'organizer',cursor:0},nothing=()=>{};old.setLanguage(language);
  try{
   expect(renderToStaticMarkup(createElement(old.Expenses,{trip:view.trip,user:olga,role:'organizer',save:async()=>view.trip,onScan:nothing,onReceiptAction:nothing,busy:false}))).toContain('Dinner kept');
   for(const kind of PAIR_ANSWERS){
    const waiting=answer(view.trip,kind),shown:Trip=old.overlay(view.trip,[waiting]);
    // It lays the complete `value` over the trip like an edit that changes nothing.
    expect(net(shown)).toEqual(net(view.trip));expect(shown.expenses.map(e=>e.status)).toEqual(view.trip.expenses.map(e=>e.status));
    for(const state of ['conflict','rejected'])
     expect(renderToStaticMarkup(createElement(old.RefusedChange,{entry:{id:waiting.mutationId,tripId:t.id,command:waiting,state,error:'Refused'},server:view,shown,refresh:nothing}))).toContain('Dinner x');
   }
   expect(old.classifyFailure(new old.ApiError('Invalid request',400))).toBe('rejected');
  }finally{old.setLanguage('en');}
 });

 it.each([['en','The server cannot take this answer right now.'],['de','Der Server kann diese Antwort gerade nicht annehmen.']] as const)('says in words why it refused an answer, back on this version, in "%s"',(language,words)=>{
  const t=written(),view={trip:t.trip(),role:'organizer' as const,cursor:0},waiting=answer(view.trip,'merge');
  let error='';try{new old.Store(t.store.db).mutate(olga,t.id,waiting);}catch(e){error=(e as Error).message;}
  expect(error).toMatch(/^\[/);setLanguage(language);
  // With the code that every version since v0.20.0 stores, and without it.
  try{for(const stored of [{error,code:'INVALID_INPUT'},{error}]){
   const html=renderToStaticMarkup(createElement(RefusedChange,{entry:{id:waiting.mutationId,tripId:t.id,command:waiting,state:'rejected',...stored} as never,server:view,shown:view.trip,refresh:()=>{}}));
   expect(html).toContain(words);expect(html).not.toContain('invalid_');
  }}finally{setLanguage('en');}
 });

 it('as an app that was not updated yet: enters, edits and voids against this server, and saves a stay whose cost took over a receipt',()=>{
  const t=written(),before=net(t.trip()),edit=command('stay',stay(t.trip()),t.trip().stays![0].version);
  const shown:Trip=old.overlay(t.trip(),[edit]);expect(shown.stays![0]).toMatchObject({address:'Harbour 1'});
  t.store.mutate(olga,t.id,edit);
  expect(t.trip().stays).toMatchObject([{address:'Harbour 1',expenseId:'kept'}]);expect(t.find('kept')).toMatchObject({receiptIds:['r1'],status:'posted'});expect(net(t.trip())).toEqual(before);
  // Its entry is a question for newer apps; when it voids one of a pair, a queued answer about them is refused.
  const waiting=answer(t.trip(),'merge');t.edit('ana','x',{status:'void'});
  expect(()=>t.store.mutate(olga,t.id,waiting)).toThrow(expect.objectContaining({code:'DUPLICATE_CHANGED',statusCode:409}));
  t.save('ana',dinner('n',{},700));expect(asked(t.trip())).toEqual(['y n']);
 });
});});
