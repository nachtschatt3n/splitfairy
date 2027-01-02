import {Fragment} from 'react';
import {normalSplit,type Expense,type PaidCurrency,type Person,type Split,type SplitMode,type Trip} from '../../../packages/domain/src/model.js';
import {allocateExpense} from '../../../packages/domain/src/accounting.js';
import {formatCurrency,currencySymbol} from './currency.js';
import {AmountRead,cents,money,number} from './common.js';
import {t as common} from './i18n/common.js';
import {t} from './i18n/split.js';

/** What the editor keeps while typing; each mode has its own inputs so switching back and forth loses nothing. */
export type SplitState={mode:SplitMode;people:string[];families:string[];exact:Record<string,string>;percent:Record<string,string>;shares:Record<string,string>;adjust:Record<string,string>};
export type CompiledSplit={mode:SplitMode;weights:{id:string;weight:number}[];fixed:{familyId:string;amount:number}[];personFixed:{personId:string;amount:number}[]};

/** A little example amount stands for exact amounts, written as the language does. */
const MODES:[SplitMode,()=>string][]=[['equal',()=>'='],['exact',()=>money(123)],['percent',()=>'%'],['shares',()=>'×'],['adjust',()=>'+/−'],['families',()=>'⌂']];
const decimal=(value:string|undefined)=>value?.trim()?Number(value.replace(',','.')):0;
const plain=(n:number)=>number(Math.round(n*1000)/1000);

/** Who shares one split, in words: "for Eggslut breakfast", "everyone", "only Linden", "only Ana" or "5 people". `start` begins a line. */
export function splitWho(trip:Trip,s:Split,start=false):string{
 const say=start?t.start:t.who;
 if(s.eventId){const event=trip.events.find(x=>x.id===s.eventId);return event?say.event(event.title):say.removedEvent;}
 const families=s.fixed.map(f=>f.familyId);
 const ids=new Set([...s.weights.filter(w=>w.weight>0).map(w=>w.id),...(s.personFixed??[]).map(f=>f.personId),...trip.people.filter(p=>families.includes(p.familyId)).map(p=>p.id)]);
 // A family can carry a fixed amount, such as a credit for whoever paid, without having people.
 if(!ids.size&&families.length===1){const family=trip.families.find(f=>f.id===families[0]);if(family)return say.only(family.name);}
 if(trip.people.length&&trip.people.every(p=>ids.has(p.id)))return say.everyone;
 if(ids.size===1){const person=trip.people.find(p=>ids.has(p.id));return person?say.only(person.name):say.onlyOnePerson;}
 const family=trip.families.find(f=>{const members=trip.people.filter(p=>p.familyId===f.id);return members.length===ids.size&&members.every(p=>ids.has(p.id));});
 return family?say.only(family.name):say.people(ids.size);
}

