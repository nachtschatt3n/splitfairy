import {createHash} from 'node:crypto';
import {describe,expect,it} from 'vitest';
import {createApp} from '../apps/server/src/app.js';
import {TRIP_LIMIT} from '../apps/server/src/store.js';
import {saveLink,listLinks} from '../apps/server/src/wise.js';
import {balances} from '../packages/domain/src/accounting.js';
import {openPairs,similarTo} from '../packages/domain/src/duplicates.js';
import {CodedError} from '../packages/domain/src/errors.js';
import {convertCents,entryFields,PAIR_ANSWERS,type Expense,type Trip} from '../packages/domain/src/model.js';
import {dinner,freshId,pairTrip,people,type PairTrip} from './support/pair-trip.js';
import {sent} from './support/currency-trip.js';

const asked=(trip:Trip)=>openPairs(trip).map(pair=>pair.map(e=>e.id).join(' ')).sort();
const net=(trip:Trip,without='')=>balances(trip.families.map(f=>f.id),trip.expenses.filter(e=>e.status==='posted'&&e.id!==without),trip.payments);
const posted=(trip:Trip)=>trip.expenses.filter(e=>e.status==='posted').map(e=>e.id).sort();
/** The refusal, after checking that nothing at all was stored. */
const refused=(t:PairTrip,work:()=>unknown)=>{
 const before=t.dump();let error:unknown;try{work();}catch(e){error=e;}
 expect(error).toBeDefined();expect(t.dump()).toBe(before);
 return error instanceof CodedError?error.code:(error as Error).name==='ZodError'?'INVALID_INPUT':(error as Error).message;
};
/** Ana and Ben entered the same dinner. */
type Over=Record<string,unknown>;
const entered=(a:Over={},b:Over={})=>{const t=pairTrip();t.save('ana',dinner('a',a));t.save('ben',dinner('b',b));return t;};
const shownAs=(e:Expense)=>({id:e.id,date:e.date,total:e.total});

describe('saving an expense that looks like another',()=>{
 it('is never refused, and asks',()=>{expect(asked(entered().trip())).toEqual(['a b']);});
 it('stores with the expense that they are two payments',()=>{
  const t=pairTrip();t.save('ana',dinner('a'));t.save('ana',dinner('b'));
  const trip=t.save('ben',dinner('c'),{notDuplicateOf:[shownAs(t.find('a')),shownAs(t.find('b'))]});
  expect(asked(trip)).toEqual(['a b']);
  expect(trip.notDuplicates).toEqual([{ids:['a','c'],seen:['2026-03-03 2000','2026-03-03 2000']},{ids:['b','c'],seen:['2026-03-03 2000','2026-03-03 2000']}]);
  expect(trip.expenses.map(e=>e.version)).toEqual([1,1,1]);expect('notDuplicateOf' in t.find('c')).toBe(false);
 });
 it('also when an edit or a restored expense makes the pair',()=>{
  const t=entered({},{date:'2026-03-06'});expect(asked(t.trip())).toEqual([]);
  t.save('ben',{...sent(t.find('b')),date:'2026-03-03'},{notDuplicateOf:[shownAs(t.find('a'))]});expect(asked(t.trip())).toEqual([]);
  t.edit('ben','b',{status:'void'});t.edit('ben','b',{status:'posted'});expect(asked(t.trip())).toEqual([]);
  t.edit('ana','a',{date:'2026-03-04'});expect(asked(t.trip())).toEqual(['a b']);
 });
 it.each([
  ['unknown',{id:'gone'}],['of another date',{date:'2026-03-04'}],['of another amount',{total:2001}],['itself',{id:'c'}],
  ['not similar',{id:'far',date:'2026-03-08'}],['voided',{id:'void'}],
 ])('is saved without an answer when the listed one is %s',(_name,over)=>{
  const t=pairTrip();t.save('ana',dinner('a'));t.save('ana',dinner('far',{date:'2026-03-08'}));t.save('ana',dinner('void'));t.edit('ana','void',{status:'void'});
  const trip=t.save('ben',dinner('c'),{notDuplicateOf:[{...shownAs(t.find('a')),...over}]});
  expect(trip.notDuplicates).toBeUndefined();expect(asked(trip)).toEqual(['a c']);expect(posted(trip)).toContain('c');
 });
 it('acts once when sent twice',()=>{
  const t=pairTrip();t.save('ana',dinner('a'));
  const command={mutationId:'again',notDuplicateOf:[shownAs(t.find('a'))]};
  t.save('ben',dinner('b'),command);const before=t.dump();t.save('ben',dinner('b'),command);expect(t.dump()).toBe(before);
 });
});

