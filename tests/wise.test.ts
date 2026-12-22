import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {MAX_STATEMENT_BYTES,MAX_STATEMENT_ROWS,STATEMENT_COLUMNS,StatementError,nearTrip,parseStatement,rowKey,suggester,type WiseLink} from '../packages/domain/src/wise.js';
import {freshTrip} from '../apps/server/src/store.js';
import {convertCents,EXTRA_CURRENCIES,type Expense,type Trip} from '../packages/domain/src/model.js';
import {csv,statement,statementRow} from './support/wise-statement.js';

const read=(input:string|Uint8Array)=>parseStatement(typeof input==='string'?new TextEncoder().encode(input):input);
/** The refusal, after checking that it repeats nothing from the file. */
const refusal=(input:string|Uint8Array)=>{
 try{read(input);}
 catch(error){
  expect(error).toBeInstanceOf(StatementError);
  const {reason,line,message}=error as StatementError;
  expect(JSON.stringify([reason,line,message,Object.keys(error as object)])).not.toMatch(/SECRET|CARD-1001|Harbour/);
  return line?`${reason}:${line}`:reason;
 }
 return 'accepted';
};

describe('reading a Wise statement',()=>{
 it('keeps only what matching needs',()=>{
  const {rows,skipped}=read(statement({'Exchange To':'USD','Exchange To Amount':'92.10'}));
  expect(rows).toEqual([{reference:'CARD-1001',date:'2026-10-03',amount:-8400,currency:'EUR',text:'Harbour Grill',other:{amount:-9210,currency:'USD'},known:true,count:1}]);
  expect(skipped).toBe(0);
  expect(JSON.stringify(rows)).not.toMatch(/SECRET|98765|4417|19:42|0\.37/);
  // Money that comes back keeps its sign in both currencies.
  expect(read(statement({'Transaction Type':'CREDIT','Amount':'84.00','Exchange To':'USD','Exchange To Amount':'92.10'})).rows).toMatchObject([{amount:8400,other:{amount:9210,currency:'USD'}}]);
 });
 it('reads a byte order mark, CRLF, quotes, line breaks in cells and columns in another order',()=>{
  const text='Bar "Sol", upstairs\nroom 2';
  const order=[...STATEMENT_COLUMNS].reverse();
  const file=csv([statementRow({'Merchant':text}).reverse(),statementRow({'TransferWise ID':'CARD-1002','Merchant':'','Description':'Tram'}).reverse()],order);
  const {rows}=read('\ufeff'+file.replaceAll('\n','\r\n')+'\r\n');
  expect(rows.map(r=>[r.reference,r.text])).toEqual([['CARD-1001','Bar "Sol", upstairs room 2'],['CARD-1002','Tram']]);
 });
 it('leaves out a shop amount with thousandths and keeps the file',()=>{
  for(const amount of ['25.125','-25.125']){
   const {rows,skipped}=read(statement({'Exchange To':'KWD','Exchange To Amount':amount},{'Exchange To':'USD','Exchange To Amount':'1.234','Transaction Details Type':'CONVERSION'},{'TransferWise ID':'CARD-1002','Exchange To':'USD','Exchange To Amount':'92.10'}));
   expect(rows.map(r=>[r.reference,r.amount,r.other])).toEqual([['CARD-1001',-8400,null],['CARD-1002',-8400,{amount:-9210,currency:'USD'}]]);
   expect(skipped).toBe(1);
  }
  // Only this one form: the charged amount stays strict, and so does everything else in the shop amount.
  expect(refusal(statement({'Amount':'-84.125'}))).toBe('amount:2');
  for(const amount of ['25.1255','25,125','1.025.125','25.125 KWD','25.','1e3'])expect(refusal(statement({'Exchange To':'KWD','Exchange To Amount':amount}))).toBe('amount:2');
  expect(refusal(statement({'Exchange To':'kwd','Exchange To Amount':'25.125'}))).toBe('currency:2');
 });
 it('takes an exchange into the same currency as no shop amount',()=>{
  expect(row({'Exchange To':'EUR','Exchange To Amount':'92.10'}).other).toBeNull();
 });
 it('makes suggestions for the four ways a person pays or is paid',()=>{
  const types=['CARD','TRANSFER','DIRECT_DEBIT','DEPOSIT'];
  expect(types.map(type=>row({'Transaction Details Type':type}).known)).toEqual([true,true,true,true]);
 });
 it('reads amounts exactly',()=>{
  const {rows}=read(statement(...['-0.01','-0.1','-1234567.89','-8.29','-70'].map((amount,i)=>({'TransferWise ID':`CARD-${i}`,'Amount':amount}))));
  expect(rows.map(r=>r.amount)).toEqual([-1,-10,-123456789,-829,-7000]);
 });
 it('counts the user’s own money without listing it',()=>{
  const own=['CONVERSION','MONEY_ADDED','INCOMING_CROSS_BALANCE','OUTGOING_CROSS_BALANCE','BALANCE_INTEREST','BALANCE_ADJUSTMENT','ACCRUAL_CHARGE','INVESTMENT_TRADE','INVESTMENT_TRADE_ORDER','CARD_CASHBACK','CARD_ORDER','CARD_ORDER_CHECKOUT'];
  const {rows,skipped}=read(statement(...own.map(type=>({'Transaction Details Type':type})),{'Amount':'0.00'},{'TransferWise ID':'X-1','Transaction Details Type':'SOMETHING_NEW'}));
  expect(skipped).toBe(own.length+1);
  expect(rows).toMatchObject([{reference:'X-1',known:false}]);
 });
 it('folds rows equal in all four values and keeps bookings under one reference apart',()=>{
  const {rows}=read(statement({},{'Amount':'-4.00'},{},{'Date':'04-10-2026'}));
  expect(rows.map(r=>[r.date,r.amount,r.count])).toEqual([['2026-10-03',-8400,2],['2026-10-03',-400,1],['2026-10-04',-8400,1]]);
 });
 it('strips characters that could disguise an amount or a name',()=>{
  expect(read(statement({'Merchant':'Grill\u202e00.48-\u0007\u2066 x'+'y'.repeat(500)})).rows[0].text).toMatch(/^Grill 00\.48- xy{100,}$/);
  expect(read(statement({'Merchant':'y'.repeat(500)})).rows[0].text).toHaveLength(160);
 });
});

