import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,expect,it} from 'vitest';
import type {Trip} from '../packages/domain/src/model.js';
import {activate} from '../apps/web/src/i18n.js';
import {SplitEditor,compileSplit,initialSplit,splitWho} from '../apps/web/src/split.js';
import {formatCents,parseCents,reviewSummary} from '../apps/web/src/receipt-draft.js';
import {buildStatements,statementCsv} from '../apps/web/src/statements.js';

const trip:Trip={
 id:'trip',name:'Trip',start:'2026-03-01',end:'2026-03-03',version:1,archived:false,currency:'USD',
 families:[{id:'a',name:'Food',version:1},{id:'b',name:'{name}',version:1}],
 people:[{id:'1',familyId:'a',version:1,name:'Food',weight:1},{id:'2',familyId:'b',version:1,name:'Other',weight:1}],
 payments:[{id:'p',from:'a',to:'b',amount:501,date:'2026-03-02',version:1,authorId:'user'}],
 expenses:[],events:[],shopping:[],receipts:[],activity:[],
};
afterEach(()=>activate('en'));

it('translates split descriptions without translating user data or changing the odd cent',()=>{
 activate('en');
 const draft=initialSplit(trip,trip.people,null,'families');
 const result=compileSplit(draft,trip.people,501,trip);
 expect(result).toMatchObject({fixed:[{familyId:'a',amount:251},{familyId:'b',amount:250}]});
 activate('de');
 expect(compileSplit(draft,trip.people,501,trip)).toEqual(result);
 expect(splitWho(trip,{amount:501,eventId:null,weights:[],personFixed:[],fixed:[{familyId:'a',amount:501}]})).toBe('nur Food');
 expect(compileSplit({...draft,families:[]},trip.people,501,trip)).toEqual({error:'Wähle mindestens eine Familie aus.'});
});

it('preserves CSV, draft amounts and dates while changing receipt validation text',()=>{
 const draft={title:'Item',date:'2026-03-02',category:'food',payer:'a',total:'5,01',
  items:[{key:'a',label:'Food',amount:'5.00',target:''}]} as const;
 const check=()=>reviewSummary({...draft,items:[...draft.items]},trip);
 const csv=()=>statementCsv(buildStatements(trip),trip.currency);
 activate('en');
 const original=csv();
 expect(check().problems).toEqual(['Items are $0.01 below the receipt total.']);
 activate('de');
 expect(check().problems[0]).toMatch(/0,01\s\$ unter der Belegsumme/);
 expect(check()).toMatchObject({total:501,reviewed:500,difference:1});
 expect(csv()).toEqual(original);
 expect(original).toContain('Repayment to {name}');
});

it('renders split controls in German without translating mode names or input data',()=>{
 activate('de');
 const value=initialSplit(trip,trip.people,{eventId:null,amount:501,mode:'exact',weights:[],fixed:[],personFixed:[{personId:'1',amount:501}]});
 const render=()=>renderToStaticMarkup(createElement(SplitEditor,{trip,people:trip.people,total:501,value,onChange:()=>{}}));
 expect(render()).toContain('title="Genaue Beträge"');
 expect(render()).toContain('<span>Genaue Beträge</span>');
 expect(render()).toContain('value="5,01"');
 expect(formatCents(-501)).toBe('-5,01');
 expect(parseCents(formatCents(-501))).toBe(-501);
 const result=compileSplit(value,trip.people,501,trip);
 expect(result).toMatchObject({mode:'exact',personFixed:[{personId:'1',amount:501}]});
 activate('en');
 expect(render()).toContain('title="Exact amounts"');
 expect(render()).toContain('value="5,01"');
 expect(compileSplit(value,trip.people,501,trip)).toEqual(result);
});