describe('keep both',()=>{
 it('writes the answer and no expense',()=>{
  const t=entered(),before=t.trip(),revisions=t.db.prepare('SELECT count(*) n FROM expense_revisions').get();
  const trip=t.resolve('ben','both','a','b');
  expect({...trip,notDuplicates:undefined,version:0,activity:0}).toEqual({...before,notDuplicates:undefined,version:0,activity:0});
  expect(trip.version).toBe(before.version+1);expect(trip.activity[0]).toMatchObject({actor:'ben',description:'keep expense'});
  expect(t.db.prepare('SELECT count(*) n FROM expense_revisions').get()).toEqual(revisions);
  expect(asked(trip)).toEqual([]);
  // An edit made before the answer still goes through.
  expect(t.save('ana',{...sent(before.expenses[0]),title:'Late'}).expenses[0].title).toBe('Late');
 });
 it('succeeds without a change when somebody already said so, whichever way round',async()=>{
  const t=entered(),shown=t.trip();t.resolve('ben','both','a','b');t.edit('ana','a',{title:'New'});
  await new Promise(resolve=>setImmediate(resolve));const before=t.trip(),events:string[]=[];t.store.onTripChange(id=>events.push(id));
  expect(t.resolve('ana','both','b','a',{shown})).toEqual(before);expect(t.trip()).toEqual(before);
  await new Promise(resolve=>setImmediate(resolve));expect(events).toEqual([]);
 });
 it('is not reported as done once one of them has been voided',()=>{
  const t=entered(),shown=t.trip();t.resolve('ben','both','a','b');t.edit('ben','b',{status:'void'});
  expect(refused(t,()=>t.resolve('ana','both','a','b',{shown}))).toBe('DUPLICATE_CHANGED');
 });
 it('refuses a later answer that contradicts it',()=>{
  const t=entered(),shown=t.trip();t.resolve('ben','both','a','b');
  for(const answer of ['one','merge'] as const)expect(refused(t,()=>t.resolve('olga',answer,'a','b',{shown}))).toBe('DUPLICATE_CHANGED');
 });
});

describe('keep only one',()=>{
 it('voids the other and leaves the kept one alone',()=>{
  const t=entered({},{payer:'elm',receiptIds:[]}),kept=t.find('a'),other=t.find('b'),before=t.trip();
  const trip=t.resolve('ben','one','a','b');
  expect(t.find('a')).toEqual(kept);expect(t.find('b')).toEqual({...other,status:'void',version:2});
  expect(net(trip)).toEqual(net(before,'b'));expect(trip.activity[0].description).toBe('void expense');expect(trip.notDuplicates).toBeUndefined();
  expect(t.store.expenseRevisions(people.olga,t.id,'b').map(r=>r.expense)).toEqual([other]);
  // Undone like any void, and then the question is back.
  t.edit('ben','b',{status:'posted'});expect(asked(t.trip())).toEqual(['a b']);expect(net(t.trip())).toEqual(net(before));
 });
 it('returns the receipt of the voided one to the inbox',()=>{
  const t=pairTrip();t.scan({id:'r1',pages:3});t.save('ana',dinner('a',{receiptIds:['r1']}));t.save('ben',dinner('b'));
  const [receipt]=t.resolve('ana','one','b','a').receipts;expect(receipt).toMatchObject({status:'review',expenseId:null,pages:3});
  // As the screen says before it: once that receipt is discarded, the voided expense cannot come back.
  t.store.updateReceipt(people.ana,t.id,'r1','dismiss');expect(refused(t,()=>t.edit('ana','a',{status:'posted'}))).toBe('RECEIPT_NOT_READY');
 });
});