/** One short phrase for how an expense is split, for lists and details. `start` begins a line. */
export function describeSplit(trip:Trip,e:Expense,start=false){
 const say=start?t.start:t.who;
 // A receipt with many items: say what it was for, e.g. "13 items · for Eggslut breakfast" or "13 items · for breakfast, everyone".
 if(e.lines.length>1){
  const groups=new Map<string,number>();
  if(e.split&&e.lines.every(l=>l.whole))return t.items(e.lines.length,describeOne(trip,e.split));
  for(const l of e.lines){const who=l.whole&&e.split?splitWho(trip,e.split):l.splits.length===1?splitWho(trip,l.splits[0]):t.who.custom;groups.set(who,(groups.get(who)??0)+l.amount);}
  const sorted=[...groups].sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]));
  if(sorted.length===1)return t.items(e.lines.length,sorted[0][0]);
  const shown=sorted.slice(0,2).map(([who,amount])=>`${who} ${formatCurrency(amount,trip.currency)}`).join(', ');
  return t.items(e.lines.length,sorted.length>2?t.more(shown,sorted.length-2):shown);
 }
 const [line]=e.lines,s=e.split&&line?.whole?e.split:line?.splits.length===1?line.splits[0]:null;
 return s?describeOne(trip,s,start):say.custom;
}
/** What a new expense starts with: the normal split of the trip. */
export const startSplit=(trip:Trip,mode=normalSplit(trip))=>initialSplit(trip,trip.people,null,mode);
/** How one split is made. */
export function describeOne(trip:Trip,s:Split,start=false):string{
 const say=start?t.start:t.who;
 if(s.eventId)return splitWho(trip,s,start);
 const people=common.people(new Set([...s.weights.map(w=>w.id),...(s.personFixed??[]).filter(f=>f.amount).map(f=>f.personId)]).size);
 switch(s.mode){
  case 'equal':return say.equal(people);
  case 'exact':return say.exact(people);
  case 'percent':return say.percent(people);
  case 'shares':return say.shares(people);
  case 'adjust':return say.adjust(people);
  case 'families':{if(s.fixed.length!==1)return say.families(s.fixed.length);const family=trip.families.find(f=>f.id===s.fixed[0].familyId);return family?say.only(family.name):say.onlyOneFamily;}
  default:return s.fixed.length&&!s.weights.length?say.familyAmounts(s.fixed.length):say.tripShares(people);
 }
}

/** Starts the editor from a saved split (in the mode it was entered in) or from the given people with their trip shares. */
export function initialSplit(trip:Trip,people:Person[],split?:Split|null,mode:SplitMode='equal'):SplitState{
 const state:SplitState={mode:split?.mode??mode,people:people.map(p=>p.id),families:trip.families.map(f=>f.id),exact:{},percent:{},shares:Object.fromEntries(people.map(p=>[p.id,plain(p.weight)])),adjust:{}};
 if(!split)return state;
 const weights=Object.fromEntries(split.weights.map(w=>[w.id,w.weight]));
 const fixed=Object.fromEntries((split.personFixed??[]).map(f=>[f.personId,f.amount]));
 const sharing=split.weights.filter(w=>w.weight>0).map(w=>w.id);
 // With adjustments, nobody may be left to share the rest: then the adjustments are the whole amount.
 if(sharing.length||split.mode==='adjust')state.people=sharing;
 // Splits saved before modes existed were shared by trip weights.
 if(!split.mode)state.mode=split.fixed.length?'families':'shares';
 if(state.mode==='shares')state.shares=Object.fromEntries(people.map(p=>[p.id,plain(weights[p.id]??0)]));
 if(state.mode==='percent')state.percent=Object.fromEntries(split.weights.map(w=>[w.id,plain(weights[w.id])]));
 if(state.mode==='exact')state.exact=Object.fromEntries(Object.entries(fixed).map(([id,a])=>[id,money(Math.abs(a))]));
 if(state.mode==='adjust')state.adjust=Object.fromEntries(Object.entries(fixed).map(([id,a])=>[id,money(Math.abs(a))]));
 if(state.mode==='families'&&split.fixed.length)state.families=split.fixed.map(f=>f.familyId);
 return state;
}

