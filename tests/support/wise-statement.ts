import {STATEMENT_COLUMNS} from '../../packages/domain/src/wise.js';

type Cells=Partial<Record<typeof STATEMENT_COLUMNS[number],string>>;
/** An invented card payment. Every private column carries a marker, so a test can prove it was dropped. */
export const statementRow=(cells:Cells={}):string[]=>{
 const row:Cells={'TransferWise ID':'CARD-1001','Date':'03-10-2026','Date Time':'03-10-2026 19:42:11.000','Amount':'-84.00','Currency':'EUR',
  'Description':'Card transaction issued by SECRET-DESCRIPTION','Payment Reference':'SECRET-REFERENCE','Running Balance':'98765.43','Payer Name':'SECRET-PAYER',
  'Payee Name':'SECRET-PAYEE','Payee Account Number':'SECRET-ACCOUNT','Merchant':'Harbour Grill','Card Last Four Digits':'4417','Card Holder Full Name':'SECRET-HOLDER',
  'Note':'SECRET-NOTE','Total fees':'0.37','Transaction Type':'DEBIT','Transaction Details Type':'CARD',...cells};
 return STATEMENT_COLUMNS.map(name=>row[name]??'');
};
const cell=(value:string)=>/[",\r\n]/.test(value)?`"${value.replaceAll('"','""')}"`:value;
export const csv=(rows:string[][],header:readonly string[]=STATEMENT_COLUMNS)=>[header,...rows].map(row=>row.map(cell).join(',')).join('\n')+'\n';
export const statement=(...rows:Cells[])=>csv(rows.map(statementRow));