describe('merge',()=>{
 const merged=()=>{
  const t=pairTrip();t.scan({id:'r1',pages:3},{id:'r2',authorId:'ben'});
  t.save('ana',dinner('a',{receiptIds:['r1'],notes:'Mine'}));t.save('ben',dinner('b',{receiptIds:['r2'],notes:'His',payer:'elm'}));return t;
 };
 it('takes over receipts and notes, and no amount',()=>{
  const t=merged(),kept=t.find('a'),other=t.find('b'),before=t.trip(),trip=t.resolve('olga','merge','a','b',{value:{notes:'Mine\nHis'}});
  expect(t.find('a')).toEqual({...kept,notes:'Mine\nHis',receiptIds:['r1','r2'],version:2});expect(t.find('b')).toEqual({...other,status:'void',version:2});
  expect(trip.receipts).toMatchObject([{id:'r1',status:'posted',expenseId:'a',pages:3,version:2},{id:'r2',status:'posted',expenseId:'a'}]);
  expect(net(trip)).toEqual(net(before,'b'));expect(trip.activity[0].description).toBe('merge expense');
  expect(t.store.expenseRevisions(people.olga,t.id,'a').map(r=>r.expense)).toEqual([kept]);
 });
 it('gives the kept one a new version even if it takes over nothing',()=>{const t=entered();t.resolve('olga','merge','a','b');expect(t.find('a').version).toBe(2);});
 it('keeps the notes if a client sends none',()=>{const t=merged();t.resolve('olga','merge','a','b',{value:{notes:undefined}});expect(t.find('a').notes).toBe('Mine');});
 it('can be undone by voiding the kept one and restoring the other',()=>{
  const t=merged(),before=net(t.trip(),'a');t.resolve('olga','merge','a','b');
  expect(refused(t,()=>t.edit('olga','b',{status:'posted'}))).toBe('RECEIPT_NOT_READY');
  t.edit('olga','a',{status:'void'});t.edit('olga','b',{status:'posted'});
  expect(net(t.trip())).toEqual(before);expect(t.trip().receipts).toMatchObject([{status:'review'},{status:'posted',expenseId:'b'}]);
  expect(refused(t,()=>t.edit('olga','a',{status:'posted'}))).toBe('RECEIPT_NOT_READY');
 });
 it('refuses more than ten receipts and notes that are too long',()=>{
  const t=pairTrip(),ids=Array.from({length:11},(_,i)=>`r${i}`);t.scan(...ids.map(id=>({id})));
  t.save('ana',dinner('a',{receiptIds:ids.slice(0,6)}));t.save('ana',dinner('b',{receiptIds:ids.slice(6)}));
  expect(refused(t,()=>t.resolve('ana','merge','a','b'))).toBe('EXPENSE_RECEIPTS_LIMIT');
  const u=entered();expect(refused(u,()=>u.resolve('olga','merge','a','b',{value:{notes:'x'.repeat(2001)}}))).toBe('INVALID_INPUT');
  expect(refused(u,()=>u.resolve('olga','merge','a','b',{value:{notes:5}}))).toBe('INVALID_INPUT');
 });
 it('lets nobody else move receipts between expenses',()=>{
  const t=merged();expect(refused(t,()=>t.edit('ana','a',{receiptIds:['r1','r2']}))).toBe('RECEIPT_LINK_FIXED');
 });
});

