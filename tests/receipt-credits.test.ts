import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {afterEach,describe,expect,it} from 'vitest';
import {createApp} from '../apps/server/src/app.js';
import {claimReceipt,processReceipt,receiptPage} from '../apps/server/src/receipt.js';
import {Store,freshTrip} from '../apps/server/src/store.js';
import {setLanguage} from '../apps/web/src/language.js';
import {CREDIT_PAYER,CREDIT_SHARED,CUSTOM,creditLine,creditOutcome,draftFromReceipt,expenseFromDraft,familyTarget,personTarget,restoreReview,reviewSummary,storedReview,type DraftItem,type ReceiptDraft} from '../apps/web/src/receipt-draft.js';
import {splitWho} from '../apps/web/src/split.js';
import {allocateExpense} from '../packages/domain/src/accounting.js';
import {payerCredit} from '../packages/domain/src/credits.js';
import {similarTo} from '../packages/domain/src/duplicates.js';
import {receiptCredits,type Expense,type ExpenseInput,type Receipt,type Trip} from '../packages/domain/src/model.js';
import {suggester} from '../packages/domain/src/wise.js';
import {currencyTrip,organizer,scanned} from './support/currency-trip.js';

// D16: rewards and gift cards on receipts. The expected cents are those of docs/releases/v1.1.0/plan.md, written out by hand.
function world(over:Partial<Trip>={}):Trip{
 const trip=freshTrip('t','Coast','2026-03-02','2026-03-09');
 return Object.assign(trip,{families:[['rossi','Rossi'],['weber','Weber'],['keller','Keller']].map(([id,name])=>({id,name,version:1})),
  people:[['ana','rossi',1],['leo','rossi',.5],['ben','weber',1],['kim','keller',1]].map(([id,familyId,weight])=>({id,name:id,familyId,weight,version:1})),
  events:[{id:'meal',title:'Picnic',date:'2026-03-03',kind:'dinner',owner:'',notes:'',participants:[{id:'ana',weight:1},{id:'leo',weight:.5},{id:'ben',weight:1}],version:3}],...over} as Partial<Trip>);
}
const scan=(over:Partial<Receipt>={}):Receipt=>({id:'r',status:'review',merchant:'Marina Market',date:'2026-03-03',total:8500,items:[{label:'Goods',amount:9630},{label:'Tax',amount:870}],
 credits:{lines:[{label:'Reward',amount:2000}],pages:1},error:null,version:1,authorId:'u',...over});
let count=0;const key=()=>`k${++count}`;
const open=(trip:Trip,receipt=scan())=>draftFromReceipt(receipt,trip,'',key);
const give=(draft:ReceiptDraft,...targets:string[]):ReceiptDraft=>{let i=0;return {...draft,items:draft.items.map(item=>item.credit?{...item,target:targets[i++]??targets.at(-1)!,needsTarget:false}:item)};};
const line=(draft:ReceiptDraft,label:string)=>draft.items.find(i=>i.label===label)!;
const change=(draft:ReceiptDraft,label:string,patch:Partial<DraftItem>):ReceiptDraft=>({...draft,items:draft.items.map(i=>i.label===label?{...i,...patch}:i)});
const build=(draft:ReceiptDraft,trip:Trip)=>expenseFromDraft(draft,trip,'r',key);
const allocate=(e:ExpenseInput,trip:Trip)=>allocateExpense({total:e.total,payers:e.payers,splits:e.lines.flatMap(l=>l.splits)},trip.people);
const shares=(e:ExpenseInput,trip:Trip)=>{const rows=allocate(e,trip);return trip.families.map(f=>rows.reduce((n,r)=>n+(r.familyId===f.id?r.amount:0),0));};
const bears=(draft:ReceiptDraft,trip:Trip)=>shares(build(draft,trip),trip);
afterEach(()=>setLanguage('en'));