describe('files that are refused',()=>{
 const without=(name:string)=>STATEMENT_COLUMNS.filter(c=>c!==name);
 const german=['TransferWise ID','Datum','Datum und Uhrzeit','Betrag','Währung','Beschreibung','Zahlungsreferenz','Laufender Saldo',...STATEMENT_COLUMNS.slice(8)];
 it.each([
  ['nothing','','empty'],
  ['only a header',csv([]),'empty'],
  ['a PDF','%PDF-1.7\nSECRET','pdf'],
  ['an Excel file','PK\u0003\u0004\u0014\u0000[Content_Types].xml','excel'],
  ['a ZIP','PK\u0003\u0004\u0014\u0000statement.csv','zip'],
  ['the Transactions export','ID,Status,Direction,Created on,Finished on,Source fee amount\nCARD-1001,COMPLETED,OUT,x,y,0\n','columns'],
  ['a German header',csv([statementRow()],german),'columns'],
  ['a semicolon file',statement({}).replaceAll(',',';'),'columns'],
  ['a missing column',csv([statementRow().slice(1)],STATEMENT_COLUMNS.slice(1)),'columns'],
  ['an extra column',csv([[...statementRow(),'']],[...STATEMENT_COLUMNS,'Extra']),'columns'],
  ['a repeated column',csv([statementRow()],[...without('Note'),'Merchant']),'columns'],
  ['column names in lower case',csv([statementRow()],STATEMENT_COLUMNS.map(c=>c.toLowerCase())),'columns'],
  ['a short row',csv([statementRow(),statementRow().slice(1)]),'cells:3'],
  ['a long row',csv([[...statementRow(),'SECRET']]),'cells:2'],
  ['an empty line in the middle',statement({}).trimEnd()+'\n\n'+statementRow().join(','),'cells:3'],
  ['an open quote',statement({}).trimEnd()+'\n"SECRET,','quote:3'],
  ['text after a quote',statement({}).trimEnd()+'\n"SECRET"x,','quote:3'],
  ['a quote inside a cell',statement({}).trimEnd()+'\nSEC"RET,','quote:3'],
  ['a comma amount',statement({'Amount':'-84,00'}),'amount:2'],
  ['a thousands separator',statement({'Amount':'-1,084.00'}),'amount:2'],
  ['31 February',statement({},{'Date':'31-02-2026'}),'date:3'],
  ['an ISO date',statement({'Date':'2026-10-03'}),'date:2'],
  ['a dotted date',statement({'Date':'03.10.2026'}),'date:2'],
  ['a small currency code',statement({'Currency':'eur'}),'currency:2'],
  ['a currency symbol',statement({'Exchange To':'€','Exchange To Amount':'1'}),'currency:2'],
  ['a comma in the exchanged amount',statement({'Exchange To':'USD','Exchange To Amount':'92,10'}),'amount:2'],
  ['no ID',statement({'TransferWise ID':''}),'reference:2'],
  ['a formula as ID',statement({'TransferWise ID':'=SECRET()'}),'reference:2'],
  ['a long ID',statement({'TransferWise ID':'A'.repeat(65)}),'reference:2'],
  ['an unknown direction',statement({'Transaction Type':'SECRET'}),'direction:2'],
  ['a sign against the direction',statement({'Amount':'84.00'}),'direction:2'],
  ['a refund marked as a payment',statement({'Transaction Type':'CREDIT'}),'direction:2'],
  ['a fee row',statement({},{'TransferWise ID':'FEE-CARD-1001'}),'fees:3'],
  ['a fee row in small letters',statement({},{'TransferWise ID':'fee-card-1001'}),'fees:3'],
  ['an older fee row',statement({'Description':'Wise Charges for: SECRET','Merchant':''}),'fees:2'],
  ['a NUL byte',statement({'Merchant':'a\u0000b'}),'text'],
 ])('%s',(_name,file,reason)=>{expect(refusal(file)).toBe(reason);});
 it('accepts exactly the columns the release record lists',()=>{
  const list=/## What the parser accepts[\s\S]*?```text\n([\s\S]*?)\n```/.exec(readFileSync('docs/releases/v0.23.0/acceptance.md','utf8'))![1];
  expect(list.split('\n')).toEqual([...STATEMENT_COLUMNS]);
 });
 it('says what is wrong with the header, in our own words only',()=>{
  const header=(names:readonly string[])=>{try{read(csv([statementRow()],names));}catch(error){const {reason,header:wrong}=error as StatementError;expect(reason).toBe('columns');return wrong;}return 'accepted';};
  const renamed=(from:string,to:string)=>STATEMENT_COLUMNS.map(name=>name===from?to:name);
  expect(header(STATEMENT_COLUMNS)).toBe('accepted');
  // Every single column is needed, also one that is not read: without it the others may mean something else.
  for(const name of STATEMENT_COLUMNS)expect(header(renamed(name,'SECRET'))).toEqual({missing:[name],repeated:[],unknown:1});
  for(const near of ['amount','Amount ',' Amount','Amounts','Amount (EUR)','Betrag'])expect(header(renamed('Amount',near))).toEqual({missing:['Amount'],repeated:[],unknown:1});
  expect(header(without('Note'))).toEqual({missing:['Note'],repeated:[],unknown:0});
  expect(header([...STATEMENT_COLUMNS,'SECRET','SECRET'])).toEqual({missing:[],repeated:[],unknown:2});
  expect(header([...without('Note'),'Merchant'])).toEqual({missing:['Note'],repeated:['Merchant'],unknown:0});
  expect(header([...STATEMENT_COLUMNS,'Amount'])).toEqual({missing:[],repeated:['Amount'],unknown:0});
  expect(header(german)).toEqual({missing:STATEMENT_COLUMNS.slice(1,8),repeated:[],unknown:7});
  expect(header(['SECRET'])).toEqual({missing:[...STATEMENT_COLUMNS],repeated:[],unknown:1});
  // Far too wide to be a statement: nothing is said about columns that were not looked at.
  expect(header([...Array(100).fill('SECRET'),...STATEMENT_COLUMNS])).toBeUndefined();
 });
 it.each(['1e3','NaN','Infinity','0x10','+84.00','-84.001','--84','-','.5',' -84.00','-٨٤','99999999999.99'])('the amount %s',amount=>{
  expect(refusal(statement({'Amount':amount}))).toBe('amount:2');
 });
 it('counts lines, not rows, so the line can be found in an editor',()=>{
  expect(refusal(statement({'Merchant':'two\nlines'},{'Date':'SECRET'}))).toBe('date:4');
 });
 it('text that is not UTF-8',()=>{
  expect(refusal(Uint8Array.from([0xff,0xfe,0x41,0x00]))).toBe('text');
  expect(refusal(Buffer.from(statement({'Merchant':'Café'}),'latin1'))).toBe('text');
 });
 it('files over the limits, quickly',()=>{
  expect(refusal(new Uint8Array(MAX_STATEMENT_BYTES+1))).toBe('size');
  const line=statementRow().join(',')+'\n';
  expect(refusal(csv([])+line.repeat(MAX_STATEMENT_ROWS+1).slice(0,MAX_STATEMENT_BYTES))).toMatch(/^(size|rows|cells:)/);
  const small=STATEMENT_COLUMNS.map(c=>({'TransferWise ID':'A','Date':'03-10-2026','Amount':'1','Currency':'EUR','Transaction Type':'CREDIT'} as Record<string,string>)[c]??'').join(',')+'\n';
  expect(read(csv([])+small.repeat(MAX_STATEMENT_ROWS)).rows).toMatchObject([{count:MAX_STATEMENT_ROWS}]);
  expect(refusal(csv([])+small.repeat(MAX_STATEMENT_ROWS+1))).toBe('rows');
  const start=performance.now();
  for(const bomb of [',','"','\n','a,','""'])refusal(csv([])+bomb.repeat(Math.floor(4_900_000/bomb.length)));
  expect(performance.now()-start).toBeLessThan(5_000);
 });
 it('long runs of line breaks, quickly, wherever they are',()=>{
  // The short run comes first: time that grows with the square of the length fails here and does not hang on the long one.
  for(const [breaks,limit] of [[200_000,1_000],[4_900_000,5_000]])for(const nl of ['\n','\r\n']){
   const run=nl.repeat(breaks/nl.length),start=performance.now();
   expect(refusal(run+'x')).toBe('columns');
   expect(read(statement({'Merchant':`a${run}b`})).rows[0].text).toBe('a b');
   expect(read(statement({})+run).rows).toHaveLength(1);
   expect(performance.now()-start).toBeLessThan(limit);
  }
 },30_000);
});

