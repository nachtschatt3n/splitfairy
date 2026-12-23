import {it,expect} from 'vitest';
import {overlay,touched} from '../apps/web/src/overlay.js';
import {freshTrip} from '../apps/server/src/store.js';
it('shows offline additions in balances without mutating the saved server snapshot',()=>{
 const trip=freshTrip('t','Italy','2026-10-01','2026-10-09');
 trip.families=[{id:'f1',name:'A',version:1},{id:'f2',name:'B',version:1}];
 trip.people=[{id:'p1',name:'Ann',familyId:'f1',weight:1,version:1},{id:'p2',name:'Ben',familyId:'f2',weight:1,version:1}];
 const expense={id:'e',title:'Boat',date:'2026-10-01',category:'activity',total:1000,payers:[{familyId:'f1',amount:1000}],lines:[{id:'l',label:'Boat',amount:1000,splits:[{amount:1000,eventId:null,weights:[{id:'p1',weight:1},{id:'p2',weight:1}],fixed:[]}]}],status:'posted',version:0,notes:'',receiptIds:[]};
 const local=overlay(trip,[{mutationId:'m',entity:'expense',action:'save',expectedVersion:0,value:expense}]);
 expect(local.expenses[0].allocations).toEqual([{personId:'p1',familyId:'f1',amount:500},{personId:'p2',familyId:'f2',amount:500}]);
 expect(trip.expenses).toHaveLength(0);
});
it('compares only the settings a change touches, as the server stores them',()=>{
 const trip=freshTrip('t','Italy','2026-10-01','2026-10-09'),base=touched(trip,{name:'Rome',rates:{CZK:.04}});
 expect(touched({...trip,version:9,start:'2026-09-30',theme:'alpine',foreignRate:.9,rates:{GBP:1.1}},{name:'x',rates:{CZK:1}})).toBe(base);
 expect(touched({...trip,name:'Rome'},{name:'Rome',rates:{CZK:.04}})).not.toBe(base);
 expect(touched({...trip,rates:{CZK:.05}},{name:'Rome',rates:{CZK:.04}})).not.toBe(base);
 // A name goes to the server as it was typed, and the server trims it.
 expect(touched(overlay(trip,[{mutationId:'m',entity:'trip',action:'save',expectedVersion:1,value:{name:` ${'R'.repeat(170)}`}}]),{name:'y'})).toBe(touched({...trip,name:'R'.repeat(160)},{name:'y'}));
});
it('shows the reminders a waiting change switched off, and counts that as a changed setting',()=>{
 const trip=freshTrip('t','Italy','2026-10-01','2026-10-09');
 const next=overlay(trip,[{mutationId:'m',entity:'trip',action:'save',expectedVersion:1,value:{reminders:false}}]);
 expect(next.remindersOff).toBe(true);expect(next).not.toHaveProperty('reminders');
 expect(touched(next,{reminders:true})).toBe(touched({...trip,remindersOff:true},{reminders:true}));
 expect(touched(next,{reminders:true})).not.toBe(touched(trip,{reminders:true}));
});
