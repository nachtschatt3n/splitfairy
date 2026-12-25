import {execFileSync} from 'node:child_process';
import {mkdir,mkdtemp,realpath,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {claimReceipt,processReceipt,receiptPage} from '../apps/server/src/receipt.js';
import {Store} from '../apps/server/src/store.js';
import {CREDIT_PAYER,CREDIT_SHARED,draftFromReceipt,expenseFromDraft,restoreReview,reviewSummary,storedReview} from '../apps/web/src/receipt-draft.js';
import {receiptCredits,type Trip} from '../packages/domain/src/model.js';
import {settleStatus} from '../packages/domain/src/settle-status.js';
import {command,currencyTrip,organizer,scanned,sent} from './support/currency-trip.js';
import {missing} from './support/tools.js';

/** The release a rollback goes back to, run from its tag. CI checks out every tag; a clone without it skips. */
const RELEASE='v1.0.0';
let commit:string|null=null;try{commit=execFileSync('git',['rev-parse','--verify','--quiet',`refs/tags/${RELEASE}^{commit}`],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();}catch{/* no such tag here */}
if(!commit&&process.env.CI)throw new Error(`CI must provide the ${RELEASE} tag`);
/** Goods of 105.00, a reward of 20.00, 85.00 charged. */
const ANSWER={merchant:'Marina Market',date:'03.03.2026',total:85,items:[{label:'Goods',amount:96.3},{label:'Tax',amount:8.7},{label:'Reward',amount:-20}]};
const LINES=[{label:'Reward',amount:2000}];

describe.skipIf(missing(commit,`the ${RELEASE} tag`))(`${RELEASE} and credits, run from its own code`,{timeout:30_000},()=>{
 let work='',old:any,n=0;const key=()=>`k${++n}`;
 beforeAll(async()=>{
  work=await realpath(await mkdtemp(join(tmpdir(),'splitfairy-credits-old-')));
  const source=join(work,'old');await mkdir(source);
  execFileSync('tar',['-x','-C',source],{input:execFileSync('git',['archive',commit!,'apps','packages','package.json','tsconfig.json'],{maxBuffer:1e8})});
  await symlink(await realpath(resolve('node_modules')),join(source,'node_modules'));
  const load=(path:string)=>import(join(source,path));
  old={...await load('apps/server/src/store.ts'),...await load('apps/web/src/receipt-draft.ts'),processReceipt:(await load('apps/server/src/receipt.ts')).processReceipt,setLanguage:(await load('apps/web/src/language.ts')).setLanguage};
 },60_000);
 afterAll(()=>rm(work,{recursive:true,force:true}));

 /** Two receipts read by this version, in euros and in pounds. */
 async function written(){
  const t=currencyTrip();t.settings({rates:{GBP:1.17}});
  t.put(trip=>{trip.receipts=['r1','r2'].map(id=>scanned({id,status:'queued',merchant:'',date:''}));});
  await mkdir(join(work,'receipts',t.id),{recursive:true});
  for(const [id,currency] of [['r1','EUR'],['r2','£']]){
   await writeFile(join(work,'receipts',t.id,`${id}.jpg`),Buffer.from([1,2,3]));
   await processReceipt(t.store,work,'http://vision.invalid','m',claimReceipt(t.store)!,async()=>Response.json({message:{content:JSON.stringify({...ANSWER,currency})}}));
  }
  expect(t.trip().receipts.map(r=>[r.status,receiptCredits(r)])).toEqual([['review',LINES],['review',LINES]]);
  return t;
 }
 const draftOf=(trip:Trip,id='r1')=>{const draft=draftFromReceipt(trip.receipts.find(r=>r.id===id)!,trip,'',key);return {...draft,items:draft.items.map(i=>i.credit?i:{...i,needsTarget:false})};};
 const answered=(trip:Trip,target:string,id='r1')=>{const draft=draftOf(trip,id);return {...draft,items:draft.items.map(i=>i.credit?{...i,target,needsTarget:false}:i)};};
 const balance=(trip:Trip)=>settleStatus(trip,'2026-03-10').balances.cedar;

 it('asks the model word for word the same, also in the self-check and for two photos',async()=>{
  const asked=async(process:typeof processReceipt,pages:number)=>{
   const t=currencyTrip(),dir=join(work,`asked-${++n}`),bodies:string[]=[];
   t.put(trip=>{trip.receipts=[scanned({id:'r1',status:'queued',merchant:'',date:'',pages})];});
   for(let page=1;page<=pages;page++){const file=receiptPage(dir,t.id,'r1',page);await mkdir(dirname(file),{recursive:true});await writeFile(file,Buffer.from([1,2,page]));}
   await process(t.store,dir,'http://vision.invalid','m',claimReceipt(t.store)!,async(_url,init)=>{bodies.push(await new Response(init!.body).text());return Response.json({message:{content:JSON.stringify({...ANSWER,total:86,currency:'EUR'})}});});
   return bodies;
  };
  for(const pages of [1,2]){const now=await asked(processReceipt,pages);expect(now).toHaveLength(2);expect(now).toEqual(await asked(old.processReceipt,pages));}
 });

 it('shows a difference for a receipt with a credit instead of sharing it silently',async()=>{
  const trip=(await written()).trip();
  for(const [receipt,amount] of [[trip.receipts[0],'€20.00'],[trip.receipts[1],'£20.00']] as const){
   const draft=old.draftFromReceipt(receipt,trip,'',key);for(const item of draft.items)item.needsTarget=false;
   expect(draft.items).toHaveLength(2);
   expect(old.reviewSummary(draft,trip)).toMatchObject({ready:false,difference:-2000,problems:[`Items are ${amount} above the receipt total.`]});
   // The screen of that version shows exactly these problems and keeps Confirm off while there are any.
   old.setLanguage('de');try{expect(old.reviewSummary(draft,trip).problems).toEqual([expect.stringMatching(/^Die Positionen liegen 20,00\s[€£] über der Summe des Belegs\.$/)]);}finally{old.setLanguage('en');}
   expect(()=>old.expenseFromDraft(draft,trip,receipt.id,key)).toThrow(`Items are ${amount} above`);
  }
 });

 it('stops on a draft with a credit, answered or not, and hands it back',async()=>{
  const trip=(await written()).trip();
  for(const receipt of trip.receipts)for(const target of [CREDIT_SHARED,CREDIT_PAYER,'']){
   const mine=target?answered(trip,target,receipt.id):draftOf(trip,receipt.id),copy=<T,>(value:T):T=>JSON.parse(JSON.stringify(value));
   const draft=old.restoreReview(copy(storedReview(mine,{},receipt,trip)),old.draftFromReceipt(receipt,trip,'',key),receipt);
   const {ready,problems}=old.reviewSummary(draft,trip);
   expect(ready).toBe(false);expect(problems).toHaveLength(1);expect(problems[0]).toMatch(target?/has nobody to share the cost/:/^Choose who shares each unassigned item/);
   expect(()=>old.expenseFromDraft(draft,trip,receipt.id,key)).toThrow(problems[0]);
   // Kept there and opened here again, the answer is still the answer.
   const back=restoreReview(copy(old.storedReview(draft,{},receipt,trip)),draftFromReceipt(receipt,trip,'',key),receipt);
   expect(back).toEqual(mine);expect(reviewSummary(back,trip).ready).toBe(!!target);
  }
 });

 it('posts and voids such an expense, and nothing has moved when this version returns',async()=>{
  const t=await written(),{db}=t.store,previous=new old.Store(db),trip=():Trip=>previous.getTrip(organizer,t.id),find=(id:string)=>trip().expenses.find(e=>e.id===id)!;
  const send=(store:{mutate:Store['mutate']},value:any)=>store.mutate(organizer,t.id,command('expense',value,value.version));
  // Posted here before the rollback: only the payer gets it, so Elm owes half of 105.00.
  const euros=expenseFromDraft(answered(t.trip(),CREDIT_PAYER),t.trip(),'r1',key);send(t.store,euros);
  const receipts=t.trip().receipts.map(r=>r.credits);expect(balance(t.trip())).toBe(5250);expect(trip()).toEqual(t.trip());
  // Built here, waiting offline, and taken by the old server: 85.00 pounds are 99.45, half of 122.85 is 61.43 or 61.42.
  const pounds=expenseFromDraft(answered(trip(),CREDIT_PAYER,'r2'),trip(),'r2',key);send(previous,pounds);
  const both=balance(trip());expect([5250+6142,5250+6143]).toContain(both);
  expect(find(pounds.id)).toMatchObject({total:9945,paid:{currency:'GBP',total:8500}});
  send(previous,{...sent(find(euros.id)),status:'void'});expect(balance(trip())).toBe(both-5250);
  expect(trip().receipts.map(r=>[r.id,r.status])).toEqual([['r1','review'],['r2','posted']]);
  send(previous,{...sent(find(euros.id)),status:'posted'});expect(balance(trip())).toBe(both);
  send(previous,{...sent(find(euros.id)),title:'Market'});send(previous,{...sent(find(euros.id)),status:'void'});
  // The same receipt again, with the other answer.
  const shared=expenseFromDraft(answered(trip(),CREDIT_SHARED),trip(),'r1',key);send(previous,shared);expect(balance(trip())).toBe(both-1000);
  const left=trip();expect(left.receipts.map(r=>r.credits)).toEqual(receipts);

  const again=new Store(db),now=()=>again.getTrip(organizer,t.id);
  expect(now()).toEqual(left);expect(balance(now())).toBe(both-1000);
  send(again,{...sent(now().expenses.find(e=>e.id===shared.id)!),status:'void'});
  expect(receiptCredits(now().receipts[0])).toEqual(LINES);
  expect(reviewSummary(draftOf(now()),now())).toMatchObject({ready:false,problems:['Choose who gets the €20.00 off.']});
 });

 it('combines photos without knowing the credits, which then no longer count here',async()=>{
  const t=await written(),previous=new old.Store(t.store.db);
  previous.mergeReceipts(organizer,t.id,previous.receiptsToMerge(organizer,t.id,['r1','r2']),2);
  const [receipt]=t.trip().receipts;expect(receipt).toMatchObject({status:'queued',pages:2,credits:{pages:1}});expect(receiptCredits(receipt)).toEqual([]);
 });
});