describe('a credit on a receipt',()=>{
 it('is asked about and never gets the meal of the day',()=>{
  const trip=world(),draft=open(trip),credit=line(draft,'Reward');
  expect(draft.items.map(i=>[i.label,i.amount,i.target])).toEqual([['Goods','96.30','meal'],['Tax','8.70','meal'],['Reward','-20.00','']]);
  const summary=reviewSummary(draft,trip);
  expect(summary).toMatchObject({ready:false,difference:0,unanswered:[credit.key],problems:['Choose who gets the €20.00 off.']});
  expect(summary.groups.map(g=>g.name)).toEqual(['Picnic']);
  expect(()=>build(draft,trip)).toThrow('Choose who gets the €20.00 off.');
  setLanguage('de');expect(reviewSummary(draft,trip).problems.map(p=>p.replace(/\s/g,' '))).toEqual(['Wähle aus, wer die 20,00 € spart.']);
 });
 it('counts only while it was read from as many photos as the receipt has, and in any currency',()=>{
  expect(receiptCredits(scan({pages:2}))).toEqual([]);
  expect(open(world(),scan({pages:2})).items).toHaveLength(2);
  const foreign=scan({total:null,items:[],reading:{printed:'£',currency:'GBP',total:8500,items:[{label:'Goods',amount:10500}],pages:1}});
  expect(open(world({rates:{GBP:1.1}}),foreign).items.map(i=>i.amount)).toEqual(['105.00','-20.00']);
 });
 it('gives the amounts of the plan for both answers, and nothing to a family that is not on the receipt',()=>{
  const trip=world(),draft=open(trip);
  expect(bears(give(draft,CREDIT_SHARED),trip)).toEqual([5100,3400,0]);
  expect(bears(give(draft,CREDIT_PAYER),trip)).toEqual([4300,4200,0]);
  const mixed=change(draft,'Tax',{target:familyTarget('rossi')});
  expect(bears(give(mixed,CREDIT_SHARED),trip)).toEqual([5382,3118,0]);
  expect(bears(give(mixed,CREDIT_PAYER),trip)).toEqual([4648,3852,0]);
  const expense=build(give(draft,CREDIT_PAYER),trip);
  expect(expense).toMatchObject({total:8500,payers:[{familyId:'rossi',amount:8500}]});
  expect(expense.lines.at(-1)).toMatchObject({label:'Reward',amount:-2000,splits:[{amount:-2000,eventId:null,weights:[],fixed:[{familyId:'rossi',amount:-2000}],personFixed:[]}]});
 });
 it('goes by what a family bears after discounts',()=>{
  const trip=world(),draft=open(trip,scan({total:4000,items:[{label:'Tent',amount:6000},{label:'Coupon',amount:-1000},{label:'Snacks',amount:1000}]}));
  const own=change(change(change(draft,'Tent',{target:familyTarget('weber')}),'Coupon',{target:familyTarget('weber')}),'Snacks',{target:familyTarget('rossi')});
  // Weber bears 50.00 and Rossi 10.00, so of 20.00 they get 16.67 and 3.33.
  expect(bears(give(own,CREDIT_SHARED),trip)).toEqual([667,3333,0]);
 });
 it('can pay for everything: the others still owe their share of the full price',()=>{
  const trip=world(),draft=open(trip,scan({total:0,credits:{lines:[{label:'Gift card',amount:10500}],pages:1}}));
  const expense=build(give(draft,CREDIT_PAYER),trip);
  expect(expense.total).toBe(0);expect(shares(expense,trip)).toEqual([-4200,4200,0]);
  expect(bears(give(draft,CREDIT_SHARED),trip)).toEqual([0,0,0]);
 });
 it('is converted after the goods, which keep their cents',()=>{
  const trip=world({rates:{GBP:.9137}}),receipt=scan({total:null,items:[],reading:{printed:'£',currency:'GBP',total:8500,items:scan().items,pages:1}}),draft=open(trip,receipt);
  const expense=build(give(draft,CREDIT_PAYER),trip);
  expect(expense).toMatchObject({total:7766,paid:{currency:'GBP',total:8500,rate:.9137}});
  expect(shares(expense,trip)).toEqual([3929,3837,0]);
  expect(bears({...draft,total:'105.00',items:draft.items.filter(i=>!i.credit)},trip)[1]).toBe(3837);
 });
 it('follows a corrected payer and reassigned items without being asked again',()=>{
  const trip=world(),draft=open(trip);
  expect(bears({...give(draft,CREDIT_PAYER),payer:'weber'},trip)).toEqual([6300,2200,0]);
  expect(reviewSummary({...give(draft,CREDIT_PAYER),payer:'weber'},trip).groups.map(g=>g.name)).toContain('Only Weber pays less');
  const shared=give(draft,CREDIT_SHARED),moved=change(shared,'Goods',{target:familyTarget('weber')});
  // Of 105.00 Rossi now bears 5.22, which is 0.99 of the 20.00.
  expect(bears(moved,trip)).toEqual([423,8077,0]);
  // Nobody bears anything any more: the shared answer no longer counts.
  const refund=change(change(shared,'Goods',{amount:'-96.30'}),'Tax',{amount:'-8.70'});
  expect(reviewSummary({...refund,total:'-125.00'},trip)).toMatchObject({canShare:false,ready:false,difference:0});
  expect(reviewSummary({...give(refund,CREDIT_PAYER),total:'-125.00'},trip).ready).toBe(true);
 });
 it('works for a payer family without people or without weight',()=>{
  const trip=world();trip.families.push({id:'empty',name:'Berg',version:1},{id:'gone',name:'Lang',version:1});trip.people.push({id:'baby',name:'baby',familyId:'gone',weight:0,version:1});
  for(const [payer,name] of [['empty','Berg'],['gone','Lang']]){
   const expense=build({...give(open(trip),CREDIT_PAYER),payer},trip),rows=allocate(expense,trip);
   expect(rows.filter(r=>r.familyId===payer)).toEqual([{personId:null,familyId:payer,amount:-2000}]);
   if(payer==='empty')expect(splitWho(trip,expense.lines.at(-1)!.splits[0],true)).toBe(`Only ${name}`);
  }
 });
 it('names the family with the credit, not another one without people',()=>{
  const trip=world();trip.families.push({id:'none',name:'Lang',version:1},{id:'empty',name:'Berg',version:1});
  const [split]=build({...give(open(trip),CREDIT_PAYER),payer:'empty'},trip).lines.at(-1)!.splits;
  expect(splitWho(trip,split,true)).toBe('Only Berg');expect(splitWho(trip,split)).toBe('only Berg');
 });
 it('takes any other answer an item can have',()=>{
  const trip=world(),draft=open(trip);
  expect(bears(give(draft,familyTarget('weber')),trip)).toEqual([6300,2200,0]);
  expect(bears(give(draft,familyTarget('keller')),trip)).toEqual([6300,4200,-2000]);
  expect(bears(give(draft,personTarget('ben')),trip)).toEqual([6300,2200,0]);
  expect(bears(give(draft,'meal'),trip)).toEqual([5100,3400,0]);
  const custom=change(give(draft,CUSTOM),'Reward',{custom:{mode:'equal',weights:[{id:'ana',weight:1},{id:'ben',weight:1}],fixed:[],personFixed:[],people:2}});
  expect(bears(custom,trip)).toEqual([5300,3200,0]);
 });
 it('has no question with one family, until a second one joins',()=>{
  const all=world(),alone={...all,families:all.families.slice(0,1),people:all.people.filter(p=>p.familyId==='rossi'),events:[]},draft=open(alone);
  for(const item of draft.items)if(!item.credit){item.target='';item.needsTarget=false;}
  expect(reviewSummary(draft,alone)).toMatchObject({ready:true,unanswered:[]});expect(bears(draft,alone)).toEqual([8500]);
  expect(reviewSummary(draft,all).ready).toBe(false);
 });
 it('is the payer\'s with one family whenever the answer it has does not count, because nothing asks there',()=>{
  const all=world(),alone={...all,families:all.families.slice(0,1),people:all.people.filter(p=>p.familyId==='rossi'),events:[]},draft=open(alone);
  for(const item of draft.items)if(!item.credit){item.target='';item.needsTarget=false;}
  const paysOff=(d:ReceiptDraft)=>{
   expect(reviewSummary(d,alone)).toMatchObject({ready:true,problems:[],unanswered:[]});
   expect(build(d,alone).lines.at(-1)!.splits[0].fixed).toEqual([{familyId:'rossi',amount:-2000}]);
  };
  // No answer, whatever the draft says about needing one, and answers for a family, a person and a plan that are gone.
  for(const target of ['',familyTarget('weber'),personTarget('ben'),'meal'])paysOff(give(draft,target));
  paysOff(change(draft,'Reward',{needsTarget:undefined}));
  // A shared answer that nobody can share: the items were returned.
  const refund={...change(change(give(draft,CREDIT_SHARED),'Goods',{amount:'-96.30'}),'Tax',{amount:'-8.70'}),total:'-125.00'};
  expect(reviewSummary(refund,alone).canShare).toBe(false);paysOff(refund);
  // An answer that counts stays.
  expect(build(give(draft,personTarget('ana')),alone).lines.at(-1)!.splits[0]).toMatchObject({weights:[{id:'ana',weight:1}],fixed:[]});
 });
 it('shows what the others pay as soon as everything else is complete',()=>{
  const trip=world(),draft=open(trip),{key:id}=line(draft,'Reward'),two=open(trip,scan({total:8000,credits:{lines:[{label:'Reward',amount:2000},{label:'Gift card',amount:500}],pages:1}}));
  expect(creditOutcome(draft,trip,id,CREDIT_SHARED)).toEqual([{name:'Weber',amount:3400}]);
  expect(creditOutcome(draft,trip,id,CREDIT_PAYER)).toEqual([{name:'Weber',amount:4200}]);
  expect(creditOutcome({...draft,total:'84.00'},trip,id,CREDIT_PAYER)).toEqual([]);
  expect(creditOutcome(two,trip,line(two,'Reward').key,CREDIT_PAYER)).toEqual([]);
  expect(creditOutcome(change(two,'Gift card',{target:CREDIT_SHARED,needsTarget:false}),trip,line(two,'Reward').key,CREDIT_PAYER)).toEqual([{name:'Weber',amount:4000}]);
 });
});