const expense=(id:string,over:Partial<Expense>={}):Expense=>({id,title:id,date:'2026-10-03',category:'food',total:8400,payers:[{familyId:'cedar',amount:8400}],lines:[],notes:'',receiptIds:[],status:'posted',version:1,allocations:[],authorId:'u',...over});
const trip=(expenses:Expense[]):Trip=>({...freshTrip('trip','Coast','2026-10-01','2026-10-08'),currency:'EUR',expenses,
 families:[{id:'cedar',name:'Cedar',version:1},{id:'elm',name:'Elm',version:1}],people:[{id:'alex',name:'Alex',familyId:'cedar',weight:1,email:'alex@example.invalid',version:1}]});
const row=(cells={})=>read(statement(cells)).rows[0];
const suggested=(expenses:Expense[],cells={},links:WiseLink[]=[],email='alex@example.invalid')=>suggester(trip(expenses),email,links)(row(cells)).map(e=>e.id);

describe('suggesting an expense',()=>{
 it('needs the same amount, currency and direction',()=>{
  expect(suggested([expense('dinner')])).toEqual(['dinner']);
  expect(suggested([expense('cent',{total:8401,payers:[{familyId:'cedar',amount:8401}]})])).toEqual([]);
  expect(suggested([expense('dinner')],{'Currency':'USD'})).toEqual([]);
  expect(suggested([expense('refund',{total:-8400,payers:[{familyId:'cedar',amount:-8400}]})])).toEqual([]);
  expect(suggested([expense('refund',{total:-8400,payers:[{familyId:'cedar',amount:-8400}]})],{'Amount':'84.00','Transaction Type':'CREDIT'})).toEqual(['refund']);
 });
 it('allows five days, closest first',()=>{
  expect(suggested([expense('far',{date:'2026-10-08'}),expense('near',{date:'2026-10-02'}),expense('late',{date:'2026-10-09'})])).toEqual(['near','far']);
 });
 it('compares the shop amount, the entered amount and the part the own family paid',()=>{
  const cells={'Exchange To':'USD','Exchange To Amount':'92.10'};
  expect(suggested([expense('entered',{total:8473,payers:[{familyId:'cedar',amount:8473}],entryCurrency:'USD',entryTotal:9210,entryRate:.92})],cells)).toEqual(['entered']);
  expect(suggested([expense('shared',{total:20000,payers:[{familyId:'cedar',amount:8400},{familyId:'elm',amount:11600}]})])).toEqual(['shared']);
  expect(suggested([expense('theirs',{total:20000,payers:[{familyId:'elm',amount:8400},{familyId:'cedar',amount:11600}]})])).toEqual([]);
 });
 it('leaves out other families’ expenses once it knows the own family',()=>{
  const theirs=expense('theirs',{payers:[{familyId:'elm',amount:8400}]});
  expect(suggested([theirs])).toEqual([]);
  expect(suggested([theirs],{},[],'someone@example.invalid')).toEqual(['theirs']);
 });
 it('adds up what all families of the user paid',()=>{
  const both=trip([expense('both',{total:20000,payers:[{familyId:'cedar',amount:5000},{familyId:'elm',amount:3400},{familyId:'oak',amount:11600}]})]);
  both.families.push({id:'oak',name:'Oak',version:1});both.people.push({...both.people[0],id:'child',familyId:'elm'});
  expect(suggester(both,'alex@example.invalid',[])(row()).map(e=>e.id)).toEqual(['both']);
 });
 it('knows the user whatever the case of the address',()=>{
  const shared=()=>trip([expense('shared',{total:20000,payers:[{familyId:'cedar',amount:8400},{familyId:'elm',amount:11600}]})]);
  const typed=shared();typed.people[0].email='Alex@Example.invalid';
  expect(suggester(typed,'alex@example.invalid',[])(row()).map(e=>e.id)).toEqual(['shared']);
  expect(suggester(shared(),'ALEX@example.invalid',[])(row()).map(e=>e.id)).toEqual(['shared']);
 });
 it.each(EXTRA_CURRENCIES)('finds what was paid in %s, and converts nothing itself',currency=>{
  const total=convertCents(10250,.8),dinner=expense('dinner',{total,payers:[{familyId:'cedar',amount:total}],paid:{currency,total:10250,rate:.8}});
  expect(suggested([dinner],{'Amount':'-102.50','Currency':currency})).toEqual(['dinner']);
  // Charged in euros, with the amount in the shop's currency beside it.
  expect(suggested([dinner],{'Amount':'-83.11','Exchange To':currency,'Exchange To Amount':'102.50'})).toEqual(['dinner']);
  // The ledger total still counts, and nothing near it or in another currency does.
  expect(suggested([dinner],{'Amount':'-82.00'})).toEqual(['dinner']);
  for(const cells of [{'Amount':'-102.50'},{'Amount':'-102.51','Currency':currency},{'Amount':'-82.00','Currency':currency},{'Amount':'-102.50','Currency':'USD'},{'Amount':'102.50','Currency':currency,'Transaction Type':'CREDIT'}])expect(suggested([dinner],cells)).toEqual([]);
 });
 it('tells the worked pounds from euros and francs',()=>{
  const dinner=expense('dinner',{total:11993,payers:[{familyId:'cedar',amount:11993}],paid:{currency:'GBP',total:10250,rate:1.17}});
  expect(['GBP','EUR','CHF'].map(c=>suggested([dinner],{'Amount':'-102.50','Currency':c}))).toEqual([['dinner'],[],[]]);
  expect(suggested([dinner],{'Amount':'-119.93'})).toEqual(['dinner']);
  // A rate the trip has or changes plays no part.
  const priced:Trip={...trip([dinner]),rates:{GBP:1.2}};
  expect(suggester(priced,'alex@example.invalid',[])(row({'Amount':'-123.00'}))).toEqual([]);
 });
 it('compares in the currency of the trip',()=>{
  const usd:Trip={...trip([expense('dinner')]),currency:'USD'},find=suggester(usd,'alex@example.invalid',[]);
  expect(find(row({'Currency':'USD'})).map(e=>e.id)).toEqual(['dinner']);
  expect(find(row())).toEqual([]);
  expect(find(row({'Amount':'-77.10','Exchange To':'USD','Exchange To Amount':'84.00'})).map(e=>e.id)).toEqual(['dinner']);
 });
 it('leaves out void and already linked expenses and unknown types',()=>{
  const link:WiseLink={id:'l',tripId:'trip',expenseId:'dinner',reference:'CARD-9',date:'2026-10-03',amount:-8400,currency:'EUR'};
  expect(suggested([expense('dinner',{status:'void'})])).toEqual([]);
  expect(suggested([expense('dinner'),expense('lunch')],{},[link])).toEqual(['lunch']);
  expect(suggested([expense('dinner')],{},[{...link,tripId:'other'}])).toEqual(['dinner']);
  expect(suggested([expense('dinner')],{'Transaction Details Type':'SOMETHING_NEW'})).toEqual([]);
 });
 it('opens on two weeks around the trip',()=>{
  const near=(date:string)=>nearTrip(trip([]),{date});
  expect(['2026-09-16','2026-09-17','2026-10-22','2026-10-23'].map(near)).toEqual([false,true,true,false]);
 });
 it('identifies a transaction by all four values',()=>{
  const base=row();
  expect(new Set([base,row({'Date':'04-10-2026'}),row({'Amount':'-84.01'}),row({'Currency':'USD'}),row({'TransferWise ID':'CARD-2'})].map(rowKey)).size).toBe(5);
  expect(rowKey(row({'Merchant':'renamed'}))).toBe(rowKey(base));
 });
});