describe('any answer',()=>{
 it.each(PAIR_ANSWERS)('%s takes nothing from the client but the ID, the versions and the notes',answer=>{
  const plain=entered(),forged=entered();
  plain.resolve('olga',answer,'a','b');
  forged.resolve('olga',answer,'a','b',{value:{...sent(dinner('a',{payer:'elm'},990000)),title:'Forged',date:'2026-03-09',category:'stay',receiptIds:['r9'],status:'void',authorId:'max',allocations:[]}});
  const clean=(t:PairTrip)=>({...t.trip(),id:0,activity:t.trip().activity.map(a=>a.description)});
  expect(clean(forged)).toEqual(clean(plain));
  // Only the ID is needed.
  const bare=entered();bare.send('olga',{action:'resolve',value:{id:'a'},expectedVersion:1,pair:{answer,id:'b',version:1}});
  expect(clean(bare)).toEqual(clean(plain));
 });
 it.each(PAIR_ANSWERS)('%s acts once when sent twice, also after later changes',answer=>{
  const t=entered(),shown=t.trip(),again=()=>t.resolve('olga',answer,'a','b',{shown,mutationId:`twice-${answer}`});
  again();let before=t.dump();again();expect(t.dump()).toBe(before);
  t.edit('olga','a',{title:'Later'});before=t.dump();again();expect(t.dump()).toBe(before);
  expect(refused(t,()=>t.resolve('ben',answer,'a','b',{shown,mutationId:`twice-${answer}`}))).toBe('MUTATION_REUSED');
 });
 it.each(PAIR_ANSWERS)('%s is refused when either expense changed',answer=>{
  for(const id of ['a','b'])for(const change of [{title:'New'},{status:'void'}]){
   const t=entered(),shown=t.trip();t.edit('olga',id,change);
   expect(refused(t,()=>t.resolve('olga',answer,'a','b',{shown}))).toBe('DUPLICATE_CHANGED');
   expect(refused(t,()=>t.resolve('olga',answer,'b','a',{shown}))).toBe('DUPLICATE_CHANGED');
  }
 });
 it.each(PAIR_ANSWERS)('%s is refused about expenses that are not alike, unknown, or the same one',answer=>{
  const t=entered();t.save('ana',dinner('far',{date:'2026-03-08'}));
  expect(refused(t,()=>t.resolve('olga',answer,'a','far'))).toBe('DUPLICATE_CHANGED');
  expect(refused(t,()=>t.resolve('olga',answer,'a','a'))).toBe('DUPLICATE_CHANGED');
  const ask=(value:unknown,id='b')=>refused(t,()=>t.send('olga',{action:'resolve',value,expectedVersion:1,pair:{answer,id,version:1}}));
  expect(ask({id:'a'},'gone')).toBe('DUPLICATE_CHANGED');expect(ask({id:'gone'})).toBe('DUPLICATE_CHANGED');
  for(const value of [null,undefined,'a',{},{id:''},{id:5}])expect(ask(value)).toBe('ITEM_ID_REQUIRED');
 });
 it('leaves the first of two different answers standing, in every order',()=>{
  type Answer=[typeof PAIR_ANSWERS[number],string,string];
  const all:Answer[]=PAIR_ANSWERS.flatMap((answer):Answer[]=>[[answer,'a','b'],[answer,'b','a']]);
  for(const first of all)for(const second of all){
   const t=entered(),shown=t.trip();t.resolve('olga',...first,{shown});const before=t.trip();
   if(first[0]==='both'&&second[0]==='both')expect(t.resolve('ana',...second,{shown})).toEqual(before);
   else expect(refused(t,()=>t.resolve('olga',...second,{shown}))).toBe('DUPLICATE_CHANGED');
   expect(posted(t.trip())).toHaveLength(first[0]==='both'?2:1);
  }
 });
 it('leaves at least one of three equal expenses, whatever is answered and in whichever order',()=>{
  const ids=['a','b','c'],pairs=ids.flatMap(k=>ids.filter(o=>o!==k).map(o=>[k,o] as const));
  for(const answer of ['one','merge'] as const)for(const x of pairs)for(const y of pairs)for(const z of pairs){
   const t=entered();t.save('ana',dinner('c'));const shown=t.trip();let done=0;
   for(const [kept,other] of [x,y,z])try{t.resolve('olga',answer,kept,other,{shown});done++;}catch(e){expect((e as CodedError).code).toBe('DUPLICATE_CHANGED');}
   expect(posted(t.trip())).toHaveLength(3-done);expect(done).toBeLessThan(3);
  }
 });
 it('moves no balance but by voiding, for any ledger',()=>{
  let state=0x1f123bb5;const below=(n:number)=>{state^=state<<13;state^=state>>>17;state^=state<<5;return (state>>>0)%n;},pick=<T>(from:readonly T[])=>from[below(from.length)];
  for(let run=0;run<120;run++){
   const t=pairTrip();t.settings({foreignRate:.92,rates:{GBP:1.17,CZK:.0404}});
   const some=(id:string,cents:number,currency:'EUR'|'USD'|'GBP'|'CZK',date:string)=>{
    const rate={EUR:1,USD:.92,GBP:1.17,CZK:.0404}[currency],total=convertCents(cents,rate),first=Math.trunc(total*below(100)/100),families=['cedar','elm','oak'];
    return {...dinner(id,{date,...(currency==='EUR'?{}:entryFields({currency,total:cents,rate}))},total),payers:[{familyId:pick(families),amount:total}],
     lines:[{id:'l',label:'x',amount:total,splits:[{amount:total,eventId:null,weights:['ana','ben','olga'].map(id=>({id,weight:1+below(3000)/1000})),fixed:first?[{familyId:pick(families),amount:first}]:[],personFixed:[]}]}]};
   };
   const cents=(1+below(500_000))*(below(5)?1:-1),currency=pick(['EUR','USD','GBP','CZK'] as const);
   if(!convertCents(cents,.0404))continue;
   t.save('ana',some('a',cents,currency,'2026-03-03'));t.save('ben',some('b',cents,currency,'2026-03-03'));
   for(let i=0;i<4;i++)t.save(pick(['ana','ben','olga'] as const),some(`e${i}`,5000+below(9000),pick(['EUR','USD','GBP','CZK'] as const),'2026-03-07'));
   // History stays with the family that paid, whoever moves afterwards.
   t.send('olga',{entity:'person',value:{...t.trip().people.find(p=>p.id==='ben')!,familyId:'oak'},expectedVersion:1});
   const answer=PAIR_ANSWERS[run%3],[kept,other]=below(2)?['a','b']:['b','a'],before=t.trip(),keptBefore=t.find(kept),trip=t.resolve('olga',answer,kept,other);
   expect(net(trip)).toEqual(net(before,answer==='both'?'':other));
   const {version:_v,...money}=t.find(kept),{version:_w,...same}=keptBefore;expect(money).toEqual(same);
   for(const e of trip.expenses)if(e.id!==kept&&e.id!==other)expect(e).toEqual(before.expenses.find(x=>x.id===e.id));
   expect({...t.find(other),status:'posted',version:1}).toEqual(before.expenses.find(e=>e.id===other));
  }
 });
 it('changes nothing if any step fails',()=>{
  const steps:Record<string,[string,readonly string[]]>={
   'the history of the voided one':["BEFORE INSERT ON expense_revisions WHEN NEW.expense_id='b'",['one','merge']],
   'the history of the kept one':["BEFORE INSERT ON expense_revisions WHEN NEW.expense_id='a'",['merge']],
   'the links':['BEFORE UPDATE ON wise_links',['one','merge']],'the trip':['BEFORE UPDATE ON trips',PAIR_ANSWERS],'the mutation':['BEFORE INSERT ON mutations',PAIR_ANSWERS]};
  for(const [on,answers] of Object.values(steps))for(const answer of answers){
   const t=pairTrip();t.scan({id:'r1'});t.save('ana',dinner('a'));t.save('ana',dinner('b',{receiptIds:['r1'],category:'stay',total:2000}));
   t.send('ana',{entity:'stay',value:{id:'s',name:'Flat',from:'2026-03-02',to:'2026-03-05',expenseId:'b'}});
   saveLink(t.store,people.ana,{tripId:t.id,expenseId:'b',reference:'CARD-1',date:'2026-03-03',amount:-2000,currency:'EUR'});
   t.db.exec(`CREATE TEMP TRIGGER stop ${on} BEGIN SELECT RAISE(ABORT,'stopped');END`);
   expect(refused(t,()=>t.resolve('ana',answer as 'one','a','b'))).toBe('stopped');
   t.db.exec('DROP TRIGGER stop');t.resolve('ana',answer as 'one','a','b');
  }
 });
 it('uses the space kept for voiding in a full trip, and no more',()=>{
  // The activity log does not count, so neither does it here.
  const t=entered(),size=(trip:Trip)=>Buffer.byteLength(JSON.stringify({...trip,activity:undefined})),fill=(bytes:number)=>{const trip=t.trip();trip.events=[{id:'x',title:'Walk',date:'2026-03-02',kind:'activity',notes:'',participants:[],version:1} as never];
   trip.events[0].notes='n'.repeat(bytes-size(trip));t.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),t.id);};
  fill(TRIP_LIMIT+500);expect(size(t.trip())).toBeGreaterThan(TRIP_LIMIT);
  expect(refused(t,()=>t.save('ana',dinner('c')))).toBe('TRIP_FULL');
  t.resolve('ana','both','a','b');expect(asked(t.trip())).toEqual([]);
  // Nothing else but voiding may use it.
  expect(refused(t,()=>t.edit('ana','a',{date:'2026-03-04'}))).toBe('TRIP_FULL');t.edit('ana','a',{status:'void'});
  const u=entered();const trip=u.trip();trip.events=[{id:'x',title:'Walk',date:'2026-03-02',kind:'activity',notes:'n'.repeat(TRIP_LIMIT+1_100_000),participants:[],version:1} as never];
  u.db.prepare('UPDATE trips SET data=? WHERE id=?').run(JSON.stringify(trip),u.id);
  expect(refused(u,()=>u.resolve('ana','both','a','b'))).toBe('TRIP_FULL');
 });
});

