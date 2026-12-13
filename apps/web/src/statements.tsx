import {t} from './i18n.js';
import {useMemo,useState} from 'react';
import {createPortal} from 'react-dom';
import {Download,Printer} from 'lucide-react';
import {balances} from '../../../packages/domain/src/accounting.js';
import type {Currency,Trip} from '../../../packages/domain/src/model.js';
import {Button,fmt} from './common.js';
import {formatCurrency} from './currency.js';

type StatementRow={
 id:string;date:string;kind:'expense'|'repayment';description:string;counterparty?:string;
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
  from.rows.push({...entry,counterparty:to.name,description:`Repayment to ${to.name}`,repaid:payment.amount,received:0,net:payment.amount});
  to.rows.push({...entry,counterparty:from.name,description:`Repayment from ${from.name}`,repaid:0,received:payment.amount,net:-payment.amount});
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
 const amount=(value:number)=>formatCurrency(value,trip.currency);
 return createPortal(<article className="family-statement-print">
  <style>{`
   @media screen{.family-statement-print{display:none}}
   @media print{
    body:has(> .family-statement-print) > :not(.family-statement-print){display:none!important}
    .family-statement-print{color:#000;background:#fff;font-size:10pt}
    .family-statement-print table{width:100%;border-collapse:collapse}
    .family-statement-print th,.family-statement-print td{padding:0.35em;border-bottom:1px solid #999;text-align:right}
    .family-statement-print :is(th,td):nth-child(-n+2){text-align:left}
    .family-statement-print tr{break-inside:avoid}
   }
  `}</style>
  <h1>{statement.name} {t('· Family statement')}</h1>
  <p>{trip.name} · {fmt(trip.start)} – {fmt(trip.end)} · {trip.currency??'EUR'}</p>
  <p><strong>{statement.balance>0?t('Is owed'):statement.balance<0?t('Owes'):t('Settled')} {amount(Math.abs(statement.balance))}</strong></p>
  {statement.rows.length?<table>
   <thead><tr><th scope="col">{t('Date')}</th><th scope="col">{t('Entry')}</th><th scope="col">{t('Paid')}</th><th scope="col">{t('Share')}</th><th scope="col">{t('Repaid')}</th><th scope="col">{t('Received')}</th><th scope="col">{t('Net')}</th></tr></thead>
   <tbody>{statement.rows.map(row=><tr key={row.id}><td>{fmt(row.date)}</td><td>{row.kind==='repayment'&&row.counterparty!==undefined?t(row.repaid?'Repayment to {family}':'Repayment from {family}',{family:row.counterparty}):row.description}</td><td>{amount(row.paid)}</td><td>{amount(row.allocated)}</td><td>{amount(row.repaid)}</td><td>{amount(row.received)}</td><td>{amount(row.net)}</td></tr>)}</tbody>
  </table>:<p>{t('No expenses or repayments for this family.')}</p>}
 </article>,document.body);
}

export function Statements({trip}:{trip:Trip}){
 const [familyId,setFamilyId]=useState('');
 const statements=useMemo(()=>{
  try{return buildStatements(trip);}catch{return null;}
 },[trip]);
 if(!statements)return <p className="helper" role="status">{t('Statements are unavailable until the ledger can be reconciled.')}</p>;
 const selected=statements.find(statement=>statement.id===familyId)??statements[0];
 if(!selected)return null;
 return <section className="card narrow-card" aria-label={t('Financial reports')}>
  <div className="card-head"><h2>{t('Financial reports')}</h2></div>
  <div className="form-stack">
   <Button kind="secondary" disabled={!statements.some(statement=>statement.rows.length)} onClick={()=>downloadCsv(trip,statements)}><Download size={17}/> {t('Download trip ledger CSV')}</Button>
   <label>{t('Family statement')}<select value={selected.id} onChange={event=>setFamilyId(event.target.value)}>{statements.map(statement=><option key={statement.id} value={statement.id}>{statement.name}</option>)}</select></label>
   <Button kind="secondary" onClick={()=>window.print()}><Printer size={17}/> {t('Print family statement')}</Button>
  </div>
  <PrintableStatement trip={trip} statement={selected}/>
 </section>;
}
