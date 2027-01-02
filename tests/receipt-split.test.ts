import {describe,expect,it} from 'vitest';
import {allocateExpense} from '../packages/domain/src/accounting.js';
import {sameExpenseSplit,SPLIT_MODES,type Expense,type Receipt,type Trip} from '../packages/domain/src/model.js';
import {describesItems,enteredAs,replan,spread} from '../packages/domain/src/spread.js';
import {payerCredit} from '../packages/domain/src/credits.js';
import {freshTrip} from '../apps/server/src/store.js';
import {CREDIT_PAYER,CREDIT_SHARED,CUSTOM,WHOLE,creditLine,draftFromReceipt,expenseFromDraft,familyTarget,personTarget,restoreReview,reviewSummary,type ReceiptDraft} from '../apps/web/src/receipt-draft.js';
import {draftFromExpense,lineId,resolveDraft,splitActions,type Splits} from '../apps/web/src/receipt-split.js';
import {describeExpense} from '../apps/web/src/compare.js';
import {compileSplit,describeSplit,initialSplit,type SplitState} from '../apps/web/src/split.js';
import {money} from '../apps/web/src/common.js';
/** A receipt is split like an expense typed by hand (D17-20). */
const trip:Trip=freshTrip('t','Coast','2026-10-01','2026-10-05');
trip.families=[{id:'F4',name:'Four',version:1},{id:'F2',name:'Two',version:1},{id:'F1',name:'One',version:1}];
trip.people=[['a','F4',1],['b','F4',1],['c','F4',.5],['d','F4',.5],['e','F2',1],['f','F2',1],['g','F1',1]].map(([id,familyId,weight])=>({id,name:String(id).toUpperCase(),familyId,weight,version:1}) as Trip['people'][number]);
trip.events=[{id:'dinner',title:'Pasta night',date:'2026-10-02',kind:'dinner',owner:'',notes:'',participants:[{id:'a',weight:1},{id:'e',weight:1},{id:'g',weight:1}],version:3} as Trip['events'][number]];
let n=0;const key=()=>`k${n++}`;
/** Repeatable numbers, so that a failure can be looked at again. */
const numbers=(seed:number)=>()=>{seed=seed*1103515245+12345&0x7fffffff;return seed/0x7fffffff;};
const receipt=(amounts:number[],more:Partial<Receipt>={}):Receipt=>({id:'r',status:'review',merchant:'Shop',date:'2026-10-02',total:amounts.reduce((s,a)=>s+a,0),items:amounts.map((amount,i)=>({label:`Item ${i+1}`,amount})),error:null,version:1,authorId:'u',...more});
const owed=(splits:any[],total:number)=>{const out:Record<string,number>={};for(const r of allocateExpense({total,payers:[{familyId:'F4',amount:total}],splits},trip.people)){const k=r.personId??r.familyId;out[k]=(out[k]??0)+r.amount;}return Object.fromEntries(Object.entries(out).filter(([,v])=>v).sort());};
const stateFor=(mode:typeof SPLIT_MODES[number],total:number):SplitState=>{
 const state={...initialSplit(trip,trip.people,null,mode)},third=Math.trunc(Math.abs(total)/3);
 if(mode==='percent')state.percent={a:'33.3',e:'33.3',g:'33.4'};
 if(mode==='exact')state.exact={a:money(third),e:money(third),g:money(Math.abs(total)-2*third)};
 if(mode==='adjust')state.adjust={b:money(Math.trunc(third/2))};
 return state;
};
const save=(draft:ReceiptDraft,splits:Splits={}):Expense=>{
 const e=expenseFromDraft(resolveDraft(draft,splits,trip),trip,'r',key);
 return {...e,paid:undefined,version:1,authorId:'u',allocations:allocateExpense({total:e.total,payers:e.payers,splits:e.lines.flatMap(l=>l.splits)},trip.people)} as Expense;
};
const edit=(expense:Expense,change:(a:ReturnType<typeof splitActions>)=>void)=>{
 let now=draftFromExpense(expense,trip);
 change(splitActions(trip,now.draft,now.splits,next=>{now=next;}));
 const resolved=resolveDraft(now.draft,now.splits,trip);
 expect(reviewSummary(resolved,trip).problems).toEqual([]);
 return {...expense,...expenseFromDraft(resolved,trip,'r',lineId)};
};