/** Turns the editor into weights and fixed amounts for `total` (cents, negative for refunds), or explains what is missing. */
export function compileSplit(state:SplitState,people:Person[],total:number,trip:Trip,currency:PaidCurrency|''=trip.currency??'EUR'):CompiledSplit|{error:string}{
 const sign=Math.sign(total)||1,absolute=Math.abs(total),ids=people.map(p=>p.id);
 const base={mode:state.mode,weights:[] as CompiledSplit['weights'],fixed:[] as CompiledSplit['fixed'],personFixed:[] as CompiledSplit['personFixed']};
 switch(state.mode){
  case 'equal':{const chosen=ids.filter(id=>state.people.includes(id));if(!chosen.length)return {error:t.choosePerson};return {...base,weights:chosen.map(id=>({id,weight:1}))};}
  case 'shares':{
   const weights=ids.map(id=>({id,weight:decimal(state.shares[id])}));
   if(weights.some(w=>!Number.isFinite(w.weight)||w.weight<0||w.weight>100))return {error:t.sharesRange};
   const used=weights.filter(w=>w.weight>0).map(w=>({id:w.id,weight:Math.round(w.weight*1000)/1000}));if(!used.length)return {error:t.giveShare};
   return {...base,weights:used};
  }
  case 'percent':{
   const weights=ids.map(id=>({id,weight:decimal(state.percent[id])}));
   if(weights.some(w=>!Number.isFinite(w.weight)||w.weight<0||w.weight>100))return {error:t.percentRange};
   const sum=weights.reduce((n,w)=>n+w.weight,0);if(Math.abs(sum-100)>.001)return {error:t.percentSum(plain(sum))};
   return {...base,weights:weights.filter(w=>w.weight>0).map(w=>({id:w.id,weight:Math.round(w.weight*1000)/1000}))};
  }
  case 'exact':{
   const rows=ids.map(id=>({personId:id,amount:state.exact[id]?.trim()?cents(state.exact[id]):0}));
   if(rows.some(r=>!Number.isSafeInteger(r.amount)||r.amount<0))return {error:t.amountsLike(money(1250))};
   const sum=rows.reduce((n,r)=>n+r.amount,0);if(sum!==absolute)return {error:t.amountsSum(formatCurrency(sum,currency),formatCurrency(absolute,currency))};
   return {...base,personFixed:rows.filter(r=>r.amount).map(r=>({personId:r.personId,amount:r.amount*sign}))};
  }
  case 'adjust':{
   const rows=ids.map(id=>({personId:id,amount:state.adjust[id]?.trim()?cents(state.adjust[id]):0}));
   if(rows.some(r=>!Number.isSafeInteger(r.amount)||r.amount<0))return {error:t.adjustmentsLike(money(400))};
   const rest=absolute-rows.reduce((n,r)=>n+r.amount,0),chosen=ids.filter(id=>state.people.includes(id));
   if(rest<0)return {error:t.adjustmentsTooHigh};
   if(rest&&!chosen.length)return {error:t.choosePerson};
   return {...base,weights:chosen.map(id=>({id,weight:1})),personFixed:rows.filter(r=>r.amount).map(r=>({personId:r.personId,amount:r.amount*sign}))};
  }
  case 'families':{
   const chosen=trip.families.filter(f=>state.families.includes(f.id));if(!chosen.length)return {error:t.chooseFamily};
   const each=Math.trunc(absolute/chosen.length),extra=absolute%chosen.length;
   return {...base,fixed:chosen.map((f,i)=>({familyId:f.id,amount:(each+(i<extra?1:0))*sign}))};
  }
 }
}

/** Whether the editor, opened on this split for these people and left alone, gives the same split again. */
export function restates(trip:Trip,people:Person[],split:Split):boolean{
 const again=compileSplit(initialSplit(trip,people,split,'shares'),people,split.amount,trip);
 const parts=({weights,fixed,personFixed}:Pick<Split,'weights'|'fixed'|'personFixed'>)=>JSON.stringify([
  weights.filter(w=>w.weight).map(w=>`${w.id} ${w.weight}`).sort(),fixed.filter(f=>f.amount).map(f=>`${f.familyId} ${f.amount}`).sort(),(personFixed??[]).filter(f=>f.amount).map(f=>`${f.personId} ${f.amount}`).sort()]);
 return !('error' in again)&&parts(again)===parts(split);
}

