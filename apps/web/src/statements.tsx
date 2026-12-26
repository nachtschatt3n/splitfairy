import {useMemo,useState} from 'react';
import {createPortal} from 'react-dom';
import {Download,Printer} from 'lucide-react';
import {balances} from '../../../packages/domain/src/accounting.js';
import type {Currency,Trip} from '../../../packages/domain/src/model.js';
import {Button,fmt} from './common.js';
import {countFunction} from './counting.js';
import {formatCurrency} from './currency.js';
import {t as common} from './i18n/common.js';
import {t} from './i18n/statements.js';

type StatementRow={
 /** `description` is for the CSV, which is the same in every language; a repayment also has the other family, to be shown. */
 id:string;date:string;kind:'expense'|'repayment';description:string;to?:string;from?:string;
 paid:number;allocated:number;repaid:number;received:number;net:number;
};
type FamilyStatement={id:string;name:string;balance:number;rows:StatementRow[]};

export function buildStatements(trip:Trip):FamilyStatement[]{
 const posted=trip.expenses.filter(expense=>expense.status==='posted');
 const totals=balances(trip.families.map(family=>family.id),posted,trip.payments);
 const statements=new Map(trip.families.map(family=>[family.id,{
  id:family.id,name:family.name,balance:totals[family.id],rows:[] as StatementRow[],
 }]));
 for(const expense of posted){
  const amounts=new Map<string,{paid:number;allocated:number}>();
  for(const payer of expense.payers){
   const entry=amounts.get(payer.familyId)??{paid:0,allocated:0};
   entry.paid+=payer.amount;
   amounts.set(payer.familyId,entry);
  }
  for(const allocation of expense.allocations){
   const entry=amounts.get(allocation.familyId)??{paid:0,allocated:0};
   entry.allocated+=allocation.amount;
   amounts.set(allocation.familyId,entry);
  }
  for(const [familyId,{paid,allocated}] of amounts){
   statements.get(familyId)!.rows.push({id:`expense-${expense.id}`,date:expense.date,kind:'expense',description:expense.title,
    paid,allocated,repaid:0,received:0,net:paid-allocated});
  }
 }
 for(const payment of trip.payments){
  const from=statements.get(payment.from)!,to=statements.get(payment.to)!;
  const entry={id:`repayment-${payment.id}`,date:payment.date,kind:'repayment' as const,paid:0,allocated:0};
  from.rows.push({...entry,description:`Repayment to ${to.name}`,to:to.name,repaid:payment.amount,received:0,net:payment.amount});// i18n-ignore: the CSV is always English
  to.rows.push({...entry,description:`Repayment from ${from.name}`,from:from.name,repaid:0,received:payment.amount,net:-payment.amount});// i18n-ignore: the CSV is always English
 }
 for(const statement of statements.values())statement.rows.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
 return [...statements.values()];
}

function csvCell(value:string|number){
 if(typeof value==='number')return String(value);
 const safe=/^\s*[=+\-@]|^[\t\r\n]/.test(value)?`'${value}`:value;
 return `"${safe.replaceAll('"','""')}"`;
}

export function statementCsv(statements:FamilyStatement[],currency:Currency|undefined){
 const header='family_id,family,date,kind,description,paid_cents,allocated_cents,repaid_cents,received_cents,net_cents,currency';
 const rows=statements.flatMap(statement=>statement.rows.map(row=>[
  statement.id,statement.name,row.date,row.kind,row.description,row.paid,row.allocated,row.repaid,row.received,row.net,currency??'EUR',
 ].map(csvCell).join(',')));
 return [header,...rows,''].join('\r\n');
}

function downloadCsv(trip:Trip,statements:FamilyStatement[]){
 const url=URL.createObjectURL(new Blob(['\ufeff',statementCsv(statements,trip.currency)],{type:'text/csv;charset=utf-8'}));
 const link=document.createElement('a');
 link.href=url;
 link.download=`${trip.name.replace(/[^\p{L}\p{N}-]+/gu,'-').replace(/^-|-$/g,'')||'trip'}-ledger.csv`;
 document.body.append(link);
 link.click();
 link.remove();
 window.setTimeout(()=>URL.revokeObjectURL(url),30_000);
}

function PrintableStatement({trip,statement}:{trip:Trip;statement:FamilyStatement}){
 const amount=(value:number)=>formatCurrency(value,trip.currency),{balance}=statement,open=amount(Math.abs(balance));
 return createPortal(<article className="family-statement-print">
  <style>{`
   @media screen{.family-statement-print{display:none}}
   @media print{
    body:has(> .family-statement-print) > :not(.family-statement-print){display:none!important}
    .family-statement-print{color:#000;background:#fff;font-size:10pt}
    .family-statement-print table{width:100%;border-collapse:collapse}
    .family-statement-print th,.family-statement-print td{padding:0.35em;border-bottom:1px solid #999;text-align:right}
    .family-statement-print :is(th,td):nth-child(-n+2){text-align:left}
    .family-statement-print :is(h1,p,td:nth-child(2)){overflow-wrap:anywhere}
    .family-statement-print td:not(:nth-child(2)){white-space:nowrap}
    .family-statement-print tr{break-inside:avoid}
   }
  `}</style>
  <h1>{t.title(statement.name)}</h1>
  <p><bdi data-private="">{trip.name}</bdi> · {fmt(trip.start)} – {fmt(trip.end)} · {trip.currency??'EUR'}</p>
  <p><strong>{balance>0?t.isOwed(open):balance<0?t.owes(open):t.settled(open)}</strong></p>
  {statement.rows.length?<table>
   <thead><tr><th scope="col">{common.date}</th>{Object.entries(t.columns).map(([key,label])=><th scope="col" key={key}>{label}</th>)}</tr></thead>
   <tbody>{statement.rows.map(row=><tr key={row.id}><td>{fmt(row.date)}</td><td>{row.to!==undefined?t.repaymentTo(row.to):row.from!==undefined?t.repaymentFrom(row.from):row.description}</td><td>{amount(row.paid)}</td><td>{amount(row.allocated)}</td><td>{amount(row.repaid)}</td><td>{amount(row.received)}</td><td>{amount(row.net)}</td></tr>)}</tbody>
  </table>:<p>{t.none}</p>}
 </article>,document.body);
}

export function Statements({trip}:{trip:Trip}){
 const [familyId,setFamilyId]=useState('');
 const statements=useMemo(()=>{
  try{return buildStatements(trip);}catch{return null;}
 },[trip]);
 if(!statements)return <p className="helper" role="status">{t.unavailable}</p>;
 const selected=statements.find(statement=>statement.id===familyId)??statements[0];
 if(!selected)return null;
 return <section className="card narrow-card" aria-label={t.reports}>
  <div className="card-head"><h2>{t.reports}</h2></div>
  <div className="form-stack">
   <Button kind="secondary" disabled={!statements.some(statement=>statement.rows.length)} onClick={()=>{downloadCsv(trip,statements);countFunction('statementExported');}}><Download size={17}/> {t.download}</Button>
   <label>{t.family}<select value={selected.id} onChange={event=>setFamilyId(event.target.value)}>{statements.map(statement=><option key={statement.id} value={statement.id}>{statement.name}</option>)}</select></label>
   <Button kind="secondary" onClick={()=>{window.print();countFunction('statementPrinted');}}><Printer size={17}/> {t.print}</Button>
  </div>
  <PrintableStatement trip={trip} statement={selected}/>
 </section>;
}
