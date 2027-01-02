import {useState,type ReactNode} from 'react';
import {receiptCredits,type Expense,type Split,type Trip} from '../../../packages/domain/src/model.js';
import {formatCurrency} from './currency.js';
import {fmt,money} from './common.js';
import {CREDIT_PAYER,CREDIT_SHARED,CUSTOM,KEPT,WHOLE,familyTarget,parseCents,personTarget,targetName,type CustomSplit,type DraftItem,type ReceiptDraft,type reviewSummary} from './receipt-draft.js';
import {SplitEditor,compileSplit,describeOne,initialSplit,restates,splitWho,type SplitState} from './split.js';
import {t as common} from './i18n/common.js';
import {t as spend} from './i18n/expenses.js';
import {t} from './i18n/receipts.js';
/** The split of several items: one for all of them, and the items that differ. Shared by the review of a receipt and the edit of its expense. */
export type Splits=Record<string,SplitState>;
export const startSplit=(trip:Trip)=>initialSplit(trip,trip.people,null,'families');

/** The draft with what the editors say: for each item with a split of its own, and for the whole receipt. */
export function resolveDraft(draft:ReceiptDraft,splits:Splits,trip:Trip):ReceiptDraft{
 const compiled=(state:SplitState,cents:number):CustomSplit=>{
  const split=compileSplit(state,trip.people,cents,trip,draft.currency);
  if('error' in split)return split;
  const who=new Set([...split.weights.filter(w=>w.weight>0).map(w=>w.id),...split.personFixed.map(f=>f.personId),...trip.people.filter(p=>split.fixed.some(f=>f.familyId===p.familyId)).map(p=>p.id)]);
  return {...split,people:who.size};
 };
 const followed=draft.items.reduce((n,i)=>n+(i.credit||i.target?0:parseCents(i.amount)??0),0);
 return {...draft,whole:compiled(splits[WHOLE]??startSplit(trip),followed),items:draft.items.map(item=>item.target!==CUSTOM?item
  :{...item,custom:splits[item.key]?compiled(splits[item.key],parseCents(item.amount)??0):{error:t.finishSplit}})};
}

const ratio=(s:Split)=>JSON.stringify([s.eventId??'',s.mode??'',s.weights.filter(w=>w.weight).map(w=>`${w.id} ${w.weight}`).sort()]);
/** A credit by family amounts: for the payer, or shared. */
const credited=(line:Expense['lines'][number])=>line.amount<0&&!line.whole&&line.splits.length===1&&line.splits.every(s=>!s.eventId&&!s.mode&&!s.weights.length&&!s.personFixed?.length&&s.fixed.length);
/** Keeps a client's line IDs apart from other names in the editor's state. */
const LINE='line:';
export const lineId=(item?:DraftItem)=>item?.key.slice(LINE.length)??'';
/** The recorded splits for the plans as they are now, or nothing if other people join one since. The server takes a plan only as it is. */
function current(splits:Split[],trip:Trip):Split[]|undefined{
 const now=splits.map(split=>{
  if(!split.eventId)return split;
  const event=trip.events.find(e=>e.id===split.eventId);
  return event&&JSON.stringify(event.participants)===JSON.stringify(split.weights)?{...split,eventVersion:event.version}:undefined;
 });
 return now.every(s=>!!s)?now:undefined;
}
/** A saved expense as a draft, in the trip's currency. Items keep the split they have until somebody changes it. In an
 *  expense from before v1.6.0 the split most of the amount has becomes the one for all. */