describe('D17 one split for all items',()=>{
 it('gives the cents of an expense typed by hand, for every option, with discounts and single cents',()=>{
  const random=numbers(7);
  for(let round=0;round<400;round++){
   const amounts=Array.from({length:1+Math.floor(random()*9)},()=>{const r=random();return r<.15?1:r<.35?-Math.floor(random()*900)-1:Math.floor(random()*9000)+1;});
   const total=amounts.reduce((s,a)=>s+a,0);if(!total)continue;
   for(const mode of SPLIT_MODES){
    const state=stateFor(mode,total),typed=compileSplit(state,trip.people,total,trip);
    if('error' in typed)throw new Error(typed.error);
    const draft=draftFromReceipt(receipt(amounts),trip,'',key),e=save(draft,{[WHOLE]:state});
    expect(owed(e.lines.flatMap(l=>l.splits),total),`${mode} ${amounts}`).toEqual(owed([{amount:total,...typed}],total));
    e.lines.forEach((line,i)=>{
     const parts=line.splits.flatMap(s=>[...s.fixed,...s.personFixed]).map(p=>p.amount);
     expect(line.amount).toBe(amounts[i]);expect(parts.reduce((s,p)=>s+p,0)).toBe(amounts[i]);
     expect(parts.every(p=>Math.sign(p)===Math.sign(amounts[i]))).toBe(true);
    });
    expect(describesItems(e,trip)).toBe(true);
   }
  }
 });
 it('starts equally between the families, also on the day of the only meal',()=>{
  const e=save(draftFromReceipt(receipt([5001,6999]),trip,'',key));
  expect(reviewSummary(draftFromReceipt(receipt([5001,6999]),trip,'',key),trip).ready).toBe(true);
  expect(owed(e.lines.flatMap(l=>l.splits),12000)).toEqual({F4:4000,F2:4000,F1:4000});
  expect(describeSplit(trip,e)).toBe('2 items · equally by family · 3 families');
 });
 it('ends at zero for everybody when a discount takes everything away',()=>{
  const parts=spread([-700,700],{amount:0,weights:[],fixed:[],personFixed:[]},trip.people);
  expect(parts[0].personFixed.map(p=>-p.amount)).toEqual(parts[1].personFixed.map(p=>p.amount));
 });
 it('stays linked to a plan, with the cents of one expense for it',()=>{
  const draft={...draftFromReceipt(receipt([100,100,100]),trip,'',key),plan:'dinner'},e=save(draft);
  expect(e.lines.every(l=>l.splits[0].eventId==='dinner'&&l.splits[0].eventVersion===3&&l.splits[0].weights===trip.events[0].participants)).toBe(true);
  expect(owed(e.lines.flatMap(l=>l.splits),300)).toEqual({a:100,e:100,g:100});
 });
 it('does not take amounts larger than binary numbers can multiply for less',()=>{
  const whole={amount:99_999_999,weights:trip.people.map(p=>({id:p.id,weight:p.weight})),fixed:[],personFixed:[]},parts=spread([50_000_000,49_999_998,1],whole,trip.people);
  expect(owed(parts.map((p,i)=>({amount:[50_000_000,49_999_998,1][i],weights:[],...p})),99_999_999)).toEqual(owed([whole],99_999_999));
 });
});

describe('D18 the review',()=>{
 it('leaves an item that differs alone, and divides the rest once',()=>{
  const draft=draftFromReceipt(receipt([1000,500,501]),trip,'',key);draft.items[0].target=familyTarget('F2');
  const e=save(draft);
  expect(e.lines.map(l=>!!l.whole)).toEqual([false,true,true]);expect(e.split).toMatchObject({amount:1001,mode:'families'});
  expect(owed(e.lines.slice(1).flatMap(l=>l.splits),1001)).toEqual({F4:334,F2:334,F1:333});
  expect(reviewSummary(draft,trip)).toMatchObject({following:2,followed:1001});
 });
 it('says what is missing when the split of the receipt does not add up',()=>{
  const draft=resolveDraft(draftFromReceipt(receipt([1000]),trip,'',key),{[WHOLE]:{...stateFor('exact',1000),exact:{a:'9.00'}}},trip);
  expect(reviewSummary(draft,trip)).toMatchObject({ready:false});expect(reviewSummary(draft,trip).problems.join()).toContain('9.00');
 });
 it('opens a review from an older version with its answers, and without those nobody gave',()=>{
  const fresh=draftFromReceipt(receipt([100,200,300,400]),trip,'',key),old=structuredClone(fresh);
  Object.assign(old.items[0],{target:'dinner',suggested:true,needsTarget:false});Object.assign(old.items[1],{target:'',needsTarget:true});
  Object.assign(old.items[2],{target:'dinner',suggested:false,needsTarget:false});Object.assign(old.items[3],{target:familyTarget('F1')});
  expect(restoreReview({draft:old,splits:{}},fresh,receipt([100,200,300,400])).items.map(i=>i.target)).toEqual(['','','dinner',familyTarget('F1')]);
 });
});