describe('a difference',()=>{
 const trip=world(),plain=(total:number)=>open(trip,scan({total,credits:undefined}));
 it('leads to the question when the items are above the total',()=>{
  const draft=plain(8500);
  expect(reviewSummary(draft,trip)).toMatchObject({gap:'credit',difference:-2000});
  const added={...draft,items:[...draft.items,creditLine('new','Discount or credit','-20.00')]};
  expect(reviewSummary(added,trip)).toMatchObject({gap:'none',difference:0,ready:false,unanswered:['new']});
  expect(bears(give(added,CREDIT_PAYER),trip)).toEqual([4300,4200,0]);
 });
 it('stays as it was without a credit when the items are below the total',()=>expect(reviewSummary(plain(12000),trip)).toMatchObject({gap:'deposit',difference:1500}));
 it('is a choice when the items alone match the total, and never an offer that cancels a credit',()=>{
  const full=open(trip,scan({total:10500}));
  expect(reviewSummary(full,trip)).toMatchObject({gap:'choose',reviewed:8500,difference:2000});
  // Not a credit after all: the total stays.
  const removed={...full,items:full.items.filter(i=>!i.credit)};
  expect(reviewSummary(removed,trip)).toMatchObject({gap:'none',ready:true});expect(build(removed,trip).total).toBe(10500);
  expect(reviewSummary(open(trip,scan({total:9000})),trip).gap).toBe('none');
  expect(reviewSummary(open(trip,scan({total:8000})),trip)).toMatchObject({gap:'credit',difference:-500});
 });
});