export function draftFromExpense(expense:Expense,trip:Trip):{draft:ReceiptDraft;splits:Splits}{
 const splits:Splits={},payers=new Set(expense.payers.map(p=>p.familyId));
 const groups=new Map<string,{split:Split;amount:number}>();
 if(!expense.split)for(const {splits:[split,...more],amount} of expense.lines){
  if(!split||more.length||split.fixed.length||split.personFixed?.length||!split.weights.length)continue;
  const key=ratio(split);groups.set(key,{split,amount:(groups.get(key)?.amount??0)+Math.abs(amount)});
 }
 const most=[...groups].sort((a,b)=>b[1].amount-a[1].amount)[0];
 const behind=expense.split??most?.[1].split,plan=behind?.eventId??'';
 splits[WHOLE]=behind&&!plan?initialSplit(trip,trip.people,behind):startSplit(trip);
 let payer=expense.payers[0]?.familyId??'';
 // Before v1.6.0 a credit for somebody in particular was stored like a discount. The receipt still says which one it was.
 const printed=trip.receipts.filter(r=>expense.receiptIds.includes(r.id)).flatMap(receiptCredits);
 const own=(line:Expense['lines'][number])=>line.credit==='own'||!expense.split&&!line.credit&&!line.whole&&given.has(line.id);
 // Each one stands for a single line: by its name first, then by its amount. The rest are discounts.
 const given=new Set<string>(),negative=expense.lines.filter(l=>l.amount<0),open=new Set(printed);
 for(const same of [(c:typeof printed[number],l:typeof negative[number])=>c.label.trim()===l.label&&Math.abs(c.amount)===-l.amount,(c:typeof printed[number],l:typeof negative[number])=>c.label.trim()===l.label,(c:typeof printed[number],l:typeof negative[number])=>Math.abs(c.amount)===-l.amount])
  for(const line of [...negative.filter(credited),...negative.filter(l=>!credited(l))]){
   const match=given.has(line.id)?undefined:[...open].find(c=>same(c,line));
   if(match){open.delete(match);given.add(line.id);}
  }
 const items=expense.lines.map((line):DraftItem=>{
  const item={key:LINE+line.id,label:line.label,amount:money(line.amount)},[split]=line.splits;
  if(line.credit!=='own'&&credited(line)){
   const only=split.fixed.length===1&&payers.has(split.fixed[0].familyId);
   if(line.credit!=='shared'&&only){payer=split.fixed[0].familyId;return {...item,target:CREDIT_PAYER,credit:true};}
   return {...item,target:CREDIT_SHARED,credit:true};
  }
  if(own(line)){
   const kept=current(line.splits,trip),plan=line.splits.length===1?line.splits[0].eventId:null;
   return {...item,target:plan??KEPT,credit:true,...(kept||!plan?{kept:kept??line.splits}:{})};
  }
  const now=current(line.splits,trip),kept=now??line.splits,keep=now?{kept:now}:{};
  if(line.whole&&expense.split)return {...item,target:''};
  if(kept.length!==1)return {...item,target:KEPT,kept};
  if(most&&!split.fixed.length&&!split.personFixed?.length&&ratio(split)===most[0])return {...item,target:'',...keep};
  if(split.eventId)return {...item,target:split.eventId,...keep};
  if(!split.mode&&!split.fixed.length&&!split.personFixed?.length){
   const ids=split.weights.filter(w=>w.weight).map(w=>w.id),person=ids.length===1&&trip.people.find(p=>p.id===ids[0]);
   if(person)return {...item,target:personTarget(person.id),kept};
   const family=trip.families.find(f=>{const own=trip.people.filter(p=>p.familyId===f.id&&p.weight);return own.length===ids.length&&own.every(p=>split.weights.some(w=>w.id===p.id&&w.weight===p.weight));});
   if(family)return {...item,target:familyTarget(family.id),kept};
  }
  if(!restates(trip,trip.people,split))return {...item,target:KEPT,kept};
  splits[item.key]=initialSplit(trip,trip.people,split,'shares');
  return {...item,target:CUSTOM,kept};
 });
 return {draft:{title:expense.title,date:expense.date,category:expense.category,payer,total:money(expense.total),currency:trip.currency??'EUR',plan,items},splits};
}
/** The items that follow the receipt are divided again, together, as soon as their split or one of them changes. */
const released=(items:DraftItem[])=>items.map(({kept,...item})=>kept&&item.target?{...item,kept}:item);
export type SplitChange=(next:{draft:ReceiptDraft;splits:Splits})=>void;
/** What both screens do with an answer. */
export function splitActions(trip:Trip,draft:ReceiptDraft,splits:Splits,change:SplitChange){
 return {
  plan:(plan:string)=>change({draft:{...draft,plan,items:released(draft.items)},splits}),
  whole:(state:SplitState)=>change({draft:{...draft,items:released(draft.items)},splits:{...splits,[WHOLE]:state}}),
  target:(key:string,target:string)=>{
   const items=draft.items.map(({kept:_,...item})=>item.key===key?{...item,target,needsTarget:false}:{...item,...(_?{kept:_}:{})});
   change({draft:{...draft,items:target?items:released(items)},splits:target===CUSTOM&&!splits[key]?{...splits,[key]:startSplit(trip)}:splits});
  },
  custom:(key:string,state:SplitState)=>change({draft:{...draft,items:draft.items.map(({kept,...item})=>kept&&item.key!==key?{...item,kept}:item)},splits:{...splits,[key]:state}}),
  allAsAbove:()=>change({draft:{...draft,items:draft.items.map(({kept,...item})=>item.credit?{...item,...(kept?{kept}:{})}:{...item,target:''})},splits}),
 };
}
type Actions=ReturnType<typeof splitActions>;
type Common={trip:Trip;draft:ReceiptDraft;splits:Splits;summary:ReturnType<typeof reviewSummary>;actions:Actions};

