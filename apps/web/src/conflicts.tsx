import {answerError,errorText} from './i18n/errors.js';
import {useState} from 'react';
import {spread} from '../../../packages/domain/src/spread.js';
import {allocateExpense} from '../../../packages/domain/src/accounting.js';
import {entryOf,expenseSchema,withPaidKept,type Command,type ExpenseInput,type Trip,type TripView} from '../../../packages/domain/src/model.js';
import {describeExpense,describeItem,differences,propose} from './compare.js';
import {countFunction} from './counting.js';
import {discardRefused,replaceRefused,retryRefused,trusted,type Pending} from './offline.js';
import {formatCurrency} from './currency.js';
import {fmt,number} from './format.js';
import {uid} from './common.js';
import {t} from './i18n/conflicts.js';

const message=(error:unknown)=>errorText(error,t.couldNotQueue);
/** Why this person cannot send the change now. The queued change stays either way. */
function readOnly({entity}:Command,{role,trip}:TripView):string|null{
 if(role==='viewer')return t.viewerOnly;
 if(trip.archived&&entity!=='trip')return t.archived;
 if(role!=='organizer'&&['family','person','trip'].includes(entity))return t.organizerOnly;
 return null;
}

/** A refused expense in words. A record that cannot be read, such as one with a currency of a newer version, is shown as it is stored: it can still be discarded. */
function wholeExpense(value:unknown,trip:Trip):string{
 try{
  const {entryCurrency,entryTotal,entryRate,...rest}=describeExpense(value??{},trip),paid=entryOf((value??{}) as ExpenseInput)?[entryTotal,entryRate]:[];
  return [...Object.values(rest),...paid].filter(([,text])=>text).map(([label,text])=>`${label}: ${text.includes('\n')?'\n':''}${text}`).join('\n');
 }catch{return JSON.stringify(value,null,2);}
}

/** A queued change the server refused. `server` is the last copy the server sent; `shown` also has local edits. */
export function RefusedChange({entry,server,shown,refresh}:{entry:Pending;server:TripView;shown:Trip;refresh:()=>void}){
 const {command,state}=entry,conflict=state==='conflict',locked=readOnly(command,server);
 const [failure,setFailure]=useState('');
 /** Discarding is a choice too: the other version stays. */
 const settled=()=>{if(conflict)countFunction('conflictAnswered');refresh();};
 const act=async(work:()=>Promise<void>)=>{setFailure('');try{await work();settled();}catch(e){setFailure(message(e));}};
 if(command.action==='resolve')return <RefusedAnswer entry={entry} locked={locked} shown={shown} act={act} failure={failure}/>;
 const posted=command.entity==='expense'&&(command.value as {status?:string}|null)?.status!=='void';
 return <div className="conflict">
  <strong>{conflict?t.clashed(command.entity):t.refused(command.entity)}</strong><span>{errorText(entry)}</span>
  {locked?<p>{locked}</p>:posted?<ReviewExpense command={command} trip={server.trip} refresh={settled}/>:conflict&&<ReviewItem entry={entry} trip={server.trip} refresh={settled}/>}
  <details><summary>{t.reviewMine}</summary><pre data-private="">{command.entity==='expense'?wholeExpense(command.value,shown)
   :command.action==='delete'?t.removeThis(command.entity)
   :describeItem(command.entity,command.value,shown).filter(([,text])=>text).map(([label,text])=>`${label}: ${text}`).join('\n')}</pre></details>
  {/* The item is past the version this change expects, or gone, so sending it again unchanged would only be refused again. */}
  {!conflict&&!locked&&<button type="button" className="text-button" onClick={()=>void act(()=>retryRefused(entry.id))}>{t.retry}</button>}
  <button type="button" className="text-button" onClick={()=>{if(confirm(t.confirmDiscard))void act(()=>discardRefused(entry.id));}}>{t.discard}</button>
  {failure&&<p role="alert">{failure}</p>}
 </div>;
}