describe('D19 after confirming',()=>{
 it('opens with what was chosen and gives the same cents again',()=>{
  for(const mode of SPLIT_MODES){
   const draft=draftFromReceipt(receipt([1000,-33,500]),trip,'',key),e=save(draft,{[WHOLE]:stateFor(mode,1467)});
   const {draft:again,splits}=draftFromExpense(e,trip);
   expect(splits[WHOLE].mode).toBe(mode);expect(again.items.every(i=>i.target===''&&!i.kept)).toBe(true);
   expect(sameExpenseSplit(e,edit(e,a=>a.whole(splits[WHOLE])))).toBe(true);
  }
 });
 it('keeps every cent of an older expense until its split is changed, then follows the new one',()=>{
  const weights=trip.people.map(p=>({id:p.id,weight:p.weight})),split=(amount:number,w=weights)=>({amount,eventId:null,weights:w,fixed:[],personFixed:[]});
  const old={...save(draftFromReceipt(receipt([101,101,500]),trip,'',key)),split:undefined,lines:[{id:'1',label:'A',amount:101,splits:[split(101)]},{id:'2',label:'B',amount:101,splits:[split(101)]},{id:'3',label:'C',amount:500,splits:[split(500,[{id:'e',weight:1},{id:'f',weight:1}])]}]} as Expense;
  const opened=draftFromExpense(old,trip);
  // Most of the amount was for one family, so that is what opens as the split of all.
  expect(opened.draft.items.map(i=>[i.target,!!i.kept])).toEqual([[CUSTOM,true],[CUSTOM,true],['',true]]);
  const moved=edit(old,a=>a.target('line:3',familyTarget('F1')));
  expect(moved.lines[0].splits).toEqual(old.lines[0].splits);expect(moved.lines[1].splits).toEqual(old.lines[1].splits);
  const even=edit(old,a=>a.allAsAbove()),all=draftFromExpense({...old,lines:old.lines.slice(0,2)},trip);
  expect(even.lines.every(l=>l.whole)).toBe(true);expect(all.draft.items.every(i=>i.target===''&&i.kept)).toBe(true);
  const changed=edit({...old,total:202,lines:old.lines.slice(0,2)},a=>a.whole(initialSplit(trip,trip.people,null,'families')));
  expect(owed(changed.lines.flatMap(l=>l.splits),202)).toEqual({F4:68,F2:67,F1:67});
 });
 it('keeps the credit of the payer and divides a shared one by the new shares',()=>{
  const draft=draftFromReceipt(receipt([6000,6000],{total:10000}),trip,'',key);draft.payer='F2';
  draft.items.push({...creditLine('c1','Gift card','-10.00'),target:CREDIT_PAYER,needsTarget:false},{...creditLine('c2','Reward','-10.00'),target:CREDIT_SHARED,needsTarget:false});
  const e=save(draft);
  expect(e.lines.map(l=>l.credit)).toEqual([undefined,undefined,'payer','shared']);
  expect(e.lines[3].splits[0].fixed).toEqual([{familyId:'F4',amount:-334},{familyId:'F2',amount:-333},{familyId:'F1',amount:-333}]);
  const next=edit(e,a=>a.whole({...initialSplit(trip,trip.people,null,'families'),families:['F2','F1']}));
  expect(next.lines[2].splits).toEqual(e.lines[2].splits);
  expect(next.lines[3].splits[0].fixed).toEqual([{familyId:'F2',amount:-500},{familyId:'F1',amount:-500}]);
  const plain=edit({...e,split:undefined,lines:e.lines.map(({credit:_,...l})=>l)} as Expense,a=>a.allAsAbove());
  expect(plain.lines.map(l=>l.credit)).toEqual([undefined,undefined,'payer','shared']);
 });
 it('does not take a discount that follows the receipt for a credit of the payer',()=>{
  const state={...initialSplit(trip,trip.people,null,'families'),families:['F4']},e=save(draftFromReceipt(receipt([1000,-100]),trip,'',key),{[WHOLE]:state});
  expect(payerCredit(e,[{familyId:'F2',amount:900}])).toBeUndefined();
 });
});