/** "For" and "How is it split?", as in the form for an expense. */
export function WholeSplit({trip,draft,splits,summary,actions}:Common){
 const [open,setOpen]=useState(false),state=splits[WHOLE]??startSplit(trip),plan=draft.plan??'';
 const total=summary.followed,goods=draft.items.filter(i=>!i.credit).length,families=trip.families.length;
 const compiled=compileSplit(state,trip.people,total,trip,draft.currency);
 const even=state.mode==='families'&&trip.families.every(f=>state.families.includes(f.id));
 const events=[...trip.events].sort((a,b)=>a.date.localeCompare(b.date));
 return <div className="receipt-whole">
  <label>{spend.for}<select value={plan} onChange={e=>actions.plan(e.target.value)}><option value="">{spend.generalExpense}</option>{plan&&!events.some(e=>e.id===plan)&&<option value={plan} disabled>{t.removedEvent}</option>}{events.map(e=><option key={e.id} value={e.id} disabled={!e.participants.length}>{e.participants.length?`${e.title} · ${fmt(e.date)}`:spend.nobodyJoining(e.title)}</option>)}</select></label>
  {plan?<p className="helper">{spend.sharedByPlan}</p>
   :open||'error' in compiled?<SplitEditor trip={trip} people={trip.people} total={total} currency={draft.currency} value={state} onChange={next=>{setOpen(true);actions.whole(next);}}/>
   :<div className="split-summary"><span><strong>{even?spend.splitBetweenFamilies:describeOne(trip,{amount:total,eventId:null,...compiled},true)}</strong>{even&&total!==0&&<small>{(Math.abs(total)%Math.max(1,families)?spend.aboutEach:spend.each)(common.families(families),formatCurrency(Math.round(Math.abs(total)/Math.max(1,families)),draft.currency))}</small>}</span><button type="button" className="text-button" onClick={()=>setOpen(true)}>{spend.otherSplits}</button></div>}
  {summary.following<goods&&<><p className="helper">{t.forTheRest(formatCurrency(total,draft.currency))}</p><button type="button" className="text-button" onClick={actions.allAsAbove}>{t.allAsAbove}</button></>}
 </div>;
}