/** An answer whether two expenses are one payment. It is not compared here: if the question is still open, Spend asks again. */
function RefusedAnswer({entry,locked,shown,act,failure}:{entry:Pending;locked:string|null;shown:Trip;act:(work:()=>Promise<void>)=>Promise<void>;failure:string}){
 const {command,state}=entry,value=command.value as Partial<ExpenseInput>|null;
 const name=(id:string|undefined,sent?:Partial<ExpenseInput>|null)=>{const e=shown.expenses.find(x=>x.id===id)??sent;return e?.title===undefined?t.answer.gone:t.answer.named(e.title,fmt(e.date??''),formatCurrency(e.total??0,shown.currency));};
 const kept=name(value?.id,value),other=name(command.pair?.id),answer=command.pair?.answer??'both';
 return <div className="conflict">
  <strong>{t.answer.refused}</strong><span>{answerError(entry)}</span>
  <p>{t.answer.said[answer]}</p>
  <dl>{answer==='both'?<div><dt>{t.answer.about}</dt><dd>{kept}</dd><dd>{other}</dd></div>:<><div><dt>{t.answer.keep}</dt><dd>{kept}</dd></div><div><dt>{t.answer.voided}</dt><dd>{other}</dd></div></>}
   {answer==='merge'&&value?.notes&&<div><dt>{t.notes}</dt><dd>{value.notes}</dd></div>}</dl>
  <p>{locked??t.answer.again}</p>
  {state==='rejected'&&!locked&&<button type="button" className="text-button" onClick={()=>void act(()=>retryRefused(entry.id))}>{t.retry}</button>}
  <button type="button" className="text-button" onClick={()=>{if(confirm(t.answer.confirmDiscard))void act(()=>discardRefused(entry.id));}}>{t.answer.discard}</button>
  {failure&&<p role="alert">{failure}</p>}
 </div>;
}

function ReviewItem({entry,trip,refresh}:{entry:Pending;trip:Trip;refresh:()=>void}){
 const {command}=entry,{entity,action}=command;
 const [error,setError]=useState(''),[newId]=useState(uid);
 const proposal=propose(command,trip,newId);
 if(!proposal)return <p>{t.checkServer}</p>;
 const {current,next,expectedVersion,blocked,restored,trimmed}=proposal,changes=differences(entity,proposal,trip);
 if(!current&&!next)return <p>{t.alreadyGone(entity)}</p>;
 if(current&&next&&!changes.length)return <p>{t.same}</p>;
 const voids=entity==='expense',exposes=entity==='gear'&&current?.visibility==='family'&&next?.visibility!=='family';
 const question=(!next?t.askRemove(entity)
  :voids?t.askVoid
  :!current?t.askAdd(entity)
  :t.askReplace)
  +(exposes?` ${t.becomesVisible}`:'');
 const apply=async()=>{
  if(!trusted()||!confirm(question))return;
  setError('');
  try{await replaceRefused(entry.id,{...command,value:next??{id:current.id},expectedVersion});refresh();}
  catch(e){setError(message(e));}
 };
 // A newer version from the server closes the comparison, so nobody confirms one they have not seen.
 return <details key={`${current?.id}:${expectedVersion}`}><summary>{t.compare}</summary>
  {!current&&<p>{t.notOnServer(entity)} {(t.lost as Partial<Record<Command['entity'],string>>)[entity]}</p>}
  {restored&&<p>{t.restored(entity)}</p>}
  {!next&&<p>{t.youRemoved(entity)}</p>}
  <dl>{changes.map(({label,before,after})=><div key={label}><dt>{label}</dt>
   {current&&<dd>{t.onServer(before)}</dd>}
   {next&&<dd>{t.yours(after)}</dd>}</div>)}</dl>
  {trimmed&&<p>{t.trimmed}</p>}
  {exposes&&<p role="alert">{t.exposes}</p>}
  {(blocked||error)&&<p role="alert">{blocked||error}</p>}
  <button type="button" className="text-button" disabled={!!blocked} onClick={()=>void apply()}>{action==='delete'?t.removeAnyway:voids?t.voidAnyway:current?t.saveMine:t.addAgain}</button>
 </details>;
}

function ReviewExpense({command,trip,refresh}:{command:Command;trip:Trip;refresh:()=>void}){
 const parsed=expenseSchema.safeParse(command.value);
 if(command.entity!=='expense'||command.action!=='save'||!parsed.success||parsed.data.status!=='posted')return <p>{t.checkExpense}</p>;
 const draft=parsed.data;
 const current=trip.expenses.find(e=>e.id===draft.id);
 if((command.expectedVersion>0&&!current)||current?.status==='void'||(!command.expectedVersion&&current))return <p>{t.checkExpense}</p>;
 return <ExpenseProposal key={current?.version??0} draft={draft} command={command} trip={trip} refresh={refresh}/>;
}