describe('who may answer',()=>{
 // Ana entered `a`, Ben `b`; Ana keeps `a`.
 const table:[keyof typeof people,typeof PAIR_ANSWERS[number],string,string,boolean][]=[
  ...PAIR_ANSWERS.flatMap(answer=>[['olga',answer,'a','b',true],['vic',answer,'a','b',false],['max',answer,'a','b',false]] as typeof table),
  ['ana','both','a','b',true],['ana','both','b','a',true],['ana','one','a','b',false],['ana','one','b','a',true],['ana','merge','a','b',false],['ana','merge','b','a',false],
 ];
 it.each(table)('%s: %s, keeping %s over %s: %s',(who,answer,kept,other,allowed)=>{
  const t=entered();
  if(allowed)t.resolve(who,answer,kept,other);else expect(refused(t,()=>t.resolve(who,answer,kept,other))).toBe('ACCESS_DENIED');
 });
 it('leaves somebody who entered neither without a say, and one who entered both with all of it',()=>{
  for(const answer of PAIR_ANSWERS){
   const t=pairTrip();t.save('ben',dinner('a'));t.save('ben',dinner('b'));
   expect(refused(t,()=>t.resolve('ana',answer,'a','b'))).toBe('ACCESS_DENIED');t.resolve('ben',answer,'a','b');
  }
 });
 it('is nobody on an archived trip, and everyone again after reopening it',()=>{
  for(const answer of PAIR_ANSWERS){
   const t=pairTrip(),alone=(id:string)=>({...dinner(id),lines:[{id:'l',label:'x',amount:2000,splits:[{amount:2000,weights:[{id:'ana',weight:1}]}]}]});
   t.save('ana',alone('a'));t.save('ana',alone('b'));t.settings({archived:true});
   for(const who of ['ana','olga'] as const)expect(refused(t,()=>t.resolve(who,answer,'a','b'))).toBe('TRIP_ARCHIVED');
   t.settings({archived:false});t.resolve('ana',answer,'a','b');
  }
 });
});

