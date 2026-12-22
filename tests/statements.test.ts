import {describe,expect,it} from 'vitest';
import type {Trip} from '../packages/domain/src/model.js';
import {buildStatements,statementCsv} from '../apps/web/src/statements.js';
import {csvTotals,readCsv} from './support/statement-ledger.js';

const trip:Trip={
 id:'trip',name:'Coastal visit',start:'2026-10-01',end:'2026-10-06',version:1,archived:false,currency:'USD',
 families:[{id:'cedar',name:'Cedar',version:1},{id:'elm',name:'Elm',version:1}],
 people:[],events:[],shopping:[],receipts:[],activity:[],
 expenses:[
  {id:'stay',title:'=Cabin, "north"',date:'2026-10-01',category:'stay',total:10005,
   payers:[{familyId:'cedar',amount:7500},{familyId:'elm',amount:2505}],
   allocations:[{familyId:'cedar',personId:null,amount:5003},{familyId:'elm',personId:null,amount:5002}],
   lines:[],receiptIds:[],notes:'',status:'posted',authorId:'user',version:1},
  {id:'refund',title:'Refund',date:'2026-10-02',category:'stay',total:-1001,
   payers:[{familyId:'cedar',amount:-1001}],allocations:[{familyId:'cedar',personId:null,amount:-501},{familyId:'elm',personId:null,amount:-500}],
   lines:[],receiptIds:[],notes:'',status:'posted',authorId:'user',version:1},
  {id:'draft',title:'Still in review',date:'2026-10-03',category:'food',total:3200,
   payers:[],allocations:[],lines:[],receiptIds:[],notes:'',status:'draft',authorId:'user',version:1},
 ],
 payments:[{id:'payment',from:'elm',to:'cedar',amount:1996,date:'2026-10-03',authorId:'user',version:1}],
};

describe('family statements',()=>{
 it('reconciles multiple payers, signed refunds and repayment directions from saved allocations',()=>{
  const [cedar,elm]=buildStatements(trip);
  expect(cedar.rows.map(row=>row.net)).toEqual([2497,-500,-1996]);
  expect(elm.rows.map(row=>row.net)).toEqual([-2497,500,1996]);
  expect([cedar.balance,elm.balance]).toEqual([1,-1]);
  expect(cedar.rows[2]).toMatchObject({received:1996,repaid:0,description:'Repayment from Elm'});
  expect(elm.rows[2]).toMatchObject({received:0,repaid:1996,description:'Repayment to Cedar'});
 });

 it('gives every family rows that add up to its balance',()=>{
  const statements=buildStatements(trip);
  expect(csvTotals(statementCsv(statements,'USD'))).toEqual({cedar:1,elm:-1});
 });

 it('exports exact cents, identifies the currency and neutralizes spreadsheet formulas',()=>{
  const csv=statementCsv(buildStatements(trip),'USD');
  expect(csv).toContain('"\'=Cabin, ""north""",7500,5003,0,0,2497,"USD"');
  expect(csv).toContain('"Refund",-1001,-501,0,0,-500,"USD"');
  expect(csv).not.toContain('Still in review');
  expect(statementCsv(buildStatements(trip),undefined)).toContain('"EUR"');
 });

 it.each(['=1+1','+1','-1','@SUM(A1)','  =1+1','\t=1+1','\r=1+1','\n=1+1','\u00a0=1+1','\ttab','\nline'])('neutralizes %j wherever text reaches a cell',text=>{
  const csv=statementCsv(buildStatements({...trip,families:[{...trip.families[0],name:text},trip.families[1]],
   expenses:[{...trip.expenses[0],title:text}],payments:[]}),'USD');
  const rows=readCsv(csv).slice(1);
  expect(rows).toHaveLength(2);
  expect(rows[0].slice(0,5)).toEqual(['cedar',`'${text}`,'2026-10-01','expense',`'${text}`]);
  expect(rows[1].slice(0,5)).toEqual(['elm','Elm','2026-10-01','expense',`'${text}`]);
 });

 it('rejects inconsistent ledger data',()=>{
  const [expense,...others]=trip.expenses;
  expect(()=>buildStatements({...trip,expenses:[{...expense,allocations:expense.allocations.slice(1)},...others]})).toThrow('Expense does not balance');
 });
});