describe('drafts on the device',()=>{
 const trip=world(),copy=<T,>(value:T):T=>JSON.parse(JSON.stringify(value));
 it('keep an answer over a reload',()=>{
  const receipt=scan(),draft=give(open(trip),CREDIT_SHARED);
  const back=restoreReview(copy(storedReview(draft,{},receipt,trip)),open(trip),receipt);
  expect(back).toEqual(draft);expect(bears(back,trip)).toEqual([5100,3400,0]);
 });
 it('from before the update keep the discount line the old button added',()=>{
  const receipt=scan({credits:undefined}),draft=open(trip,receipt),old={...draft,items:[...draft.items,{key:'d',label:'Discount',amount:'-20.00',target:''}]};
  const back=restoreReview(copy({draft:old,splits:{}}),open(trip,receipt),receipt);
  expect(back).toEqual(old);expect(reviewSummary(back,trip)).toMatchObject({ready:true,unanswered:[]});
  // Everyone on the trip, Keller too, as it was: 20.00 by the weights 1, 0.5, 1 and 1, person by person.
  expect(bears(back,trip)).toEqual([6300-858,4200-571,-571]);
 });
});

it('with a credit for the payer, every other family owes exactly what it owes at the full price',()=>{
 let state=0x5eed1601;const random=(max:number)=>{state^=state<<13;state^=state>>>17;state^=state<<5;return (state>>>0)%max;};
 const cases=Number(process.env.CREDIT_CASES??10_000);
 for(let round=0;round<cases;round++){
  const trip=world({events:[]}),rate=round%2?(1+random(3_000_000))/1_000_000:undefined;
  if(rate)trip.rates={GBP:rate};
  trip.people=trip.people.map(p=>({...p,weight:random(5)/2}));trip.people[0].weight||=1;trip.people[2].weight||=.5;
  // Keller is on the trip, never on the receipt.
  const targets=[familyTarget('rossi'),familyTarget('weber'),personTarget('ana'),personTarget('ben'),CUSTOM];
  const items=Array.from({length:1+random(6)},(_,i)=>({key:`i${i}`,label:`Item ${i}`,amount:((random(5)?1:-1)*(1+random(9000))/100).toFixed(2),target:targets[random(5)],
   custom:{mode:'shares' as const,weights:[{id:'ana',weight:1},{id:'leo',weight:.5},{id:'ben',weight:1}],fixed:[],personFixed:[],people:3}}));
  const cents=items.reduce((n,i)=>n+Math.round(Number(i.amount)*100),0);
  if(cents<=10)continue;
  let left=cents;const credits=Array.from({length:1+random(3)},()=>{const c=random(left+1);left-=c;return c;}).filter(Boolean);
  const draft=(list:DraftItem[],total:number):ReceiptDraft=>({title:'Shop',date:'2026-03-03',category:'food',payer:'rossi',total:(total/100).toFixed(2),currency:rate?'GBP':'EUR',items:list});
  const lines=credits.map((c,i)=>creditLine(`c${i}`,`Credit ${i}`,(-c/100).toFixed(2)));
  const before=draft(items,cents),after=draft([...items,...lines],left);
  if(!reviewSummary(give(after,CREDIT_PAYER),trip).ready)continue;// e.g. an amount that rounds to nothing
  const full=bears(before,trip),mine=bears(give(after,CREDIT_PAYER),trip);
  assert.deepEqual(mine.slice(1),full.slice(1),`round ${round}`);
  if(!reviewSummary(give(after,CREDIT_SHARED),trip).canShare)continue;
  const shared=bears(give(after,CREDIT_SHARED),trip);
  shared.forEach((cents,i)=>{if(full[i]<=0)assert.equal(cents,full[i],`round ${round}`);else assert.ok(cents>=0&&cents<=full[i],`round ${round}: ${cents} of ${full[i]}`);});
 }
},60_000);

