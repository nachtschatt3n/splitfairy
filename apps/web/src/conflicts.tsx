import {t as tr} from './i18n.js';
import {useState} from 'react';
import {allocateExpense} from '../../../packages/domain/src/accounting.js';
import {expenseSchema,type Command,type Trip} from '../../../packages/domain/src/model.js';
import {localDb,trusted} from './offline.js';
import {formatCurrency} from './currency.js';

export function ReviewExpense({command,trip,refresh}:{command:Command;trip:Trip;refresh:()=>void}){
 const parsed=expenseSchema.safeParse(command.value);
 if(command.entity!=='expense'||command.action!=='save'||!parsed.success||parsed.data.status!=='posted')return null;
 const draft=parsed.data;
 const current=trip.expenses.find(e=>e.id===draft.id);
 if((command.expectedVersion>0&&!current)||current?.status==='void'||(!command.expectedVersion&&current))return <p>{tr("Check the server record before re-entering this expense.")}</p>;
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
  if(!event){reason=tr("The linked plan was removed. Re-enter this expense with a new assignment.");continue;}
  split.eventVersion=event.version;split.weights=event.participants;
 }
 let allocations:ReturnType<typeof allocateExpense>=[];
 try{allocations=allocateExpense({...next,splits:next.lines.flatMap(l=>l.splits)},trip.people);}
 catch{reason=tr("Check the participants and totals before re-entering this expense.");}
 const resubmit=async()=>{
  if(!trusted()||!confirm(tr("Replace all saved fields, including other members’ edits, with this proposal using the current participants?")))return;
  const db=localDb;
  try{
   await db.transaction('rw',db.outbox,async()=>{
    const old=await db.outbox.get(command.mutationId);
    if(!old||old.state==='pending')throw new Error(tr("Already handled. Refresh to see the latest change."));
    const mutationId=crypto.randomUUID();
    await db.outbox.add({...old,id:mutationId,state:'pending',error:undefined,command:{...command,mutationId,value:next,expectedVersion:current?.version??0}});
    await db.outbox.delete(old.id);
   });
   refresh();
  }catch(e){setError(e instanceof Error?e.message:tr("Could not queue the proposal."));}
 };
 return <details><summary>{tr("Compare and resubmit expense")}</summary>
  <p>{tr("On server ·")} {current?current.title+' '+money(current.total):tr("New expense")}</p>
  <label>{tr("Proposed title")}<input value={title} onChange={e=>setTitle(e.target.value)}/></label>
  <p>{tr("Proposed total ·")} {money(next.total)} {tr("using current plan participants")}</p>
  {trip.families.map(f=>{
   const net=(rows:typeof allocations,payers:typeof next.payers)=>payers.filter(p=>p.familyId===f.id).reduce((n,p)=>n+p.amount,0)-rows.filter(a=>a.familyId===f.id).reduce((n,a)=>n+a.amount,0);
   return <p key={f.id}>{f.name} {tr("net ·")} {money(net(current?.allocations??[],current?.payers??[]))} → {money(net(allocations,next.payers))}</p>;
  })}
  {trip.people.map(person=>{
   const share=(rows:typeof allocations)=>rows.filter(a=>a.personId===person.id).reduce((sum,a)=>sum+a.amount,0);
   const before=share(current?.allocations??[]),after=share(allocations);
   return before===after?null:<p key={person.id}>{person.name} {tr("share ·")} {money(before)} → {money(after)}</p>;
  })}
  {current&&(['date','category','notes','receiptIds','payers','lines','status'] as const).map(field=>{
   const before=JSON.stringify(current[field],null,2),after=JSON.stringify(next[field],null,2);
   return before===after?null:<details key={field}><summary>{tr("Changed")} {field}</summary>
    <p>{tr("On server")}</p><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{before}</pre>
    <p>{tr("Proposed")}</p><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{after}</pre></details>;
  })}
  {(reason||error)&&<p role="alert">{reason||error}</p>}
  <button type="button" className="text-button" disabled={!!reason||!next.title} onClick={resubmit}>{tr("Submit reviewed expense")}</button>
 </details>;
}
