import {errorText} from './i18n/errors.js';
import {useState} from 'react';
import {allocateExpense} from '../../../packages/domain/src/accounting.js';
import {expenseSchema,type Command,type Trip,type TripView} from '../../../packages/domain/src/model.js';
import {describeItem,differences,noun,propose} from './compare.js';
import {discardRefused,replaceRefused,retryRefused,trusted,type Pending} from './offline.js';
import {formatCurrency} from './currency.js';
import {uid} from './common.js';

const message=(error:unknown)=>errorText(error,'Could not queue the change.');
/** Why this person cannot send the change now. The queued change stays either way. */
function readOnly({entity}:Command,{role,trip}:TripView):string|null{
 if(role==='viewer')return 'You can only view this trip now, so this change cannot be sent.';
 if(trip.archived&&entity!=='trip')return 'This trip is archived, so this change cannot be sent.';
 if(role!=='organizer'&&['family','person','trip'].includes(entity))return 'Only an organizer can make this change.';
 return null;
}

/** A queued change the server refused. `server` is the last copy the server sent; `shown` also has local edits. */
export function RefusedChange({entry,server,shown,refresh}:{entry:Pending;server:TripView;shown:Trip;refresh:()=>void}){
 const {command,state}=entry,conflict=state==='conflict',locked=readOnly(command,server);
 const [failure,setFailure]=useState('');
 const act=async(work:()=>Promise<void>)=>{setFailure('');try{await work();refresh();}catch(e){setFailure(message(e));}};
 const posted=command.entity==='expense'&&(command.value as {status?:string}|null)?.status!=='void';
 return <div className="conflict">
  <strong>{conflict?`Your ${command.entity} change clashed with a newer edit`:`Your ${command.entity} change was not accepted`}</strong><span>{errorText(entry)}</span>
  {locked?<p>{locked}</p>:posted?<ReviewExpense command={command} trip={server.trip} refresh={refresh}/>:conflict&&<ReviewItem entry={entry} trip={server.trip} refresh={refresh}/>}
  <details><summary>Review my change</summary><pre>{command.entity==='expense'?JSON.stringify(command.value,null,2)
   :command.action==='delete'?`Remove this ${noun(command.entity)}`
   :describeItem(command.entity,command.value,shown).filter(([,text])=>text).map(([label,text])=>`${label}: ${text}`).join('\n')}</pre></details>
  {/* The item is past the version this change expects, or gone, so sending it again unchanged would only be refused again. */}
  {!conflict&&!locked&&<button type="button" className="text-button" onClick={()=>void act(()=>retryRefused(entry.id))}>Retry unchanged</button>}
  <button type="button" className="text-button" onClick={()=>{if(confirm('Discard this change permanently?'))void act(()=>discardRefused(entry.id));}}>Discard my local change</button>
  {failure&&<p role="alert">{failure}</p>}
 </div>;
}

/** What pointed at a removed item and is not restored with it. */
const LOST:Partial<Record<Command['entity'],string>>={
 stay:'Its photos and files do not come back with it.',event:'Its photos do not come back, and shopping items on the trip are not linked to it again.',
 transport:'Packing items that travelled in it have to be assigned again.',person:'Their own arrival times do not come back.',
 family:'What it was buying, bringing or travelling with has to be assigned again.',
};
function ReviewItem({entry,trip,refresh}:{entry:Pending;trip:Trip;refresh:()=>void}){
 const {command}=entry,{entity,action}=command,what=noun(entity);
 const [error,setError]=useState(''),[newId]=useState(uid);
 const proposal=propose(command,trip,newId);
 if(!proposal)return <p>Check the server record before entering this change again.</p>;
 const {current,next,expectedVersion,blocked,restored,trimmed}=proposal,changes=differences(entity,proposal,trip);
 if(!current&&!next)return <p>This {what} is already gone. You can discard your change.</p>;
 if(current&&next&&!changes.length)return <p>The server already has the same details. You can discard your change.</p>;
 const voids=entity==='expense',exposes=entity==='gear'&&current?.visibility==='family'&&next?.visibility!=='family';
 const question=(!next?`Remove this ${what} for everyone, including the newer edit?`
  :voids?'Void this expense as it now stands, including the newer edit?'
  :!current?`Add this ${what} to the trip again?`
  :'Replace the current details, including other members’ edits, with the version shown as yours?')
  +(exposes?' This private item becomes visible to everyone on the trip.':'');
 const apply=async()=>{
  if(!trusted()||!confirm(question))return;
  setError('');
  try{await replaceRefused(entry.id,{...command,value:next??{id:current.id},expectedVersion});refresh();}
  catch(e){setError(message(e));}
 };
 // A newer version from the server closes the comparison, so nobody confirms one they have not seen.
 return <details key={`${current?.id}:${expectedVersion}`}><summary>Compare with the server</summary>
  {!current&&<p>This {what} is not on the server: it was removed, or never arrived. Adding it creates a new entry. {LOST[entity]}</p>}
  {restored&&<p>This {what} was removed and added again meanwhile. This is the new entry.</p>}
  {!next&&<p>You removed this {what}. Someone changed it first; this is how it looks now.</p>}
  <dl>{changes.map(({label,before,after})=><div key={label}><dt>{label}</dt>
   {current&&<dd>On server · {before||'Empty'}</dd>}
   {next&&<dd>Yours · {after||'Empty'}</dd>}</div>)}</dl>
  {trimmed&&<p>Your change referred to something that is no longer on this trip. That part is left out.</p>}
  {exposes&&<p role="alert">This item is private now. Saving your version shows it to everyone on the trip.</p>}
  {(blocked||error)&&<p role="alert">{blocked||error}</p>}
  <button type="button" className="text-button" disabled={!!blocked} onClick={()=>void apply()}>{action==='delete'?'Remove it anyway':voids?'Void it anyway':current?'Save my version':'Add it again'}</button>
 </details>;
}