describe('the stay',()=>{
 const stay=(over:object={})=>({id:'s',name:'Flat',from:'2026-03-02',to:'2026-03-05',guests:[{id:'ana',weight:1}],expenseId:'b',version:0,...over});
 const booked=()=>{const t=pairTrip();t.scan({id:'r1'});t.save('ana',dinner('a',{category:'stay',receiptIds:['r1']}));t.save('ana',dinner('b',{category:'stay'}));t.send('ana',{entity:'stay',value:stay()});return t;};
 it.each(['one','merge'] as const)('follows the kept expense after "%s"',answer=>{
  const t=booked();expect(t.resolve('ana',answer,'a','b').stays).toMatchObject([{expenseId:'a',version:2}]);
 });
 it('stays as it is when its own cost is kept, or both are',()=>{
  for(const answer of ['one','both'] as const){const t=booked();expect(t.resolve('ana',answer,'b','a').stays).toMatchObject([{expenseId:'b',version:1}]);}
 });
 it('can be saved with a cost that has a receipt, by a form that sends the cost back whole',()=>{
  const t=booked();t.resolve('ana','merge','b','a');
  const trip=t.send('ana',{entity:'stay',value:stay({address:'Harbour 1',version:1,bookingExpense:sent(t.find('b'))}),expectedVersion:1});
  expect(trip.stays).toMatchObject([{address:'Harbour 1',expenseId:'b'}]);expect(t.find('b')).toMatchObject({receiptIds:['r1'],status:'posted',total:2000});
  // It neither adds nor drops a receipt that way, and a new cost still brings none.
  t.scan({id:'r2'});
  for(const receiptIds of [[],['r1','r2']])expect(refused(t,()=>t.send('ana',{entity:'stay',value:stay({version:2,bookingExpense:{...sent(t.find('b')),receiptIds}}),expectedVersion:2}))).toBe('RECEIPT_LINK_FIXED');
  expect(refused(t,()=>t.send('ana',{entity:'stay',value:{...stay(),id:'s2',expenseId:'n',bookingExpense:dinner('n',{category:'stay',receiptIds:['r2']})}}))).toBe('BOOKING_LINK');
  // Nor can an app that rebuilds the split from the guests move a balance.
  const [line]=sent(t.find('b')).lines,rebuilt={...sent(t.find('b')),lines:[{...line,splits:[{...line.splits[0],weights:[{id:'ana',weight:1}]}]}]};
  expect(refused(t,()=>t.send('ana',{entity:'stay',value:stay({version:2,bookingExpense:rebuilt}),expectedVersion:2}))).toBe('BOOKING_LINK');
  // Clearing the cost voids it and frees the receipt.
  const cleared=t.send('ana',{entity:'stay',value:stay({version:2,expenseId:null,bookingExpense:{...sent(t.find('b')),status:'void'}}),expectedVersion:2});
  expect(cleared.receipts.find(r=>r.id==='r1')).toMatchObject({status:'review',expenseId:null});
 });
});