/** Everybody an item can be for. */
export function targetGroups(trip:Trip,families=trip.families.filter(f=>trip.people.some(p=>p.familyId===f.id))):ReactNode{
 const events=[...trip.events].sort((a,b)=>a.date.localeCompare(b.date)),several=trip.families.filter(f=>trip.people.some(p=>p.familyId===f.id)).length>1;
 return <>{families.length>0&&several&&<optgroup label={t.oneFamily}>{families.map(f=><option key={f.id} value={familyTarget(f.id)}>{t.only(f.name)}</option>)}</optgroup>}{trip.people.length>1&&<optgroup label={t.onePerson}>{trip.people.map(p=><option key={p.id} value={personTarget(p.id)}>{t.only(p.name)}</option>)}</optgroup>}{events.length>0&&<optgroup label={t.mealOrActivity}>{events.map(e=>{const name=`${e.title} · ${fmt(e.date)}`;return <option key={e.id} value={e.id} disabled={!e.participants.length}>{e.participants.length?name:t.nobodyJoining(name)}</option>;})}</optgroup>}</>;
}
export const customOption=()=><optgroup label={t.somethingElse}><option value={CUSTOM}>{t.customChoice}</option></optgroup>;
export function ItemEditor({item,legend,trip,draft,splits,actions}:Omit<Common,'summary'>&{item:DraftItem;legend:string}){
 return item.target===CUSTOM&&splits[item.key]?<div className="receipt-item-split"><SplitEditor trip={trip} people={trip.people} total={parseCents(item.amount)??0} currency={draft.currency} value={splits[item.key]} onChange={next=>actions.custom(item.key,next)} legend={legend}/></div>:null;
}
/** Whether one item follows the receipt. The two everyday answers are one tap; everything else is behind More. */
export function ItemTarget({item,n,trip,draft,actions}:Omit<Common,'summary'|'splits'>&{item:DraftItem;n:number}){
 const [open,setOpen]=useState(false),payer=trip.families.find(f=>f.id===draft.payer),mine=payer?familyTarget(payer.id):'';
 const other=!!item.target&&item.target!==mine,more=other||open;
 const choose=(target:string)=>{actions.target(item.key,target);setOpen(false);};
 const name=item.target===KEPT?item.kept?.map(s=>splitWho(trip,s,true)).join(', ')??'':targetName(trip,item.target);
 return <><div className="receipt-target" role="group" aria-label={t.whoShares(n)}>
   <button type="button" aria-pressed={!item.target} onClick={()=>choose('')}>{t.asAbove}</button>
   {payer&&<button type="button" aria-pressed={item.target===mine} onClick={()=>choose(mine)}>{t.only(payer.name)}</button>}
   <button type="button" aria-pressed={other} aria-expanded={more} onClick={()=>setOpen(!open)}>{other?name:t.more}</button>
  </div>
  {more&&<select aria-label={t.assign(n)} value={item.target} onChange={e=>actions.target(item.key,e.target.value)}><option value="">{t.asAbove}</option>{item.target===KEPT&&<option value={KEPT} disabled>{name}</option>}{targetGroups(trip)}{customOption()}</select>}</>;
}
/** The split of a saved expense with items. Names and amounts stay; credits follow by themselves. */
export function ItemsSplit(props:Common){
 const {trip,draft}=props,goods=draft.items.filter(i=>!i.credit);
 return <><WholeSplit {...props}/>
  <div className="receipt-items" role="group" aria-label={t.items}>{goods.map((item,i)=><div className="receipt-item fixed-item" key={item.key}>
   <span>{item.label}</span><b>{formatCurrency(parseCents(item.amount)??0,draft.currency)}</b>
   <ItemTarget item={item} n={i+1} trip={trip} draft={draft} actions={props.actions}/>
   <ItemEditor {...props} item={item} legend={t.howSplit(item.label,i+1)}/>
  </div>)}
  {draft.items.filter(i=>i.credit).map(item=><div className="receipt-item fixed-item" key={item.key}><span>{item.label}<small>{item.target===CREDIT_SHARED?t.everyoneLess:item.target===CREDIT_PAYER?t.onlyLess(trip.families.find(f=>f.id===draft.payer)?.name??''):item.kept?.map(s=>splitWho(trip,s,true)).join(', ')??targetName(trip,item.target)}</small></span><b>{formatCurrency(parseCents(item.amount)??0,draft.currency)}</b></div>)}</div></>;
}
