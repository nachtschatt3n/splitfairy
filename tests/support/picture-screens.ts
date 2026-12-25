import type {Screen} from '../../packages/domain/src/reports.js';

/**
 * Every section, page and dialog a picture is tried on (tests/e2e/picture.spec.ts). `Record` makes a missing screen fail to
 * compile, and tests/picture.test.ts fails when a dialog in the code is not in `DIALOGS`. A new one also needs a way to open
 * it in the spec, filled with marked names, amounts and notes.
 */
export const PICTURED:Record<Screen,'page'|'dialog'|{none:string}>={
 signIn:'page',trips:'page',account:{none:'No picture is made on the account page'},reports:{none:'Part of the account page'},crash:{none:'No picture is made on the crash screen'},
 today:'page',plan:'page',packing:'page',shopping:'page',expenses:'page',balances:'page',people:'page',
 add:'dialog',newTrip:'dialog',tripSettings:'dialog',invite:'dialog',person:'dialog',family:'dialog',name:'dialog',event:'dialog',stay:'dialog',leg:'dialog',photo:'dialog',transport:'dialog',packingItem:'dialog',shoppingItem:'dialog',
 newExpense:'dialog',expense:'dialog',duplicate:'dialog',repayment:'dialog',scan:'dialog',receipt:'dialog',other:{none:'Not a screen'},
};
/** Each dialog in the code, as `file:component`, and the screens it stands for. */
export const DIALOGS:Record<string,Screen[]|{none:string}>={
 'expenses.tsx:ExpenseForm':['newExpense'],'journey.tsx:StaySheet':['stay'],'journey.tsx:LegSheet':['leg'],'money.tsx:ExpenseSheet':['expense'],'money.tsx:RepaymentSheet':['repayment'],
 'packing.tsx:TransportSheet':['transport'],'packing.tsx:GearSheet':['packingItem'],'people.tsx:PersonSheet':['person'],'people.tsx:FamilySheet':['family'],'people.tsx:TripSheet':['tripSettings'],
 'photos.tsx:PhotoViewer':['photo'],'plan.tsx:EventSheet':['event'],'receipt-review.tsx:ReceiptEditor':['receipt'],'shopping.tsx:ShoppingSheet':['shoppingItem'],'twice.tsx:PairSheet':['duplicate'],
 'ui.tsx:App':['add','newTrip','invite','scan'],'welcome.tsx:NameSheet':['name'],
 'common.tsx:Sheet':{none:'The frame of the others'},'recovery.tsx:Host':{none:'Says that the feedback form could not open; the picture was taken before'},'wise.tsx:WiseSheet':{none:'Removed from every picture, tested by itself'},
};
