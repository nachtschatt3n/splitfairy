import type {ExpenseInput} from '../../packages/domain/src/model.js';

// One synthetic trip for the statement tests. The CSV and the balances below were worked out by hand
// from these entries: nothing here calls the code under test.
const families=[{id:'cedar',name:'=Cedar, "North"'},{id:'elm',name:'+Elm'},{id:'fir',name:'-Fir\nand Oak'},{id:'gum',name:'@Gum'}];
const people=families.map(family=>({id:`${family.id}-1`,name:`Guest ${family.id}`,familyId:family.id,weight:1}));

function expense(id:string,title:string,date:string,total:number,payer:string,sharedBy:string[],entry:Partial<ExpenseInput>={}){
 return {id,title,date,category:'other' as const,total,payers:[{familyId:payer,amount:total}],notes:'',receiptIds:[],status:'posted' as const,version:0,
  lines:[{id:`${id}-line`,label:'All of it',amount:total,splits:[{amount:total,eventId:null,mode:'equal' as const,weights:sharedBy.map(family=>({id:`${family}-1`,weight:1})),fixed:[],personFixed:[]}]}],...entry};
}
const all=['cedar','elm','fir','gum'];
export const ledger={
 name:'Coast: "2026"/north',start:'2026-07-01',end:'2026-07-08',foreignRate:.92,families,people,
 expenses:[
  expense('a-villa','Villa, "Sea view"\nsecond line','2026-07-02',10001,'cedar',all),
  // Paid by a family that has no share in it.
  expense('b-boat','+Boat tickets','2026-07-03',3300,'elm',['fir']),
  expense('c-refund','-Deposit back','2026-07-04',-1001,'cedar',all),
  expense('d-void','=Cancelled tour','2026-07-04',99999,'gum',all),
  // 79.50 USD at 0.92 is 73.14 EUR.
  expense('e-dinner','@Harbour dinner','2026-07-05',7314,'gum',['cedar','gum'],{entryCurrency:'USD',entryTotal:7950,entryRate:.92}),
 ],
 voided:'d-void',
 payments:[{id:'f-pay',from:'fir',to:'elm',amount:1500,date:'2026-07-06',version:0}],
};

export const ledgerFile='Coast-2026-north-ledger.csv';
export const ledgerBalances={cedar:3093,elm:-450,fir:-4050,gum:1407} as Record<string,number>;
/** What the balance list says next to each family. */
export const ledgerShown=[['=Cedar, "North"','is owed','€30.93'],['+Elm','owes','€4.50'],['-Fir\nand Oak','owes','€40.50'],['@Gum','is owed','€14.07']];
const cedar='"cedar","\'=Cedar, ""North"""',elm='"elm","\'+Elm"',fir='"fir","\'-Fir\nand Oak"',gum='"gum","\'@Gum"',
 villa='"2026-07-02","expense","Villa, ""Sea view""\nsecond line"',refund='"2026-07-04","expense","\'-Deposit back"',dinner='"2026-07-05","expense","\'@Harbour dinner"';
export const ledgerCsv='\ufeff'+[
 'family_id,family,date,kind,description,paid_cents,allocated_cents,repaid_cents,received_cents,net_cents,currency',
 `${cedar},${villa},10001,2501,0,0,7500,"EUR"`,
 `${cedar},${refund},-1001,-251,0,0,-750,"EUR"`,
 `${cedar},${dinner},0,3657,0,0,-3657,"EUR"`,
 `${elm},${villa},0,2500,0,0,-2500,"EUR"`,
 `${elm},"2026-07-03","expense","'+Boat tickets",3300,0,0,0,3300,"EUR"`,
 `${elm},${refund},0,-250,0,0,250,"EUR"`,
 `${elm},"2026-07-06","repayment","Repayment from -Fir\nand Oak",0,0,0,1500,-1500,"EUR"`,
 `${fir},${villa},0,2500,0,0,-2500,"EUR"`,
 `${fir},"2026-07-03","expense","'+Boat tickets",0,3300,0,0,-3300,"EUR"`,
 `${fir},${refund},0,-250,0,0,250,"EUR"`,
 `${fir},"2026-07-06","repayment","Repayment to +Elm",0,0,1500,0,1500,"EUR"`,
 `${gum},${villa},0,2500,0,0,-2500,"EUR"`,
 `${gum},${refund},0,-250,0,0,250,"EUR"`,
 `${gum},${dinner},7314,3657,0,0,3657,"EUR"`,
 '',
].join('\r\n');

/** Reads the file back the way a spreadsheet does (RFC 4180), so totals come from the download itself. */
export function readCsv(text:string){
 const rows:string[][]=[];let row:string[]=[],cell='',quoted=false;
 const body=text.replace(/^\ufeff/,'');
 for(let i=0;i<body.length;i++){
  const c=body[i];
  if(quoted){if(c!=='"')cell+=c;else if(body[i+1]==='"'){cell+=c;i++;}else quoted=false;}
  else if(c==='"')quoted=true;
  else if(c===','){row.push(cell);cell='';}
  else if(c==='\r'&&body[i+1]==='\n'){row.push(cell);rows.push(row);row=[];cell='';i++;}
  else cell+=c;
 }
 if(quoted||cell||row.length)throw new Error('The file does not end with a complete row');
 return rows;
}
export function csvTotals(text:string){
 const [header,...rows]=readCsv(text),id=header.indexOf('family_id'),net=header.indexOf('net_cents'),totals:Record<string,number>={};
 for(const row of rows){
  if(row.length!==header.length)throw new Error('A row has the wrong number of cells');
  totals[row[id]]=(totals[row[id]]??0)+Number(row[net]);
 }
 return totals;
}