/** What was paid, under the same three names for every currency. */
const stated=<E extends Pick<ExpenseInput,'entryCurrency'|'entryTotal'|'entryRate'|'paid'>>(e:E)=>{const paid=entryOf(e);return {...e,entryCurrency:paid?.currency,entryTotal:paid?.total,entryRate:paid?.rate};};
/** Who shares, whatever the order. */
const joining=(rows:{id:string;weight:number}[])=>rows.filter(p=>p.weight>0).map(p=>`${p.id} ${p.weight}`).sort().join();
function ExpenseProposal({draft,command,trip,refresh}:{draft:ReturnType<typeof expenseSchema.parse>;command:Command;trip:Trip;refresh:()=>void}){
 const [title,setTitle]=useState(draft.title),[error,setError]=useState('');
 const current=trip.expenses.find(e=>e.id===draft.id);
 const money=(n:number)=>formatCurrency(n,trip.currency);
 const total=(e:Pick<ExpenseInput,'total'|'entryCurrency'|'entryTotal'|'entryRate'|'paid'>)=>{const paid=entryOf(e);return paid?t.convertedFrom(money(e.total),formatCurrency(paid.total,paid.currency),number(paid.rate)):money(e.total);};
 const next=structuredClone(draft),kept=withPaidKept(draft,current).paid;
 // Sent along, so that the comparison and the server speak of the same amount.
 if(kept)next.paid=kept;
 next.title=title.trim();
 // An edit never moves receipts. One made on top of a merge that was refused still names those the merge would have brought.
 if(current)next.receiptIds=current.receiptIds;
 let reason='';
 // From a version that does not know this currency, with another amount: the server cannot tell what was paid.
 if(current?.paid&&next.paid===undefined&&!next.entryCurrency&&next.total!==current.total)reason=t.paidUnknown(current.paid.currency);
 let regrouped=false;
 for(const line of next.lines)for(const split of line.splits){
  if(!split.eventId)continue;
  const event=trip.events.find(e=>e.id===split.eventId);
  if(!event){reason=t.planRemoved;continue;}
  if(joining(event.participants)!==joining(split.weights))regrouped=true;
  split.eventVersion=event.version;split.weights=event.participants;
 }
 const plan=next.split?.eventId?trip.events.find(e=>e.id===next.split!.eventId):undefined,following=next.lines.filter(l=>l.whole);
 if(next.split&&plan){
  next.split.eventVersion=plan.version;next.split.weights=plan.participants;
  // The items share one split of the plan, worked out from who joined it then.
  if(regrouped)try{spread(following.map(l=>l.amount),next.split,trip.people).forEach((part,i)=>{following[i].splits=[{...following[i].splits[0],...part}];});}
  catch{reason=t.checkTotals;}
 }
 let allocations:ReturnType<typeof allocateExpense>=[];
 try{allocations=allocateExpense({...next,splits:next.lines.flatMap(l=>l.splits)},trip.people);}
 catch{reason=t.checkTotals;}
 // A credit on a receipt is stored as fixed amounts for families, worked out from who shared the items then. Only the review can do that again.
 if(!reason&&regrouped&&next.lines.some(l=>l.amount<0&&!l.whole&&l.splits.some(s=>s.fixed.length)))
  reason=!current&&trip.receipts.some(r=>r.status==='review'&&next.receiptIds.includes(r.id))?t.reviewAgain:t.enterAgain;
 const resubmit=async()=>{
  if(!trusted()||!confirm(t.askSubmit))return;
  try{
   await replaceRefused(command.mutationId,{...command,value:next,expectedVersion:current?.version??0});
   refresh();
  }catch(e){setError(errorText(e,t.couldNotQueueProposal));}
 };
 return <details><summary>{t.compareExpense}</summary>
  <p>{t.onServer(current?current.title+' '+total(current):t.newExpense)}</p>
  <label>{t.proposedTitle}<input value={title} onChange={e=>setTitle(e.target.value)}/></label>
  <p>{t.proposedTotal(total(next))}</p>
  {trip.families.map(f=>{
   const net=(rows:typeof allocations,payers:typeof next.payers)=>payers.filter(p=>p.familyId===f.id).reduce((n,p)=>n+p.amount,0)-rows.filter(a=>a.familyId===f.id).reduce((n,a)=>n+a.amount,0);
   return <p key={f.id}>{t.net(f.name,money(net(current?.allocations??[],current?.payers??[])),money(net(allocations,next.payers)))}</p>;
  })}
  {trip.people.map(person=>{
   const share=(rows:typeof allocations)=>rows.filter(a=>a.personId===person.id).reduce((sum,a)=>sum+a.amount,0);
   const before=share(current?.allocations??[]),after=share(allocations);
   return before===after?null:<p key={person.id}>{t.share(person.name,money(before),money(after))}</p>;
  })}
  {current&&(['date','category','notes','receiptIds','payers','lines','status','entryCurrency','entryTotal','entryRate'] as const).map(field=>{
   if(JSON.stringify(stated(current)[field])===JSON.stringify(stated(next)[field]))return null;
   const before=describeExpense(current,trip)[field][1]||t.nothing,after=describeExpense(next,trip)[field][1]||t.nothing;
   // The split also stores the version of its plan. Nothing people can read about it, or pay, has changed then.
   if(field==='lines'&&before===after)return null;
   return <details key={field}><summary>{t.changed[field]}</summary>
    <p>{t.onServerNow}</p><pre data-private="" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{before}</pre>
    <p>{t.proposed}</p><pre data-private="" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{after}</pre></details>;
  })}
  {(reason||error)&&<p role="alert">{reason||error}</p>}
  <button type="button" className="text-button" disabled={!!reason||!next.title} onClick={resubmit}>{t.submit}</button>
 </details>;
}