describe('private Wise links',()=>{
 const link=(t:PairTrip,who:'ana'|'ben',expenseId:string,reference='CARD-1')=>saveLink(t.store,people[who],{tripId:t.id,expenseId,reference,date:'2026-03-02',amount:-2345,currency:'HUF'});
 const links=(t:PairTrip,who:'ana'|'ben')=>listLinks(t.store,people[who]).map(l=>`${l.reference} ${l.expenseId}`).sort();
 it.each(['one','merge'] as const)('of every member follow the kept expense after "%s"',answer=>{
  const t=entered();const {id}=link(t,'ana','b');link(t,'ben','b');link(t,'ben','a','CARD-2');
  t.resolve('olga',answer,'a','b');
  expect(links(t,'ana')).toEqual(['CARD-1 a']);expect(listLinks(t.store,people.ana)[0].id).toBe(id);expect(links(t,'ben')).toEqual(['CARD-1 a','CARD-2 a']);
 });
 it('stay with "keep both", and where the owner linked the transaction to both',()=>{
  const t=entered();link(t,'ana','a');link(t,'ana','b');t.resolve('olga','both','a','b');expect(links(t,'ana')).toEqual(['CARD-1 a','CARD-1 b']);
  const u=entered();link(u,'ana','a');link(u,'ana','b');u.resolve('olga','merge','a','b');expect(links(u,'ana')).toEqual(['CARD-1 a','CARD-1 b']);
 });
 it('of another trip with the same expense ID stay',()=>{
  const t=entered(),other=t.hills;
  t.db.prepare('INSERT INTO wise_links VALUES(?,?,?,?,?,?,?,?)').run('l9',other,people.max.email,'b','CARD-9','2026-03-02',-1,'EUR');
  t.resolve('olga','one','a','b');expect(listLinks(t.store,people.max)).toMatchObject([{expenseId:'b'}]);
 });
 it.each(PAIR_ANSWERS)('leave no trace for anybody else after "%s"',async answer=>{
  const seen=async(linked:boolean)=>{
   const t=entered(),app=await createApp({store:t.store,adminEmail:people.olga.email,secret:'synthetic pair secret',sendMail:async()=>{},dataDir:'/tmp/splitfairy-pair-tests',startWorker:false});
   try{
    if(linked){link(t,'ana','a');link(t,'ana','b');link(t,'ana','b','CARD-2');}
    // The notices of the entries above are still on their way.
    await new Promise(resolve=>setImmediate(resolve));const events:string[]=[];t.store.onTripChange(id=>events.push(id));
    const call=(who:keyof typeof people,method:'GET'|'POST',path:string,payload?:object)=>{
     const token=`session-${who}`;t.db.prepare('INSERT OR REPLACE INTO sessions(token_hash,user_id,expires) VALUES(?,?,?)').run(createHash('sha256').update(token).digest('hex'),who,Date.now()+3600_000);
     return app.inject({method,url:`/api/v1${path}`,headers:{cookie:`splitfairy_session=${token}`},payload}).then(r=>`${r.statusCode} ${r.headers['content-length']} ${r.body}`);
    };
    const command={mutationId:'same',entity:'expense',action:'resolve',expectedVersion:1,value:sent(t.find('a')),pair:{answer,id:'b',version:1}};
    const answers=[await call('olga','POST',`/trips/${t.id}/commands`,command),await call('olga','POST',`/trips/${t.id}/commands`,command),await call('olga','POST',`/trips/${t.id}/commands`,{...command,mutationId:'late',pair:{...command.pair,answer:'one'}})];
    for(const who of ['olga','ben','vic'] as const)for(const path of ['',`/settlement`,'/expenses/a/revisions','/expenses/b/revisions'])answers.push(await call(who,'GET',`/trips/${t.id}${path}`));
    await new Promise(resolve=>setImmediate(resolve));
    // Random ids can contain any four digits.
    expect(answers.join().replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g,'uuid')).not.toMatch(/wise|CARD-|HUF|2345/i);
    return [...answers,String(events.length)].join('\n').replaceAll(t.id,'trip').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g,'uuid').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g,'time');
   }finally{await app.close();}
  };
  expect(await seen(true)).toBe(await seen(false));
 });
});

