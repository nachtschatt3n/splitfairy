import {execFileSync} from 'node:child_process';
import {mkdir,mkdtemp,realpath,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ZodError} from 'zod';
import {afterAll,beforeAll,describe,expect,it,vi} from 'vitest';
import {InputError,Store} from '../apps/server/src/store.js';
import {entryOf,receiptReading,type Trip} from '../packages/domain/src/model.js';
import {settleStatus} from '../packages/domain/src/settle-status.js';
import {createBackup,databaseName} from '../scripts/backup.js';
import {restoreBackup} from '../scripts/restore.js';
import {command,currencyTrip,expense,organizer,scanned,sent} from './support/currency-trip.js';
import {draftFromReceipt,restoreReview,storedReview} from '../apps/web/src/receipt-draft.js';
import {ensureFlock,missing} from './support/tools.js';

/** The releases a rollback goes back to, run from their tag. CI checks out every tag; a clone without it skips. */
const RELEASES=(['v0.19.0','v0.21.0'] as const).map(name=>{
 let commit:string|null=null;try{commit=execFileSync('git',['rev-parse','--verify','--quiet',`refs/tags/${name}^{commit}`],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();}catch{/* no such tag here */}
 if(!commit&&process.env.CI)throw new Error(`CI must provide the ${name} tag`);
 return [name,commit] as const;
});
const noFlock=missing(ensureFlock(),'flock (util-linux)');
const GBP={paid:{currency:'GBP',total:10250,rate:1.17}},reading={printed:'£',currency:'GBP',total:8765,items:[{label:'Pie',amount:8765}],pages:1};

describe.each(RELEASES)('%s and paid amounts',(release,commit)=>{describe.skipIf(missing(commit,`the ${release} tag`))('run from its own code',{timeout:30_000},()=>{
 let work='',old:any;
 beforeAll(async()=>{
  work=await realpath(await mkdtemp(join(tmpdir(),'splitfairy-currency-old-')));
  const source=join(work,'old');await mkdir(source);
  execFileSync('tar',['-x','-C',source],{input:execFileSync('git',['archive',commit!,'apps','packages','scripts','package.json','tsconfig.json'],{maxBuffer:1e8})});
  await symlink(await realpath(resolve('node_modules')),join(source,'node_modules'));
  const load=(path:string)=>import(join(source,path));
  old={...await load('apps/server/src/store.ts'),...await load('scripts/backup.ts'),...await load('scripts/restore.ts'),...await load('apps/web/src/expenses.tsx'),...await load('apps/web/src/money.tsx'),
   ...await load('apps/web/src/receipt-review.tsx'),...await load('apps/web/src/receipt-draft.ts'),...await load('apps/web/src/offline.ts'),...await load('apps/web/src/api.ts'),overlay:(await load('apps/web/src/overlay.ts')).overlay,
   // v0.19.0 is in English only.
   setLanguage:release==='v0.19.0'?undefined:(await load('apps/web/src/language.ts')).setLanguage};
  // All a dialog asks of the page while it is rendered. Not before the modules are loaded: they take a page for a whole browser.
  vi.stubGlobal('document',{activeElement:null,documentElement:{}});
 },60_000);
 afterAll(()=>{vi.unstubAllGlobals();return rm(work,{recursive:true,force:true});});

 const balance=(trip:Trip)=>settleStatus(trip,'2026-03-10').balances.cedar;
 /** Two paid expenses, one of them void, dollars, euros, a plan and an unread pound receipt. */
 function written(){
  const t=currencyTrip();
  t.settings({foreignRate:.92,rates:{GBP:1.17,CZK:.0404}});
  t.save('expense',expense(11993,GBP));                                          // Cedar +5996
  t.save('expense',expense(4040,{id:'e2',paid:{currency:'CZK',total:100000,rate:.0404}}));t.save('expense',{...sent(t.find('e2')),status:'void'},1);
  t.save('expense',expense(7314,{id:'e3',entryCurrency:'USD',entryTotal:7950,entryRate:.92},[['elm',7314]])); // Cedar -3657
  t.save('event',{id:'plan',title:'Walk',date:'2026-03-04',kind:'activity',participants:[],version:0});
  t.put(trip=>{trip.receipts.push(scanned({reading}));});
  return t;
 }
 const render=(trip:Trip,expenseId='e1')=>{
  const user={id:organizer.id,email:organizer.email,name:'O',admin:true},nothing=()=>{},save=async()=>trip;
  return [createElement(old.Expenses,{trip,user,role:'organizer',save,onScan:nothing,onReceiptAction:nothing,busy:false}),
   createElement(old.ExpenseSheet,{trip,expense:trip.expenses.find(e=>e.id===expenseId),editable:true,save,busy:false,onClose:nothing}),
   ...trip.receipts.slice(0,1).map(receipt=>createElement(old.ReceiptReview,{trip,receipt,today:'2026-03-05',busy:false,onClose:nothing,save,onDismiss:nothing}))].map(element=>renderToStaticMarkup(element)).join('\n');
 };

 it.skipIf(noFlock)('opens, edits, voids, restores, re-prices, backs up and restores without moving money',async()=>{
  const t=written(),data=join(work,'data');
  await mkdir(join(data,'receipts',t.id),{recursive:true});await writeFile(join(data,'receipts',t.id,'r1.jpg'),Buffer.from([1]));
  const file=join(data,databaseName);t.store.db.prepare('VACUUM INTO ?').run(file);
  const db=new DatabaseSync(file);let folder='';
  try{
   const previous=new old.Store(db),trip=():Trip=>previous.getTrip(organizer,t.id),find=(id:string)=>trip().expenses.find(e=>e.id===id)!;
   const save=(entity:any,value:unknown,version:number)=>previous.mutate(organizer,t.id,command(entity,value,version));
   expect(trip()).toEqual(t.trip());expect(balance(trip())).toBe(2339);
   const html=render(trip());
   expect(html).toContain('€119.93');expect(html).not.toMatch(/102\.50|87\.65|1,?000\.00|£/);

   save('trip',{name:'Lakes',foreignRate:.95},trip().version);
   expect(trip()).toMatchObject({name:'Lakes',rates:{GBP:1.17,CZK:.0404}});
   const shares=find('e1').allocations;
   save('expense',{...sent(find('e1')),title:'Supper'},1);
   expect(find('e1')).toMatchObject({title:'Supper',total:11993,allocations:shares});expect('paid' in find('e1')).toBe(false);
   expect(balance(trip())).toBe(2339);
   save('expense',{...sent(find('e1')),status:'void'},2);expect(balance(trip())).toBe(-3657);
   save('expense',{...sent(find('e1')),status:'posted'},3);expect(balance(trip())).toBe(2339);
   save('expense',{...sent(find('e2')),status:'posted'},2);expect(balance(trip())).toBe(4359);
   save('expense',expense(10000,{version:4}),4);expect(balance(trip())).toBe(3363);
   previous.mutate(organizer,t.id,{...command('event',{id:'plan'},1),action:'delete'});
   expect(render(trip())).toContain('€100.00');

   const stored=()=>db.prepare('SELECT data FROM trips').get(),before=stored();
   folder=join(work,'restored');
   await old.restoreBackup(await old.createBackup(data,join(work,'old-backups')),folder,data);
   expect(stored()).toEqual(before);
   const copy=new DatabaseSync(join(folder,databaseName),{readOnly:true});
   try{expect(copy.prepare('SELECT data FROM trips').get()).toEqual(before);}finally{copy.close();}
  }finally{db.close();}

  // Back on this version, from the copy the old one restored.
  const again=new DatabaseSync(join(folder,databaseName));
  try{
   const store=new Store(again),trip=store.getTrip(organizer,t.id);
   expect(balance(trip)).toBe(3363);expect(entryOf(trip.expenses[0])).toBeUndefined();
   expect(store.expenseRevisions(organizer,t.id,'e1').map(r=>r.expense.paid).filter(Boolean)).toEqual([GBP.paid]);
   expect(receiptReading(trip.receipts[0])).toEqual(reading);
   store.mutate(organizer,t.id,command('expense',{...sent(trip.expenses[0]),total:11993,payers:[{familyId:'cedar',amount:11993}],lines:expense(11993).lines,...GBP},5));
   expect(balance(store.getTrip(organizer,t.id))).toBe(4359);
  }finally{again.close();}
  const own=join(work,'own');
  await restoreBackup(await createBackup(folder,join(work,'new-backups')),own,folder);
 },60_000);

 it('opens and edits a stay whose cost was paid in pounds',()=>{
  const t=currencyTrip();t.settings({rates:{GBP:1.17}});
  const stay=(cost:object,version:number)=>({id:'s1',name:'Flat',from:'2026-03-02',to:'2026-03-05',guests:[{id:'ana',weight:1}],expenseId:'e1',bookingExpense:{...cost,category:'stay'},version});
  t.save('stay',stay(expense(11993,GBP),0));
  const written=JSON.stringify(t.trip()),store=new old.Store(new DatabaseSync(':memory:')),r=currencyTrip('EUR',store);
  r.put(trip=>{Object.assign(trip,JSON.parse(written),{id:r.id});});
  expect(balance(r.trip())).toBe(5996);
  r.save('stay',{...r.trip().stays![0],name:'Loft'},1);expect(r.find().paid).toEqual(GBP.paid);
  r.save('stay',stay(expense(12000,{version:1}),2),2);
  expect(r.trip().stays![0]).toMatchObject({name:'Flat',expenseId:'e1'});expect(r.find().total).toBe(12000);expect('paid' in r.find()).toBe(false);expect(balance(r.trip())).toBe(6000);
  // The same edit from its app, against this server: the title may change, the amount is refused.
  t.save('stay',stay(expense(11993,{title:'Flat, two nights',version:1}),1),1);expect(t.find()).toMatchObject({title:'Flat, two nights',...GBP});
  const before=t.trip();
  expect(()=>t.save('stay',stay(expense(12000,{version:2}),2),2)).toThrow(/paid in GBP.*Update the app/);expect(t.trip()).toEqual(before);
 });

 it('would lock the money away with pounds in the older fields, which is why they are not there',()=>{
  const bad={entryCurrency:'GBP',entryTotal:10250,entryRate:1.17},t=currencyTrip('EUR',new old.Store(new DatabaseSync(':memory:')));
  t.save('expense',expense(11993));t.put(trip=>{Object.assign(trip.expenses[0],bad);});
  expect(()=>render(t.trip())).toThrow(/reading 'format'/);
  expect(()=>t.save('expense',{...sent(t.find()),status:'void'},1)).toThrow(/entryCurrency/);
  const r=currencyTrip();r.put(trip=>{trip.receipts.push(scanned({currency:'GBP',total:8765}));trip.expenses.push({...expense(100),allocations:[],authorId:'u1'});});
  expect(()=>render(r.trip())).toThrow(/reading 'format'/);
 });

 it('takes a queued command of this version, with the right total',()=>{
  const t=currencyTrip('EUR',new old.Store(new DatabaseSync(':memory:')));
  t.save('expense',expense(11993,GBP));
  expect(t.find()).toMatchObject({total:11993,allocations:[{amount:5997},{amount:5996}]});expect('paid' in t.find()).toBe(false);
  t.settings({rates:{GBP:1.17}});expect('rates' in t.trip()).toBe(false);
  t.save('expense',expense(10250,{paid:null,version:1}),1);
  expect(t.find().total).toBe(10250);expect('paid' in t.find()).toBe(false);
 });

 it('opens a review kept by this version empty, never as euros',()=>{
  const t=written(),trip=t.trip(),receipt=trip.receipts[0];let n=0;const key=()=>`k${++n}`;
  const mine=draftFromReceipt(receipt,trip,'2026-03-05',key);expect(mine).toMatchObject({currency:'GBP',total:'87.65'});
  const open=(stored:object)=>old.restoreDraft(JSON.parse(JSON.stringify(stored)),old.draftFromReceipt(receipt,trip,'2026-03-05',key));
  expect(open(storedReview(mine,{},receipt,trip).draft)).toMatchObject({currency:'EUR',total:'',items:[]});
  // What someone types there comes back without a currency, so this version asks; an untouched one shows what was read.
  const back=(typed:object)=>restoreReview(JSON.parse(JSON.stringify({draft:{...old.draftFromReceipt(receipt,trip,'2026-03-05',key),...typed},splits:{}})),mine,receipt);
  expect(back({total:'102.55'})).toMatchObject({currency:'',total:'102.55'});expect(back({title:'Pie'})).toMatchObject({title:'Pie',currency:'GBP',total:'87.65'});
  // Without the empty one beside it, the pounds would turn into euros.
  expect(open(mine)).toMatchObject({currency:'EUR',total:'87.65'});
 });

 describe('as an app that was not updated yet, against this server',()=>{
  const drop=(e:object)=>{const {paid:_,...value}=sent(e);return value;};
  const kept=(t:ReturnType<typeof written>,send:()=>unknown,reason:RegExp)=>{
   const before=t.trip();let refusal:any;
   try{send();}catch(error){refusal=error;}
   // Both are answered with 400.
   expect(refusal instanceof InputError||refusal instanceof ZodError).toBe(true);expect(refusal.message).toMatch(reason);
   // 'rejected' leaves the command under Sync & history with the reason.
   expect(old.classifyFailure(new old.ApiError(refusal.message,400))).toBe('rejected');
   expect(t.trip()).toEqual(before);
  };
  it('shows the trip',()=>{const html=render(written().trip());expect(html).toContain('€119.93');expect(html).not.toMatch(/102\.50|87\.65|£/);});
  it.skipIf(release==='v0.19.0')('shows it in German',()=>{
   old.setLanguage('de');
   try{const html=render(written().trip());expect(html).toMatch(/119,93\s€/);expect(html).not.toMatch(/102,50|87,65|£/);}finally{old.setLanguage('en');}
  });
  it.each([['with it',sent],['without it',drop]] as const)('edits everything but the amount, sending `paid` back %s',(_name,value)=>{
   const t=written(),edit=command('expense',{...value(t.find()),title:'Supper',date:'2026-03-04',notes:'x',payers:[{familyId:'elm',amount:11993}]},1);
   expect(old.overlay(t.trip(),[edit]).expenses[0].total).toBe(11993);
   t.store.mutate(organizer,t.id,edit);
   expect(t.find()).toMatchObject({title:'Supper',total:11993,...GBP});
   t.save('expense',{...value(t.find()),status:'void'},2);t.save('expense',{...value(t.find()),status:'posted'},3);
   expect(t.find()).toMatchObject({status:'posted',...GBP});
  });
  it('is refused another amount',()=>{
   const t=written(),{lines,payers,total}=expense(12000);
   kept(t,()=>t.save('expense',{...sent(t.find()),lines,payers,total},1),/converted amount does not match/);
   kept(t,()=>t.save('expense',{...drop(t.find()),lines,payers,total},1),/paid in GBP/);
  });
  it('is refused dollars while `paid` is still in the command',()=>{
   const t=written(),{lines,payers,total}=expense(9430);
   kept(t,()=>t.save('expense',{...sent(t.find()),lines,payers,total,entryCurrency:'USD',entryTotal:10250,entryRate:.92},1),/one currency only/);
  });
  it('books euros and dollars as before, and changes its own rate only',()=>{
   const t=written();
   t.save('expense',expense(7314,{id:'n1',entryCurrency:'USD',entryTotal:7950,entryRate:.92}));t.save('expense',expense(5000,{id:'n2'}));
   t.settings({name:'Lakes',foreignRate:.9});
   expect(t.trip()).toMatchObject({foreignRate:.9,rates:{GBP:1.17,CZK:.0404}});
  });
  it('offers no foreign number from a receipt, and cannot post what a person types there as euros',()=>{
   const t=written(),receipt=t.trip().receipts[0];let n=0;const key=()=>`k${++n}`;
   const draft=old.draftFromReceipt(receipt,t.trip(),'2026-03-05',key);
   expect(draft).toMatchObject({total:'',items:[],currency:'EUR'});expect(old.reviewSummary(draft,t.trip()).ready).toBe(false);
   const typed=old.expenseFromDraft({...draft,total:'87.65',items:[{key:'k',label:'Pie',amount:'87.65',target:''}]},t.trip(),'r1',key);
   kept(t,()=>t.save('expense',typed),/which currency/);
   expect(t.trip().receipts[0].status).toBe('review');
  });
 });
});});