function ReviewExpense({command,trip,refresh}:{command:Command;trip:Trip;refresh:()=>void}){
 const parsed=expenseSchema.safeParse(command.value);
 if(command.entity!=='expense'||command.action!=='save'||!parsed.success||parsed.data.status!=='posted')return <p>Check the server record before re-entering this expense.</p>;
 const draft=parsed.data;
 const current=trip.expenses.find(e=>e.id===draft.id);
 if((command.expectedVersion>0&&!current)||current?.status==='void'||(!command.expectedVersion&&current))return <p>Check the server record before re-entering this expense.</p>;
 return <ExpenseProposal key={current?.version??0} draft={draft} command={command} trip={trip} refresh={refresh}/>;
}

function ExpenseProposal({draft,command,trip,refresh}:{draft:ReturnType<typeof expenseSchema.parse>;command:Command;trip:Trip;refresh:()=>void}){
 const [title,setTitle]=useState(draft.title),[error,setError]=useState('');
 const current=trip.expenses.find(e=>e.id===draft.id);
 const money=(n:number)=>formatCurrency(n,trip.currency);
 const next=structuredClone(draft);
 next.title=title.trim();
 let reason='';
 for(const line of next.lines)for(const split of line.splits){
  if(!split.eventId)continue;
  const event=trip.events.find(e=>e.id===split.eventId);
  if(!event){reason='The linked plan was removed. Re-enter this expense with a new assignment.';continue;}
  split.eventVersion=event.version;split.weights=event.participants;
 }
 let allocations:ReturnType<typeof allocateExpense>=[];
 try{allocations=allocateExpense({...next,splits:next.lines.flatMap(l=>l.splits)},trip.people);}
 catch{reason='Check the participants and totals before re-entering this expense.';}
 const resubmit=async()=>{
  if(!trusted()||!confirm('Replace all saved fields, including other members’ edits, with this proposal using the current participants?'))return;
  try{
   await replaceRefused(command.mutationId,{...command,value:next,expectedVersion:current?.version??0});
   refresh();
  }catch(e){setError(errorText(e,'Could not queue the proposal.'));}
 };
 return <details><summary>Compare and resubmit expense</summary>
  <p>On server · {current?current.title+' '+money(current.total):'New expense'}</p>
  <label>Proposed title<input value={title} onChange={e=>setTitle(e.target.value)}/></label>
  <p>Proposed total · {money(next.total)} using current plan participants</p>
  {trip.families.map(f=>{
   const net=(rows:typeof allocations,payers:typeof next.payers)=>payers.filter(p=>p.familyId===f.id).reduce((n,p)=>n+p.amount,0)-rows.filter(a=>a.familyId===f.id).reduce((n,a)=>n+a.amount,0);
   return <p key={f.id}>{f.name} net · {money(net(current?.allocations??[],current?.payers??[]))} → {money(net(allocations,next.payers))}</p>;
  })}
  {trip.people.map(person=>{
   const share=(rows:typeof allocations)=>rows.filter(a=>a.personId===person.id).reduce((sum,a)=>sum+a.amount,0);
   const before=share(current?.allocations??[]),after=share(allocations);
   return before===after?null:<p key={person.id}>{person.name} share · {money(before)} → {money(after)}</p>;
  })}
  {current&&(['date','category','notes','receiptIds','payers','lines','status','entryCurrency','entryTotal','entryRate'] as const).map(field=>{
   const before=JSON.stringify(current[field],null,2),after=JSON.stringify(next[field],null,2);
   return before===after?null:<details key={field}><summary>Changed {field}</summary>
    <p>On server</p><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{before}</pre>
    <p>Proposed</p><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{after}</pre></details>;
  })}
  {(reason||error)&&<p role="alert">{reason||error}</p>}
  <button type="button" className="text-button" disabled={!!reason||!next.title} onClick={resubmit}>Submit reviewed expense</button>
 </details>;
}