it('answers a stale command with 409 and its code, and a member of another trip with 403',async()=>{
 const t=entered(),app=await createApp({store:t.store,adminEmail:people.olga.email,secret:'synthetic pair secret',sendMail:async()=>{},dataDir:'/tmp/splitfairy-pair-tests',startWorker:false});
 try{
  const post=(who:string,payload:object)=>{t.db.prepare('INSERT OR REPLACE INTO sessions(token_hash,user_id,expires) VALUES(?,?,?)').run(createHash('sha256').update(who).digest('hex'),who,Date.now()+3600_000);
   return app.inject({method:'POST',url:`/api/v1/trips/${t.id}/commands`,headers:{cookie:`splitfairy_session=${who}`},payload});};
  const command=(over:object={})=>({mutationId:freshId(),entity:'expense',action:'resolve',expectedVersion:1,value:{id:'a'},pair:{answer:'one',id:'b',version:1},...over});
  const stale=await post('olga',command({expectedVersion:2}));
  expect([stale.statusCode,stale.json()]).toEqual([409,{error:'One of the two expenses changed, or someone has already answered. Look at them again.',code:'DUPLICATE_CHANGED'}]);
  for(const who of ['max','vic'])expect((await post(who,command())).statusCode).toBe(403);
  for(const wrong of [{pair:undefined},{action:'save'},{entity:'payment'},{notDuplicateOf:[]}])expect((await post('olga',command(wrong))).statusCode).toBe(400);
  expect(posted(t.trip())).toEqual(['a','b']);expect(similarTo(t.trip(),t.find('a')).map(e=>e.id)).toEqual(['b']);
  expect((await post('olga',command())).statusCode).toBe(200);
 }finally{await app.close();}
});