it('D20 every option adds up in another currency, for the receipt and for one item',()=>{
 const foreign={...trip,usdRate:.92,rates:{USD:.92}} as Trip,random=numbers(11);
 for(let round=0;round<60;round++)for(const mode of SPLIT_MODES){
  const amounts=Array.from({length:3},()=>Math.floor(random()*5000)+3),draft={...draftFromReceipt(receipt(amounts),trip,'',key),currency:'USD' as const,rate:'0.92'};
  const own=draft.items[0];own.target=CUSTOM;
  const e=expenseFromDraft(resolveDraft(draft,{[WHOLE]:stateFor(mode,amounts[1]+amounts[2]),[own.key]:stateFor(mode,amounts[0])},foreign),foreign,'r',key);
  const total=amounts.reduce((s,a)=>s+a,0);
  expect(e.total).toBe(Math.round(total*.92));expect(e.entryTotal).toBe(total);
  expect(allocateExpense({total:e.total,payers:e.payers,splits:e.lines.flatMap(l=>l.splits)},trip.people).reduce((s,r)=>s+r.amount,0)).toBe(e.total);
  expect(describesItems(e,trip)).toBe(true);
 }
});

describe('what the reviews found',()=>{
 const weights=(...ids:string[])=>ids.map(id=>({id,weight:1}));
 const part=(amount:number,ids:string[],more={})=>({amount,eventId:null,weights:weights(...ids),fixed:[],personFixed:[],...more});
 /** As an older version saved it: no notes on how the split was entered. */
 const older=(lines:[label:string,split:ReturnType<typeof part>][],more:Partial<Expense>={})=>{
  const total=lines.reduce((s,[,x])=>s+x.amount,0),e={id:'x',title:'Old',date:'2026-10-02',category:'food',total,payers:[{familyId:'F4',amount:total}],lines:lines.map(([label,split],i)=>({id:`l${i}`,label,amount:split.amount,splits:[split]})),notes:'',receiptIds:['r'],status:'posted',version:1,authorId:'u',...more};
  return {...e,allocations:allocateExpense({total,payers:e.payers,splits:lines.map(([,x])=>x)},trip.people)} as unknown as Expense;
 };
 it('keeps a credit for another family, person or plan out of the goods, and with them',()=>{
  for(const target of [familyTarget('F2'),personTarget('g'),'dinner']){
   const draft=draftFromReceipt(receipt([6000,4000],{total:7000}),trip,'',key);draft.items[1].target=personTarget('a');
   draft.items.push({...creditLine('c1','Gift','-10.00'),target,needsTarget:false},{...creditLine('c2','Reward','-20.00'),target:CREDIT_SHARED,needsTarget:false});
   const e=save(draft),opened=draftFromExpense(e,trip);expect(e.lines[2].credit).toBe('own');
   expect(sameExpenseSplit(e,edit(e,a=>a.whole(opened.splits[WHOLE]))),target).toBe(true);
   expect(edit(e,a=>a.allAsAbove()).lines[2].splits).toEqual(e.lines[2].splits);
  }
 });
 it('recognises such a credit of an older version by what was read from the receipt',()=>{
  const old=older([['Food',part(6000,['a','e'])],['Gift',part(-1000,['e'])]]),seen={...trip,receipts:[receipt([6000],{credits:{pages:1,lines:[{label:'Gift',amount:1000}]}})]} as Trip;
  expect(draftFromExpense(old,seen).draft.items.map(i=>!!i.credit)).toEqual([false,true]);expect(draftFromExpense(old,trip).draft.items.map(i=>!!i.credit)).toEqual([false,false]);
 });
 it('takes an older plan as it is now, and divides again only when other people join it',()=>{
  const plan=(amount:number)=>part(amount,['a','e','g'],{eventId:'dinner',eventVersion:2}),old=older([['A',plan(1000)],['B',plan(500)],['C',plan(300)]]);
  const renamed=edit(old,a=>a.target('line:l2',personTarget('g')));
  expect(renamed.lines.slice(0,2).map(l=>l.splits[0])).toEqual([1000,500].map(n=>({...plan(n),eventVersion:3})));
  const opened=draftFromExpense(older([['A',part(1000,['a','e'],{eventId:'dinner',eventVersion:2})]]),trip);
  expect(opened.draft).toMatchObject({plan:'dinner'});expect(opened.draft.items[0].kept).toBeUndefined();
  expect(save(opened.draft).lines[0].splits[0]).toMatchObject({eventVersion:3,weights:trip.events[0].participants});
 });
 it('counts the items of an untouched older receipt as like the receipt',()=>{
  const {draft}=draftFromExpense(older([['A',part(1000,['a','e'])],['B',part(500,['a','e'])]]),trip);
  expect(reviewSummary(resolveDraft(draft,{},trip),trip)).toMatchObject({following:2,followed:1500});
 });
 it('names every item in a comparison by its own split',()=>{
  const draft=draftFromReceipt(receipt([6000,400],{total:5400}),trip,'',key);draft.items[1].target=familyTarget('F2');
  draft.items.push({...creditLine('c','Reward','-10.00'),target:CREDIT_PAYER,needsTarget:false});
  const rows=describeExpense(save(draft),trip).lines[1].split('\n');
  expect(rows).toHaveLength(3);expect(rows[0]).toContain('equally by family');expect(rows[1]).not.toContain('by family');expect(rows[2]).toContain('Four');expect(rows[2]).not.toContain('equally by family');
 });
 it('does not keep an option or a credit that the amounts do not bear out',()=>{
  const base=save(draftFromReceipt(receipt([1000]),trip,'',key)),allElm=[{familyId:'F2',amount:1000}];
  const lines=[{...base.lines[0],splits:[{...part(1000,[]),fixed:allElm}]}];
  for(const split of [{...part(1000,['a','e']),mode:'equal' as const,fixed:allElm},{...part(1000,[]),fixed:allElm},{...part(1000,['a']),mode:'families' as const,fixed:allElm}])expect(enteredAs({...base,lines,split},trip).split).toBeUndefined();
  expect(enteredAs({...base,lines,split:{...part(1000,[]),mode:'families',fixed:allElm}},trip).split).toBeDefined();
  const credit=(mark:'shared'|'payer'|'own',fixed:{familyId:string;amount:number}[],amount=-300)=>enteredAs({...base,lines:[...base.lines,{id:'c',label:'C',amount,splits:[{...part(amount,[]),fixed}],credit:mark}]},trip).lines[1].credit;
  const payer=[{familyId:'F4',amount:-300}],all=['F4','F2','F1'].map(familyId=>({familyId,amount:-100}));
  expect([credit('payer',payer),credit('shared',payer),credit('payer',all),credit('shared',all),credit('own',payer,300)]).toEqual(['payer',undefined,undefined,'shared',undefined]);
 });
 it('does not count a family twice in the name of a split',()=>{
  const base=save(draftFromReceipt(receipt([900]),trip,'',key)),lines=[{...base.lines[0],splits:[{...part(900,[]),fixed:[{familyId:'F2',amount:900}]}]}];
  expect(enteredAs({...base,lines,split:{...part(900,[]),mode:'families',fixed:[1,2,3].map(()=>({familyId:'F2',amount:300}))}},trip).split).toBeUndefined();
 });
 it('works out who bears the goods once, and a note on a credit never stops an expense',()=>{
  const payer=[{familyId:'F4',amount:-100}],credit=(i:number,amount=-100)=>({id:`c${i}`,label:'C',amount,credit:'shared' as const,splits:[{...part(amount,[]),fixed:[{...payer[0],amount}]}]});
  const goods=(amount:number)=>(_:unknown,i:number)=>({id:`g${i}`,label:'G',amount,splits:[part(amount,['a','e','g'])]});
  const base=save(draftFromReceipt(receipt([1000]),trip,'',key)),many={...base,split:undefined,lines:[...Array.from({length:200},goods(300)),...Array.from({length:200},(_,i)=>credit(i))]};
  let reads=0;const people=new Proxy(trip.people,{get:(list,name,self)=>{if(name===Symbol.iterator||name==='map'||name==='find'||name==='filter')reads++;return Reflect.get(list,name,self);}});
  const count=(expense:typeof many)=>{reads=0;const {lines}=enteredAs(expense,{...trip,people});expect(lines.every(l=>!l.credit)).toBe(true);return reads;};
  expect(count(many)).toBe(count({...many,lines:many.lines.slice(0,201)}));
  const large={...many,lines:[...[0,1].map(i=>goods(60_000_000)(0,i)),credit(1,-50_000_000)]};expect(()=>enteredAs(large,trip)).not.toThrow();
 });
 it('takes one printed credit for one line of an older receipt only',()=>{
  const old=older([['Food',part(10000,['a','g'])],['Coupon',part(-500,['a','g'])],['Reward',part(-500,[],{fixed:[{familyId:'F4',amount:-500}]})]]),seen={...trip,receipts:[receipt([10000],{credits:{pages:1,lines:[{label:'Reward',amount:500}]}})]} as Trip;
  expect(draftFromExpense(old,seen).draft.items.map(i=>!!i.credit)).toEqual([false,false,true]);
 });
 it('keeps a shared credit of which the others got less than a cent',()=>{
  const line=(id:string,familyId:string,amount:number,more={})=>({id,label:id,amount,splits:[{...part(amount,[]),fixed:[{familyId,amount}]}],...more}),base=save(draftFromReceipt(receipt([1000]),trip,'',key));
  const mark=(elm:number)=>enteredAs({...base,split:undefined,lines:[line('1','F4',20000),line('2','F2',elm),line('3','F4',-50,{credit:'shared'})]},trip).lines[2].credit;
  expect([mark(100),mark(5000)]).toEqual(['shared',undefined]);
 });
 it('lets the payer of a refund be corrected',()=>{
  const e={...save(draftFromReceipt(receipt([1000]),trip,'',key)),total:-2000,payers:[{familyId:'F4',amount:-2000}],lines:[{id:'1',label:'Back',amount:-2000,whole:true,splits:[{...part(-2000,[]),fixed:[{familyId:'F4',amount:-2000}]}]}]} as Expense;
  expect(payerCredit(e,[{familyId:'F2',amount:-2000}])).toBeUndefined();
 });
 it('keeps the split when the people of a plan only change their order',()=>{
  const e=save({...draftFromReceipt(receipt([1001]),trip,'',key),plan:'dinner'}),event={...trip.events[0],version:5,participants:[...trip.events[0].participants].reverse()},later={...trip,events:[event]} as Trip;
  expect(replan(e,later).regrouped).toBe(false);expect(enteredAs(e,later).split).toBeDefined();
 });
 it('still protects a credit of the payer that is marked as following',()=>{
  const e=save(draftFromReceipt(receipt([1000]),trip,'',key));e.lines[0]={...e.lines[0],whole:undefined};
  e.lines.push({id:'c',label:'C',amount:-100,whole:true,splits:[{...part(-100,[]),fixed:[{familyId:'F4',amount:-100}]}]});
  expect(payerCredit({...e,payers:[{familyId:'F4',amount:900}]},[{familyId:'F2',amount:900}])).toBe('F4');
 });
 it('takes any line ID a client may have chosen',()=>{
  const old=older([['A',part(1000,['a','e'])],['B',part(300,['g'],{mode:'equal'})]]);old.lines[0].id='constructor';old.lines[1].id='whole';
  const next=edit(old,a=>a.target('line:constructor',CUSTOM));expect(next.lines.map(l=>l.id)).toEqual(['constructor','whole']);expect(next.lines[1].splits).toEqual(old.lines[1].splits);
 });
 it('divides waiting items again for the people who join their plan by then',()=>{
  const e=save({...draftFromReceipt(receipt([1001,500,-100]),trip,'',key),plan:'dinner'}),later={...trip,events:[{...trip.events[0],version:4,participants:weights('e','g')}]} as Trip;
  const same=structuredClone(e);expect(replan(same,{...trip,events:[{...trip.events[0],version:9}]})).toEqual({removed:false,regrouped:false});expect(owed(same.lines.flatMap(l=>l.splits),1401)).toEqual({a:467,e:467,g:467});
  expect(replan(e,later)).toEqual({removed:false,regrouped:true});expect(owed(e.lines.flatMap(l=>l.splits),1401)).toEqual({e:701,g:700});expect(describesItems(e,later)).toBe(true);
  expect(replan(structuredClone(e),{...trip,events:[]}).removed).toBe(true);
 });
});