/** What each person (or family) ends up owing, for the preview; empty while the input is incomplete. */
function preview(trip:Trip,compiled:CompiledSplit|{error:string},total:number){
 if('error' in compiled||!total)return {people:{} as Record<string,number>,families:{} as Record<string,number>};
 try{
  const rows=allocateExpense({total,payers:[{familyId:trip.families[0]?.id??'x',amount:total}],splits:[{amount:total,...compiled}]},trip.people);
  const people:Record<string,number>={},families:Record<string,number>={};
  for(const r of rows){if(r.personId)people[r.personId]=(people[r.personId]??0)+r.amount;families[r.familyId]=(families[r.familyId]??0)+r.amount;}
  return {people,families};
 }catch{return {people:{},families:{}};}
}

/** Splitwise-style split options: equally, exact amounts, percentages, shares, adjustments, or equally by family. */
export function SplitEditor({trip,people,total,value,onChange,legend=t.legend,currency=trip.currency??'EUR'}:{trip:Trip;people:Person[];total:number;value:SplitState;onChange:(next:SplitState)=>void;legend?:string;currency?:PaidCurrency|''}){
 const valid=Number.isSafeInteger(total)&&total!==0;
 const compiled=compileSplit(value,people,valid?total:0,trip,currency),shown=preview(trip,compiled,valid?total:0);
 const set=(patch:Partial<SplitState>)=>onChange({...value,...patch});
 const field=(key:'exact'|'percent'|'shares'|'adjust',id:string,v:string)=>set({[key]:{...value[key],[id]:v}});
 const evenShare=(amount:number,n:number)=>{
  const low=formatCurrency(Math.floor(amount/n),currency);
  return amount%n===0?low:low+'–'+formatCurrency(Math.ceil(amount/n),currency);
 };
 const absolute=Math.abs(valid?total:0),sumCents=(m:Record<string,string>)=>people.reduce((n,p)=>n+(m[p.id]?.trim()?cents(m[p.id])||0:0),0);
 let footer='';
 if(value.mode==='equal'){const n=people.filter(p=>value.people.includes(p.id)).length;footer=n&&valid?t.perPerson(evenShare(absolute,n),common.people(n)):common.people(n);}
 if(value.mode==='exact'){const sum=sumCents(value.exact);footer=t.amountsLeft(formatCurrency(sum,currency),formatCurrency(absolute,currency),formatCurrency(absolute-sum,currency));}
 if(value.mode==='percent'){const sum=people.reduce((n,p)=>n+(decimal(value.percent[p.id])||0),0);footer=t.percentLeft(plain(sum),plain(100-sum));}
 if(value.mode==='shares'){const sum=people.reduce((n,p)=>n+(decimal(value.shares[p.id])||0),0);footer=t.totalShares(sum,plain(sum));}
 if(value.mode==='adjust'){const extra=sumCents(value.adjust);footer=t.adjusted(formatCurrency(Math.max(0,absolute-extra),currency),common.people(people.filter(p=>value.people.includes(p.id)).length),formatCurrency(extra,currency));}
 if(value.mode==='families'){const n=trip.families.filter(f=>value.families.includes(f.id)).length;footer=n&&valid?t.perFamily(evenShare(absolute,n)):common.families(n);}
 const owes=(id:string)=>shown.people[id]!==undefined?<small>{formatCurrency(shown.people[id],currency)}</small>:null;
 // People are listed by family, the way costs are settled; each family shows its total.
 const groups=[...trip.families.map(f=>({id:f.id,name:f.name,members:people.filter(p=>p.familyId===f.id)})),{id:'',name:t.others,members:people.filter(p=>!trip.families.some(f=>f.id===p.familyId))}].filter(g=>g.members.length);
 // Equally, or what is left after the adjustments: both are shared by the people ticked here.
 const picks=value.mode==='equal'||value.mode==='adjust';
 const pick=(p:Person,label?:string)=><input type="checkbox" aria-label={label} checked={value.people.includes(p.id)} onChange={()=>set({people:value.people.includes(p.id)?value.people.filter(x=>x!==p.id):[...value.people,p.id]})}/>;
 const familyHead=(g:typeof groups[number])=><div className="split-family-head"><span>{g.name}</span>{picks&&g.members.length>1&&<button type="button" className="text-button" onClick={()=>{const ids=g.members.map(p=>p.id),all=ids.every(id=>value.people.includes(id));set({people:all?value.people.filter(id=>!ids.includes(id)):[...new Set([...value.people,...ids])]});}}>{g.members.every(p=>value.people.includes(p.id))?t.none:t.all}</button>}{shown.families[g.id]!==undefined&&<b>{formatCurrency(shown.families[g.id],currency)}</b>}</div>;
 const touched=(key:'exact'|'percent'|'shares'|'adjust')=>people.some(p=>value[key][p.id]?.trim());
 return <fieldset className="split-editor"><legend>{legend}</legend>
  <div className="split-modes" role="group" aria-label={t.options}>{MODES.map(([mode,symbol])=><button key={mode} type="button" className={value.mode===mode?'on':''} aria-pressed={value.mode===mode} title={t.modes[mode]} onClick={()=>set({mode})}><b aria-hidden="true">{symbol()}</b><span>{t.modes[mode]}</span></button>)}</div>
  <p className="helper split-help"><strong>{t.modes[value.mode]}.</strong> {t.help[value.mode]}</p>
  {value.mode==='families'?<div className="split-rows">{trip.families.map(f=><label key={f.id} className="split-row"><span className="split-name">{f.name}{shown.families[f.id]!==undefined&&<small>{formatCurrency(shown.families[f.id],currency)}</small>}</span><input type="checkbox" checked={value.families.includes(f.id)} onChange={()=>set({families:value.families.includes(f.id)?value.families.filter(x=>x!==f.id):[...value.families,f.id]})}/></label>)}</div>
  :<>{picks&&<div className="chip-actions"><button type="button" className="text-button" onClick={()=>set({people:people.map(p=>p.id)})}>{t.everyone}</button><button type="button" className="text-button" onClick={()=>set({people:[]})}>{t.nobody}</button></div>}
   {value.mode==='equal'?<div className="split-rows">{groups.map(g=><div key={g.id} className="split-family">{familyHead(g)}{g.members.map(p=><label key={p.id} className="split-row"><span className="split-name">{p.name}{owes(p.id)}</span>{pick(p)}</label>)}</div>)}</div>
  :<div className="split-rows">{groups.map(g=><div key={g.id} className="split-family">{familyHead(g)}{g.members.map(p=>{const key=value.mode as 'exact'|'percent'|'shares'|'adjust';const unit=key==='percent'?'%':key==='shares'?t.shareUnit:'';const symbol=currency&&currencySymbol[currency];const prefix=key==='adjust'?`+ ${symbol}`:key==='exact'?symbol:'';
   const name=<span className="split-name">{p.name}{key!=='exact'&&owes(p.id)}</span>;
   const input=<span className="split-input">{prefix&&<i aria-hidden="true">{prefix}</i>}<input inputMode="decimal" aria-label={t.field[key](p.name)} value={value[key][p.id]??''} placeholder={key==='shares'?'0':key==='percent'?'0':money(0)} onChange={e=>field(key,p.id,e.target.value)}/>{unit&&<i aria-hidden="true">{unit}</i>}</span>;
   return <Fragment key={p.id}>{key==='adjust'?<div className="split-row"><label className="split-pick">{pick(p,t.sharesRest(p.name))}{name}</label>{input}</div>:<label className="split-row">{name}{input}</label>}{(key==='exact'||key==='adjust')&&<AmountRead value={value[key][p.id]??''} currency={currency}/>}</Fragment>;})}</div>)}</div>}</>}
  <p className="split-footer" aria-live="polite">{footer}</p>
  {'error' in compiled&&valid&&value.mode!=='equal'&&value.mode!=='families'&&(touched(value.mode)||value.mode==='adjust')&&<p className="helper split-warning" role="status">{compiled.error}</p>}
 </fieldset>;
}
