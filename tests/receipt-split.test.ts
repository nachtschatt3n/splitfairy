import {describe,expect,it} from 'vitest';
import {allocateExpense} from '../packages/domain/src/accounting.js';
import {sameExpenseSplit,SPLIT_MODES,type Expense,type Receipt,type Trip} from '../packages/domain/src/model.js';
import {describesItems,spread} from '../packages/domain/src/spread.js';
import {payerCredit} from '../packages/domain/src/credits.js';
import {freshTrip} from '../apps/server/src/store.js';
import {CREDIT_PAYER,CREDIT_SHARED,CUSTOM,WHOLE,creditLine,draftFromReceipt,expenseFromDraft,familyTarget,restoreReview,reviewSummary,type ReceiptDraft} from '../apps/web/src/receipt-draft.js';
import {draftFromExpense,resolveDraft,splitActions,type Splits} from '../apps/web/src/receipt-split.js';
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
 return {...expense,...expenseFromDraft(resolved,trip,'r',item=>item?.key??'')};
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
    expect(describesItems(e,trip.people)).toBe(true);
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
  expect(opened.draft.items.map(i=>i.target)).toEqual([familyTarget('F4'),familyTarget('F4'),''].map((_,i)=>opened.draft.items[i].target));
  const moved=edit(old,a=>a.target('3',familyTarget('F1')));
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
  expect(describesItems(e,trip.people)).toBe(true);
 }
});