it('an expense with a credit matches a typed one and a bank row of what was charged',()=>{
 for(const target of [CREDIT_SHARED,CREDIT_PAYER]){
  const trip=world(),expense=build(give(open(trip),target),trip),saved={...expense,allocations:allocate(expense,trip),authorId:'ana'} as Expense;
  trip.expenses=[saved];
  const typed={...expense,id:'typed',receiptIds:[],lines:[{id:'l',label:'Shop',amount:8500,splits:[{amount:8500,eventId:null,weights:[{id:'ana',weight:1}],fixed:[],personFixed:[]}]}]};
  expect(similarTo(trip,typed,'ben').map(e=>e.id)).toEqual([saved.id]);
  expect(suggester(trip,undefined,[])({reference:'CARD-1',date:'2026-03-04',amount:-8500,currency:'EUR',text:'Marina Market',other:null,known:true,count:1}).map(e=>e.id)).toEqual([saved.id]);
 }
});

describe('after posting',()=>{
 it('only a fixed credit for the payer alone keeps the payer',()=>{
  const trip=world(),fixed=build(give(open(trip),CREDIT_PAYER),trip),to=(familyId:string,amount=8500)=>[{familyId,amount}];
  expect(payerCredit(fixed,to('weber'))).toBe('rossi');
  expect(payerCredit(fixed,[...to('rossi',5000),...to('weber',3500)])).toBe('rossi');
  expect(payerCredit(fixed,to('rossi'))).toBeUndefined();
  expect(payerCredit({...fixed,receiptIds:[]},to('weber'))).toBeUndefined();
  for(const target of [CREDIT_SHARED,familyTarget('weber'),familyTarget('rossi')])expect(payerCredit(build(give(open(trip),target),trip),to('weber'))).toBeUndefined();
  const all=build(give(open(trip,scan({total:0,credits:{lines:[{label:'Gift card',amount:10500}],pages:1}})),CREDIT_PAYER),trip);
  expect(payerCredit(all,to('weber',0))).toBe('rossi');expect(payerCredit(all,to('rossi',0))).toBeUndefined();
 });
 it('the assistant cannot change the payer, and can change the rest',async()=>{
  const user={id:'u',email:'ana@example.invalid',name:'Ana',admin:true},store=new Store(new DatabaseSync(':memory:'));store.addUser(user);
  const id=store.createTrip(user,'Coast','2026-03-02','2026-03-09').id;let n=0;
  const save=(entity:string,value:any)=>store.mutate(user,id,{mutationId:`m${++n}`,entity,action:'save',expectedVersion:0,value} as never);
  const from=world({events:[]});for(const f of from.families)save('family',{...f,version:0});for(const p of from.people)save('person',{...p,version:0});
  const put=store.getTrip(user,id);put.receipts.push(scan({date:'2026-03-04'}));store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(put),id);
  const trip=store.getTrip(user,id),draft=give(open(trip,trip.receipts[0]),CREDIT_PAYER);
  for(const item of draft.items)if(!item.credit)item.needsTarget=false;
  save('expense',build(draft,trip));
  const saved=store.getTrip(user,id).expenses[0];
  const app=await createApp({store,adminEmail:user.email,secret:'a very long integration test secret',dataDir:'unused',startWorker:false,sendMail:async()=>{}});
  const base=await app.listen({port:0,host:'127.0.0.1'}),client=new Client({name:'test',version:'1'});
  try{
   const {token}=store.createAccessToken(user,'Test');
   await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`),{requestInit:{headers:{Authorization:`Bearer ${token}`}}}));
   const item=async(fields:object)=>{const r=await client.callTool({name:'save_item',arguments:{trip_id:id,entity:'expense',item:{id:saved.id,...fields}}}) as any;return [!!r.isError,r.content[0].text] as const;};
   expect(await item({payers:[{familyId:'weber',amount:8500}]})).toEqual([true,'This expense has a credit for Rossi only. To change who paid, void the expense and review the receipt again.']);
   expect(store.getTrip(user,id).expenses[0]).toEqual(saved);
   expect((await item({title:'Market',payers:saved.payers}))[0]).toBe(false);
   // The same expense as the booking cost of a stay.
   save('stay',{id:'hut',name:'Hut',from:'2026-03-02',to:'2026-03-05'});
   const put=store.getTrip(user,id);put.stays![0].expenseId=saved.id;put.expenses[0].category='stay';store.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(put),id);
   const before=store.getTrip(user,id),{allocations:_a,authorId:_b,...cost}=before.expenses[0];
   const stay=async(bookingExpense:object)=>{const r=await client.callTool({name:'save_item',arguments:{trip_id:id,entity:'stay',item:{id:'hut',bookingExpense}}}) as any;return [!!r.isError,r.content[0].text] as const;};
   expect(await stay({...cost,payers:[{familyId:'weber',amount:8500}]})).toEqual([true,'This expense has a credit for Rossi only. To change who paid, void the expense and review the receipt again.']);
   expect(store.getTrip(user,id)).toEqual(before);
   expect((await stay({...cost,notes:'Paid at the desk'}))[0]).toBe(false);expect(store.getTrip(user,id).expenses[0]).toMatchObject({notes:'Paid at the desk',payers:saved.payers});
   expect((await item({status:'void'}))[0]).toBe(false);
   expect(store.getTrip(user,id)).toMatchObject({expenses:[{title:'Market',status:'void'}],receipts:[{status:'review',credits:{pages:1}}]});
  }finally{await client.close();await app.close();store.db.close();}
 });
});

describe('reading credits',()=>{
 type Answer={total:number;items:number[];credits?:unknown}&Record<string,unknown>;
 const money=(amounts:number[],name:string)=>amounts.map((amount,i)=>({label:`${name} ${i+1}`,amount}));
 const reward=(...amounts:number[])=>money(amounts,'Reward');
 /** Reads a queued receipt with a stand-in for the model that gives one answer after the other. */
 async function read(answers:(Answer|null)[],receipt:object={},rates?:object,t=currencyTrip()){
  if(rates)t.settings({rates});
  t.put(trip=>{trip.receipts=[scanned({status:'queued',merchant:'',date:'',...receipt})];});
  const dir=await mkdtemp(join(tmpdir(),'splitfairy-credits-')),asked:any[]=[];
  try{
   for(let page=1;page<=(t.trip().receipts[0].pages??1);page++){const file=receiptPage(dir,t.id,'r1',page);await mkdir(dirname(file),{recursive:true});await writeFile(file,Buffer.from([1,2,3]));}
   await processReceipt(t.store,dir,'http://vision.invalid','m',claimReceipt(t.store)!,async(_url,init)=>{
    asked.push(JSON.parse(String(init?.body)));const answer=answers[asked.length-1];
    return answer?Response.json({message:{content:JSON.stringify({merchant:'Marina Market',date:'03.03.2026',currency:'EUR',...answer,items:money(answer.items,'Item')})}}):new Response(null,{status:503});
   });
  }finally{await rm(dir,{recursive:true,force:true});}
  return {t,asked,receipt:t.trip().receipts[0]};
 }
 it('stores them beside the items in every currency, whatever their sign, with the number of photos',async()=>{
  for(const [printed,currency] of [['EUR'],['$'],['£','GBP'],['kr']] as const){
   const {receipt,asked}=await read([{currency:printed,total:80,items:[96.3,8.7],credits:reward(-20,0,5)}],{pages:2},{GBP:1.1});
   expect(asked).toHaveLength(1);
   expect(receipt.credits,printed).toEqual({lines:[{label:'Reward 1',amount:2000},{label:'Reward 3',amount:500}],pages:2});
   expect((receipt.reading??receipt).items,printed).toEqual([{label:'Item 1',amount:9630},{label:'Item 2',amount:870}]);
   expect((receipt.reading??receipt).total,printed).toBe(8000);
   if(currency)expect(receipt.reading).toMatchObject({currency,pages:2});
  }
 });
 it('go into the review as questions',async()=>{
  const {t,receipt}=await read([{total:85,items:[96.3,8.7],credits:reward(20)}]);
  expect(reviewSummary(open(t.trip(),receipt),t.trip()).problems).toContain('Choose who gets the €20.00 off.');
 });
 it('asks the model for them, and what is not one',async()=>{
  const {asked:[{messages:[{content}],format}]}=await read([{total:1,items:[1]}]);
  expect(format.properties.credits).toEqual(format.properties.items);
  for(const part of ['gift card or voucher (Gutschein) redeemed','before or after the total','Product coupons','points earned','next purchase'])expect(content).toContain(part);
 });
 it('lets the answer end after the items when there is no credit',async()=>{
  // While the format required the list, the model wrote blanks after the items until the request timed out.
  const {asked:[{format}]}=await read([{total:1,items:[1]}]);
  expect(Object.keys(format.properties)).toEqual(['merchant','date','currency','total','items','credits']);expect(format.required).toEqual(['merchant','date','currency','total','items']);
 });
 it('leaves out a card payment before it checks the sums and stores them',async()=>{
  const {receipt,asked}=await read([{total:85,items:[96.3,8.7],credits:[...reward(20),{label:'Girocard',amount:85}]}]);
  expect(asked).toHaveLength(1);expect(receipt.credits?.lines).toEqual([{label:'Reward 1',amount:2000}]);
  // The word for a tax in its name does not make a voucher one: with the full total alone, nothing would ask about it.
  expect((await read([{total:105,items:[96.3,8.7],credits:[{label:'Gutschein (0% MwSt)',amount:20}]}])).receipt.credits?.lines).toHaveLength(1);
  expect((await read([{total:105,items:[96.3,8.7],credits:[{label:'Cash',amount:50},{label:'Card',amount:55}]}])).receipt).not.toHaveProperty('credits');
 });
 it.each([['a missing list',undefined],['null',null],['a text','none'],['an empty label',[{label:' ',amount:20}]],['no label',[{amount:20}]],['three decimals',reward(20,1.005)],['an amount as text',[{label:'Reward',amount:'20.00'}]],
  ['too large an amount',reward(20_000_000)],['more than 500 lines together',reward(...Array(500).fill(1))]])('keeps the rest of the reading after %s',async(_name,credits)=>{
  const {receipt,asked}=await read([{total:105,items:[105],...(credits===undefined?{}:{credits})}]);
  expect(asked).toHaveLength(1);expect(receipt).toMatchObject({status:'review',merchant:'Marina Market',date:'2026-03-03',total:10500,items:[{label:'Item 1',amount:10500}]});
  expect(receipt).not.toHaveProperty('credits');
 });
 it('takes 500 lines together',async()=>{
  const {receipt}=await read([{total:1,items:[500],credits:reward(...Array(499).fill(1))}]);
  expect(receipt.credits?.lines).toHaveLength(499);
 });

 describe('and the self-check',()=>{
  const first={total:85,items:[95.3,8.7],credits:reward(20)};// one item is a euro short
  const kept=async(before:Answer,after:Answer|null)=>{
   const {receipt,asked}=await read([before,after]);expect(asked).toHaveLength(2);
   return {asked,receipt,first:receipt.total===Math.round(before.total*100)&&receipt.items.every((item,i)=>item.amount===Math.round(before.items[i]*100))&&receipt.items.length===before.items.length};
  };
  it('compares the items less the credits, and names what may be missing',async()=>{
   const {asked,receipt}=await kept(first,{...first,items:[96.3,8.7]});
   const [,answer,question]=asked[1].messages;
   expect(question.content).toContain('Your items less your credits add up to 84.00 but the total is 85.00');
   expect(question.content).toContain('A redeemed reward, gift card or voucher may be missing from credits');
   expect(JSON.parse(answer.content).credits).toEqual(reward(20));
   expect(receipt).toMatchObject({total:8500,items:[{amount:9630},{amount:870}],credits:{lines:[{amount:2000}],pages:1}});
  });
  it('takes a credit that was missed at first, with a higher total or a lower one',async()=>{
   expect((await kept({total:85,items:[96.3,8.7]},{total:85,items:[96.3,8.7],credits:reward(20)})).receipt.credits?.lines).toEqual([{label:'Reward 1',amount:2000}]);
   expect((await kept({total:80,items:[96.3,8.7]},{total:85,items:[96.3,8.7],credits:reward(20)})).receipt).toMatchObject({total:8500,credits:{pages:1}});
   expect((await kept({total:105,items:[96.3]},{total:85,items:[96.3,8.7],credits:reward(20)})).receipt).toMatchObject({total:8500,credits:{pages:1}});
  });
  it('does not take a reading with fewer credits, although it adds up',async()=>{
   const dropped=await kept(first,{total:85,items:[85],credits:[]});
   expect(dropped.first).toBe(true);expect(dropped.receipt.credits?.lines).toEqual([{label:'Reward 1',amount:2000}]);
   const two=await kept({total:80,items:[95.3,8.7],credits:reward(20,5)},{total:80,items:[91.3,8.7],credits:reward(20)});
   expect(two.first).toBe(true);expect(two.receipt.credits?.lines).toHaveLength(2);
  });
  it('does not take a higher total without a credit, whatever its items are',async()=>{
   for(const items of [[96.3,8.7],[96.31,8.7],[96.3,8.7,1]]){
    const {first,receipt}=await kept({total:85,items:[96.3,8.7]},{total:Math.round(items.reduce((n,i)=>n+i)*100)/100,items});
    expect(first,String(items)).toBe(true);expect(receipt).not.toHaveProperty('credits');
   }
   // Without a credit a corrected item or a lower total is still taken, as before.
   expect((await kept({total:105,items:[95.3,8.7]},{total:105,items:[96.3,8.7]})).first).toBe(false);
   expect((await kept({total:150,items:[96.3,8.7]},{total:105,items:[96.3,8.7]})).first).toBe(false);
  });
  it('takes a reading that proves a voucher is for the next purchase',async()=>{
   const next={label:'Voucher for your next purchase',amount:5},items=[96.3,8.7];
   // At first an item was misread, so nothing could be said about the voucher.
   expect((await kept({total:105,items:[105,8.7],credits:[next]},{total:105,items,credits:[next]})).receipt).toMatchObject({total:10500,items:[{amount:9630},{amount:870}]});
   expect((await kept({total:105,items:[105,8.7],credits:[next]},{total:105,items,credits:[next]})).receipt).not.toHaveProperty('credits');
   // Any other credit still may not disappear with it, and what is proven is not shown to the model.
   const both=await kept({total:105,items:[105,8.7],credits:[next,...reward(3)]},{total:105,items,credits:[next]});
   expect(both.first).toBe(true);expect(both.receipt.credits?.lines).toHaveLength(2);
   expect(JSON.parse(both.asked[1].messages[1].content)).not.toHaveProperty('proven');
   // One voucher that is proven does not excuse another with the same name.
   expect((await kept({total:105,items:[105,8.7],credits:[next,{...next,amount:20}]},{total:105,items,credits:[next]})).first).toBe(true);
   for(const credits of [[next,next],[{...next,amount:20}],[{label:'Reward',amount:5}]])expect((await kept({total:105,items:[105,8.7],credits},{total:105,items,credits:[next]})).first).toBe(true);
  });
  it('is skipped when the items alone make the total and a credit was found',async()=>{
   const {receipt,asked}=await read([{total:105,items:[96.3,8.7],credits:reward(20)}]);
   expect(asked).toHaveLength(1);expect(receipt).toMatchObject({total:10500,credits:{lines:[{amount:2000}]}});
  });
  it('keeps the first reading when the second one fails',async()=>expect((await kept(first,null)).receipt.credits?.lines).toHaveLength(1));
 });

 describe('are cleared',()=>{
  const old={credits:{lines:[{label:'Reward',amount:2000}],pages:1}};
  it('by a new reading, also one that fails',async()=>{
   expect((await read([{total:105,items:[105]}],old)).receipt).not.toHaveProperty('credits');
   const failed=(await read([null],old)).receipt;expect(failed.status).toBe('failed');expect(failed).not.toHaveProperty('credits');
  });
  it('by asking for a new reading, and by combining photos',()=>{
   const t=currencyTrip();t.put(trip=>{trip.receipts=[scanned({...old,status:'failed'}),scanned({...old,id:'r2'}),scanned({...old,id:'r3'})];});
   expect(t.store.updateReceipt(organizer,t.id,'r1','retry').receipts[0]).not.toHaveProperty('credits');
   t.store.mergeReceipts(organizer,t.id,t.store.receiptsToMerge(organizer,t.id,['r2','r3']),2);
   const merged=t.trip().receipts.find(r=>r.id==='r2')!;expect(merged).toMatchObject({status:'queued',pages:2});expect(merged).not.toHaveProperty('credits');
  });
 });
});
